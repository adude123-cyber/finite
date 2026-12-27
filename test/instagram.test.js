// Following public Instagram accounts without linking your own, against a fake Graph API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/api.js';
import { normalizeUsername, parseEmbed, createInstagram } from '../src/instagram.js';
import { open } from '../src/db.js';

let clock = Date.parse('2026-12-15T15:05:00Z');
const tz = 'America/New_York';
let server, base, app, dataDir, fake, fakeBase, calls = 0;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

const iso = (t) => new Date(t).toISOString().replace('.000Z', '+0000');
const accounts = {
  bakery: () => ({ id: '1784', username: 'bakery', name: 'Corner Bakery', biography: 'Bread at 7.', profile_picture_url: `${fakeBase}/img/avatar.jpg`,
    media: { data: [
      { id: 'm3', media_type: 'IMAGE', media_url: `${fakeBase}/img/m3.jpg`, permalink: 'https://www.instagram.com/p/m3/', caption: 'Sourdough today', timestamp: iso(Date.parse('2026-12-15T14:20:00Z')) },
      { id: 'm2', media_type: 'VIDEO', media_url: `${fakeBase}/img/m2.mp4`, permalink: 'https://www.instagram.com/p/m2/', caption: 'A reel', timestamp: iso(Date.parse('2026-12-15T12:00:00Z')) },
      { id: 'm1', media_type: 'CAROUSEL_ALBUM', permalink: 'https://www.instagram.com/p/m1/', caption: 'Croissants', timestamp: iso(Date.parse('2026-12-14T09:00:00Z')),
        children: { data: [{ media_type: 'IMAGE', media_url: `${fakeBase}/img/c1.jpg` }, { media_type: 'VIDEO', media_url: `${fakeBase}/img/c2.mp4` }, { media_type: 'IMAGE', media_url: `${fakeBase}/img/c3.jpg` }] } },
    ] } }),
};
let extra = [];

before(async () => {
  fake = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/img/')) { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(JPEG); }
    calls++;
    assert.equal(u.searchParams.get('access_token'), 'server-token');
    assert.equal(u.pathname, '/v23.0/9000');
    const name = u.searchParams.get('fields').match(/business_discovery\.username\(([^)]+)\)/)[1];
    const acct = accounts[name]?.();
    if (!acct) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'Invalid user id', code: 110 } })); }
    acct.media.data = [...extra, ...acct.media.data];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ business_discovery: acct, id: '9000' }));
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  fakeBase = `http://127.0.0.1:${fake.address().port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-ig-'));
  app = createApp({ dataDir, now: () => new Date(clock), openSignup: true, log: () => {},
    instagram: { token: 'server-token', userId: '9000', graph: `${fakeBase}/v23.0`, allowAnyImageHost: true } });
  server = http.createServer((q, r) => app.handle(q, r));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, p, body) => {
    const h = { 'x-finite': '1' };
    if (cookie) h.cookie = cookie;
    if (body) h['content-type'] = 'application/json';
    const res = await fetch(base + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  return { call, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), del: (p) => call('DELETE', p) };
}
const me = client();

test('usernames: @handles and profile links both work, junk does not', () => {
  assert.equal(normalizeUsername('@Corner.Bakery'), 'corner.bakery');
  assert.equal(normalizeUsername('https://www.instagram.com/bakery/?hl=en'), 'bakery');
  assert.equal(normalizeUsername('two words'), null);
  assert.equal(normalizeUsername(''), null);
});

test('look up a public account by exact username, no Instagram login needed', async () => {
  assert.equal((await me.post('/api/signup', { username: 'ari', password: 'long enough pass', displayName: 'Ari', tz })).status, 200);
  const r = await me.get('/api/ig/lookup?username=@bakery');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.account.name, 'Corner Bakery');
  assert.equal(r.body.following, false);
  assert.deepEqual(r.body.recent.map((m) => m.caption), ['Sourdough today', 'Croissants'], 'videos and reels are skipped');
  assert.equal(r.body.recent[1].photos.length, 2, 'carousel keeps only its photos');
  const before = calls;
  await me.get('/api/ig/lookup?username=bakery');
  assert.equal(calls, before, 'cached for 30 minutes');

  const personal = await me.get('/api/ig/lookup?username=someones.private');
  assert.equal(personal.status, 404);
  assert.match(personal.body.error, /public Creator or Business/);
});

test('following: their latest post now, then new posts on the hour, newest first with everyone else', async () => {
  assert.equal((await me.post('/api/ig/follows', { username: 'bakery' })).status, 200);
  assert.deepEqual((await me.get('/api/ig/follows')).body.following.map((a) => a.username), ['bakery']);
  let f = (await me.get('/api/feed')).body;
  const igItems = f.items.filter((i) => i.kind === 'ig');
  assert.equal(igItems.length, 1);
  assert.equal(igItems[0].label, 'New to you');
  assert.equal(igItems[0].ig.caption, 'Sourdough today');
  assert.equal(igItems[0].ig.account.name, 'Corner Bakery');

  // Pictures come through Finite, never straight from Meta to your browser.
  const img = await me.get(igItems[0].ig.photos[0].url);
  assert.equal(img.status, 200);
  assert.equal((await client().get(igItems[0].ig.photos[0].url)).status, 404, 'signed-in only');

  await me.post('/api/cards/seen', { kind: 'ig', ref: igItems[0].ig.id });
  // A new post at 10:30 arrives with the 11:00 delivery, not before.
  extra = [{ id: 'm4', media_type: 'IMAGE', media_url: `${fakeBase}/img/m4.jpg`, permalink: 'https://www.instagram.com/p/m4/', caption: 'Rye is back', timestamp: iso(Date.parse('2026-12-15T15:30:00Z')) }];
  clock = Date.parse('2026-12-15T15:40:00Z');
  await app.syncInstagram();
  f = (await me.get('/api/feed')).body;
  assert.equal(f.items.filter((i) => i.kind === 'ig').length, 0, 'waits for the delivery');
  clock = Date.parse('2026-12-15T16:01:00Z');
  f = (await me.get('/api/feed')).body;
  assert.deepEqual(f.items.filter((i) => i.kind === 'ig').map((i) => i.ig.caption), ['Rye is back']);

  const prof = (await me.get('/api/ig/u/bakery')).body;
  assert.equal(prof.following, true);
  assert.equal(prof.posts[0].caption, 'Rye is back');
  assert.equal((await me.del('/api/ig/follows/bakery')).status, 200);
  assert.equal((await me.get('/api/feed')).body.items.filter((i) => i.kind === 'ig').length, 0);
});

test('without a server account, Instagram search says so plainly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-ig2-'));
  const a2 = createApp({ dataDir: dir, openSignup: true, log: () => {}, instagram: { embed: false } });
  const s2 = http.createServer((q, r) => a2.handle(q, r));
  await new Promise((r) => s2.listen(0, '127.0.0.1', r));
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  const r = await fetch(`${b2}/api/signup`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-finite': '1' }, body: JSON.stringify({ username: 'xy', password: 'long enough pass', tz }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const l = await fetch(`${b2}/api/ig/lookup?username=bakery`, { headers: { cookie } });
  assert.equal(l.status, 503);
  assert.match((await l.json()).error, /isn’t set up/);
  s2.close(); a2.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test('no developer app: public profile embed pages give an account’s latest photos', async () => {
  const ctx = { username: 'bakery', full_name: 'Corner Bakery', profile_pic_url: `${fakeBase}/img/a.jpg`, owner_id: '77', posts_count: 3, graphql_media: [
    { shortcode_media: { __typename: 'GraphImage', id: 'e1', shortcode: 'AAA', is_video: false, display_url: `${fakeBase}/img/e1.jpg`, taken_at_timestamp: 1765800000, edge_media_to_caption: { edges: [{ node: { text: 'Fresh "rye"\nToday' } }] } } },
    { shortcode_media: { __typename: 'GraphVideo', id: 'e2', shortcode: 'BBB', is_video: true, display_url: `${fakeBase}/img/e2.jpg`, taken_at_timestamp: 1765790000 } },
    { shortcode_media: { __typename: 'GraphSidecar', id: 'e3', shortcode: 'CCC', is_video: false, display_url: `${fakeBase}/img/e3.jpg`, taken_at_timestamp: 1765700000,
      edge_sidecar_to_children: { edges: [{ node: { is_video: false, display_url: `${fakeBase}/img/k1.jpg` } }, { node: { is_video: true, display_url: `${fakeBase}/img/k2.jpg` } }] } } },
  ] };
  // The page embeds the profile as a JSON string inside a script, exactly like Instagram's.
  const page = `<html><script>x(["PolarisEmbedSimple","init",[],[{"isProfileEmbed":true,"contextJSON":${JSON.stringify(JSON.stringify({ context: ctx }))}}]])</script></html>`;
  assert.equal(parseEmbed(page).full_name, 'Corner Bakery');
  assert.equal(parseEmbed('<html>nothing</html>'), null);

  const pages = { bakery: page, quiet: `<html>${'"contextJSON":' + JSON.stringify(JSON.stringify({ context: { username: 'quiet', posts_count: 40, graphql_media: [] } }))}</html>` };
  const web = http.createServer((req, res) => {
    const m = req.url.match(/^\/([^/]+)\/embed\/$/);
    if (!m || !pages[m[1]]) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(pages[m[1]]);
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-ig3-'));
  const db = open(dir);
  const ig = createInstagram({ db, config: { web: `http://127.0.0.1:${web.address().port}` } });
  assert.equal(ig.enabled, true, 'on by default, no token needed');
  assert.equal(ig.mode, 'embed');
  const a = await ig.lookup('bakery');
  assert.equal(a.name, 'Corner Bakery');
  const recent = ig.recent('bakery');
  assert.deepEqual(recent.map((m) => m.caption), ['Fresh "rye"\nToday', ''], 'videos skipped, newest first');
  assert.equal(recent[1].photos.length, 1, 'carousel keeps its photos only');
  await assert.rejects(ig.lookup('nobody'), /no Instagram account/);
  await assert.rejects(ig.lookup('quiet'), /doesn’t share posts publicly/);
  db.close(); web.close(); fs.rmSync(dir, { recursive: true, force: true });
});
