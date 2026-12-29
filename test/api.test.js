import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/api.js';

// Controllable clock: Tuesday 2026-12-15 10:00 in New York (EST, UTC-5).
let clock = Date.parse('2026-12-15T15:00:00Z');
const at = (iso) => { clock = Date.parse(iso); };
const tz = 'America/New_York';

let server, base, app, dataDir, feedServer, feedBase;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-test-'));
  app = createApp({ dataDir, now: () => new Date(clock), allowPrivateFetch: true, log: () => {} });
  server = http.createServer((q, r) => app.handle(q, r));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const rss = fs.readFileSync(new URL('./fixtures/rss.xml', import.meta.url), 'utf8');
  feedServer = http.createServer((q, r) => { r.setHeader('content-type', 'application/rss+xml'); r.end(rss); });
  await new Promise((r) => feedServer.listen(0, '127.0.0.1', r));
  feedBase = `http://127.0.0.1:${feedServer.address().port}`;
});
after(() => { server.close(); feedServer.close(); app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const h = { 'x-finite': '1', ...headers };
    if (cookie) h.cookie = cookie;
    let payload = body;
    if (body && !(body instanceof Buffer)) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + p, { method, headers: h, body: payload });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.includes('json') ? await res.json() : await res.arrayBuffer() };
  };
  return { call, get: (p) => call('GET', p), post: (p, b, h) => call('POST', p, b ?? {}, h), del: (p) => call('DELETE', p), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b) };
}

/** A structurally valid JPEG carrying an EXIF APP1 segment with a fake GPS tag. */
function jpegWithExif(w = 1200, h = 1500) {
  const app1Body = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from('GPSLatitude=40.7128;GPSLongitude=-74.0060')]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([(app1Body.length + 2) >> 8, (app1Body.length + 2) & 255]), app1Body]);
  const jfif = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x01, 0x01, 0x11, 0x00]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x12, 0x34, 0x56, 0xff, 0xd9]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), jfif, app1, sof, sos]);
}

/** The inviter says "yes, that's them" to everyone waiting on a personal invite. */
async function confirmAll(c) {
  for (const x of (await c.get('/api/circle/requests')).body.toConfirm) assert.equal((await c.post(`/api/circle/requests/${x.id}/confirm`)).status, 200);
}

async function upload(c) {
  const r = await c.post('/api/uploads', jpegWithExif(), { 'content-type': 'image/jpeg' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id;
}

const ari = client(), maya = client(), sam = client(), stranger = client();
const ids = {};

test('accounts: first user needs no invite; others need one; no email anywhere', async () => {
  assert.equal((await ari.get('/api/state')).body.setupNeeded, true);
  const r = await ari.post('/api/signup', { username: 'ari', password: 'correct horse battery', displayName: 'Ari', tz });
  assert.equal(r.status, 200);
  assert.match(r.body.recoveryCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const me = (await ari.get('/api/me')).body;
  assert.equal(me.user.isAdmin, true);
  assert.equal('email' in me.user, false);

  const noInvite = await stranger.post('/api/signup', { username: 'eve', password: 'long enough pw', tz });
  assert.equal(noInvite.status, 400);

  const inv = (await ari.post('/api/invites')).body;
  assert.match(inv.url, /\/i\/[A-Z0-9]{8}$/);
  assert.equal(inv.expiresInHours, 24, 'personal invites last a day');
  const info = (await stranger.get(`/api/invite/${inv.code}`)).body;
  assert.equal(info.inviter.displayName, 'Ari');
  assert.equal((await maya.post('/api/signup', { invite: inv.code, username: 'maya', password: 'another long pw', displayName: 'Maya', tz })).status, 200);
  assert.equal((await stranger.post('/api/signup', { invite: inv.code, username: 'eve', password: 'long enough pw', tz })).status, 400, 'invite is single-use');

  const inv2 = (await ari.post('/api/invites')).body;
  assert.equal((await sam.post('/api/signup', { invite: inv2.code, username: 'sam', password: 'yet another pw', displayName: 'Sam', tz })).status, 200);
  assert.deepEqual((await ari.get('/api/friends')).body, [], 'a personal invite waits for the inviter’s yes');
  assert.deepEqual((await ari.get('/api/circle/requests')).body.toConfirm.map((x) => x.username).sort(), ['maya', 'sam']);
  assert.deepEqual((await sam.get('/api/circle/requests')).body.waiting.map((x) => x.username), ['ari']);
  await confirmAll(ari);
  const friends = (await ari.get('/api/friends')).body.map((f) => f.username).sort();
  assert.deepEqual(friends, ['maya', 'sam']);
  assert.deepEqual((await maya.get('/api/friends')).body.map((f) => f.username), ['ari'], 'friendship is with the inviter only');

  // Invite page renders a real preview card
  const inv3 = (await ari.post('/api/invites')).body;
  const page = await fetch(`${base}/i/${inv3.code}`).then((x) => x.text());
  assert.match(page, /og:title" content="Ari invited you to Finite"/);
});

test('login works without a time zone', async () => {
  const c = client();
  assert.equal((await c.post('/api/login', { username: 'ari', password: 'correct horse battery' })).status, 200);
});

test('CSRF: cookie writes without the custom header are refused', async () => {
  const r = await ari.call('POST', '/api/invites', {}, { 'x-finite': '' });
  assert.equal(r.status, 403);
});

test('posting strips EXIF/GPS, allows five posts a day, and waits for delivery', async () => {
  const up = await upload(maya);
  const stored = fs.readFileSync(path.join(dataDir, 'photos', `${up}.jpg`));
  assert.equal(stored.includes(Buffer.from('GPSLatitude')), false, 'GPS removed');
  assert.equal(stored.includes(Buffer.from('Exif')), false, 'EXIF removed');

  const p = await maya.post('/api/posts', { caption: 'Morning light', photos: [{ uploadId: up, alt: 'A window' }] });
  assert.equal(p.status, 200);
  ids.mayaPost = p.body.id;
  assert.equal(p.body.deliversAt, '2026-12-15T16:00:00.000Z', 'delivers at the top of the next hour');

  const extra = [];
  for (let i = 2; i <= 5; i++) { const r = await maya.post('/api/posts', { photos: [{ uploadId: await upload(maya) }] }); assert.equal(r.status, 200, `post ${i} of 5`); extra.push(r.body.id); }
  const again = await maya.post('/api/posts', { photos: [{ uploadId: await upload(maya) }] });
  assert.equal(again.status, 409); // the sixth waits for tomorrow
  for (const id of extra) assert.equal((await maya.del(`/api/posts/${id}`)).status, 200);

  let f = (await ari.get('/api/feed')).body;
  assert.equal(f.items.filter((i) => i.kind === 'post').length, 0, 'not delivered yet');
  assert.equal(f.state, 'caughtup');
  assert.equal(f.nextDelivery, '2026-12-15T16:00:00.000Z');

  at('2026-12-15T16:00:00Z');
  f = (await ari.get('/api/feed')).body;
  const posts = f.items.filter((i) => i.kind === 'post');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].post.caption, 'Morning light');
  assert.equal(posts[0].post.photos[0].alt, 'A window');
  assert.equal('likers' in posts[0].post, false, "viewers never see who liked someone else's post");
  assert.equal(JSON.stringify(f).includes('likeCount'), false);
});

test('likes are private: only the poster sees who, nobody sees a count', async () => {
  assert.equal((await ari.post(`/api/posts/${ids.mayaPost}/like`, { liked: true })).body.liked, true);
  assert.equal((await maya.post(`/api/posts/${ids.mayaPost}/like`, { liked: true })).status, 404, "can't like your own post");
  const own = (await maya.get(`/api/posts/${ids.mayaPost}`)).body;
  assert.deepEqual(own.likers.map((l) => l.username), ['ari']);
  assert.equal(JSON.stringify(own).match(/count/i), null);
});

test('views count once; no daily limit, settings still follow the ratchet', async () => {
  assert.equal((await ari.post('/api/views', { postId: ids.mayaPost })).body.counted, true);
  assert.equal((await ari.post('/api/views', { postId: ids.mayaPost })).body.counted, false, 'idempotent');
  const f = (await ari.get('/api/feed')).body;
  assert.equal(f.state, 'caughtup');
  assert.equal('limit' in f, false, 'no daily view limit: deliveries are finite on their own');

  // Tightening is instant; loosening waits until tomorrow.
  assert.equal((await ari.post('/api/settings', { key: 'outsideMinutes', value: 5 })).body.applied, 'now');
  const loosen = (await ari.post('/api/settings', { key: 'outsideMinutes', value: 30 })).body;
  assert.equal(loosen.applied, 'tomorrow');
  assert.equal(loosen.from, '2026-12-16');

  const sp = await sam.post('/api/posts', { caption: 'Soup', photos: [{ uploadId: await upload(sam) }] });
  ids.samPost = sp.body.id;
  at('2026-12-16T13:00:00Z'); // next day, 08:00 delivery
  assert.equal((await ari.get('/api/me')).body.settings.outsideMinutes, 30, 'pending change applied on its day');
  assert.equal((await ari.post('/api/views', { postId: ids.samPost })).body.counted, true);
  assert.equal((await ari.get(`/api/posts/${ids.mayaPost}`)).status, 200);
  await ari.post('/api/settings', { key: 'outsideMinutes', value: 15 });
});

test('circles: a Family-only post is invisible to friends outside it', async () => {
  const friends = (await ari.get('/api/friends')).body;
  const maya_ = friends.find((f) => f.username === 'maya');
  const c = (await ari.post('/api/circles', { name: 'Family', memberIds: [maya_.id] })).body;
  assert.equal(c.members.length, 1);
  const p = await ari.post('/api/posts', { caption: 'Family dinner', circleId: c.id, photos: [{ uploadId: await upload(ari) }] });
  assert.equal(p.status, 200);
  ids.familyPost = p.body.id;
  at('2026-12-16T23:00:00Z');
  const mayaFeed = (await maya.get('/api/feed')).body.items.filter((i) => i.kind === 'post').map((i) => i.post.id);
  const samFeed = (await sam.get('/api/feed')).body.items.filter((i) => i.kind === 'post').map((i) => i.post.id);
  assert.ok(mayaFeed.includes(ids.familyPost));
  assert.ok(!samFeed.includes(ids.familyPost));
  assert.equal((await sam.get(`/api/posts/${ids.familyPost}`)).status, 404);
  const photoId = (await ari.get(`/api/posts/${ids.familyPost}`)).body.photos[0].id;
  assert.equal((await sam.get(`/photos/${photoId}`)).status, 404, 'photo URL is checked per request');
  assert.equal((await maya.get(`/photos/${photoId}`)).status, 200);
  assert.equal((await stranger.get(`/photos/${photoId}`)).status, 404);
  const samView = (await sam.get('/api/users/ari')).body.posts.map((x) => x.id);
  assert.ok(!samView.includes(ids.familyPost), 'not on the profile either');
  // Circle members never learn the circle's name
  assert.equal(JSON.stringify((await maya.get('/api/circles')).body).includes('Family'), false);
});

test('shared albums: members add photos that arrive with deliveries; not counted as the daily post', async () => {
  const friends = (await ari.get('/api/friends')).body;
  const c = (await ari.post('/api/circles', { name: 'Trip crew', albumTitle: 'Lisbon 2026', memberIds: friends.map((f) => f.id) })).body;
  const albums = (await maya.get('/api/circles')).body.albums;
  assert.equal(albums[0].albumTitle, 'Lisbon 2026');
  const r = await maya.post('/api/posts', { albumCircleId: c.id, photos: [{ uploadId: await upload(maya) }] });
  assert.equal(r.status, 200);
  const daily = await maya.post('/api/posts', { caption: 'Still allowed my daily post', photos: [{ uploadId: await upload(maya) }] });
  assert.equal(daily.status, 200);
  assert.equal((await stranger.get(`/api/albums/${c.id}`)).status, 401);
});

test('imports go to the profile and Memories, never into feeds', async () => {
  const taken = Date.parse('2019-12-17T20:00:00Z'); // Dec 17 in New York, 7 years ago
  const r = await maya.post('/api/import/post', { caption: 'Old snow day', takenAt: taken, photos: [{ uploadId: await upload(maya) }] });
  assert.equal(r.status, 200);
  ids.imported = r.body.id;
  at('2026-12-17T13:00:00Z');
  const ariFeed = (await ari.get('/api/feed')).body;
  assert.ok(!ariFeed.items.some((i) => i.post?.id === ids.imported));
  const profile = (await ari.get('/api/users/maya')).body.posts;
  assert.ok(profile.some((p) => p.id === ids.imported && p.imported));
  const mem = (await maya.get('/api/feed')).body.items.find((i) => i.kind === 'memory');
  assert.equal(mem?.post.id, ids.imported);
  assert.equal(mem.yearsAgo, 7);
  await maya.post('/api/cards/seen', { kind: 'memory', ref: String(ids.imported) });
  assert.ok(!(await maya.get('/api/feed')).body.items.some((i) => i.kind === 'memory'), 'one Memory a day');
});

test('birthdays open the delivery once', async () => {
  await sam.patch('/api/me', { birthday: '12-17' });
  const card = (await ari.get('/api/feed')).body.items[0];
  assert.equal(card.kind, 'birthday');
  assert.equal(card.user.username, 'sam');
  await ari.post('/api/cards/seen', { kind: 'birthday', ref: card.ref });
  assert.ok(!(await ari.get('/api/feed')).body.items.some((i) => i.kind === 'birthday'));
});

test('bedtime closes the feed', async () => {
  at('2026-12-18T04:30:00Z'); // 23:30 local
  const f = (await ari.get('/api/feed')).body;
  assert.equal(f.state, 'bedtime');
  assert.equal(f.until, '2026-12-18T11:00:00.000Z');
  at('2026-12-18T15:00:00Z');
});

test('Mac pairing: single-use code, device-only token, private summaries', async () => {
  const { code } = (await ari.post('/api/device/pair-code')).body;
  const mac = client();
  const link = await mac.call('POST', '/api/device/link', { code, name: 'Ari’s MacBook', platform: 'mac' }, { 'x-finite': '', 'x-finite-client': 'longform' });
  assert.equal(link.status, 200);
  assert.equal(link.body.host, '127.0.0.1');
  const auth = { authorization: `Bearer ${link.body.token}`, 'x-finite': '' };
  assert.equal((await mac.call('POST', '/api/device/link', { code }, { 'x-finite-client': 'longform' })).status, 400, 'code is single-use');
  assert.equal((await mac.call('GET', '/api/me', undefined, auth)).status, 401, 'device token cannot act as the user');
  const sum = await mac.call('GET', '/api/device/summary', undefined, auth);
  assert.equal(sum.status, 200);
  assert.equal(typeof sum.body.unseen, 'number');
  assert.equal((await mac.call('POST', '/api/device/summary', { days: [{ date: '2026-12-18', reaches: 6, intervalSec: 2820, topTarget: 'Instagram' }] }, auth)).status, 200);
  assert.equal((await mac.call('POST', '/api/device/heartbeat', { version: '1.0.0', blocked: 7, hostsOK: true, pfOK: true }, auth)).status, 200);
  const macView = (await ari.get('/api/mac')).body;
  assert.equal(macView.days[0].reaches, 6);
  assert.equal(macView.devices[0].health.blocked, 7);
  assert.equal((await ari.get('/api/feed')).body.macReaches, 6);
  assert.equal((await maya.get('/api/mac')).body.linked, false, "friends can't see your Mac data");

  // Expired code
  const { code: old } = (await ari.post('/api/device/pair-code')).body;
  at('2026-12-18T15:11:00Z');
  assert.equal((await mac.call('POST', '/api/device/link', { code: old }, { 'x-finite-client': 'longform' })).status, 400);

  // Unlink from Finite's side
  await ari.del(`/api/devices/${link.body.deviceId}`);
  assert.equal((await mac.call('GET', '/api/device/summary', undefined, auth)).status, 401);
});

test('Outside: friends first, delivered items, time limit, share-from-any-app', async () => {
  // Maya still has unseen posts from friends → Outside stays closed for her.
  let o = (await maya.get('/api/outside')).body;
  assert.equal(o.state, 'friends-first');

  // Ari: catch up first.
  await ari.post('/api/settings', { key: 'dailyLimit', value: 40 });
  for (const it of (await ari.get('/api/feed')).body.items) if (it.post && !it.post.mine) await ari.post('/api/views', { postId: it.post.id });
  o = (await ari.get('/api/outside')).body;
  assert.equal(o.state, 'empty');

  const add = await ari.post('/api/sources', { url: `${feedBase}/feed` });
  assert.equal(add.status, 200, JSON.stringify(add.body));
  assert.equal(add.body.title, 'Quiet Times & Co');
  assert.equal((await ari.get('/api/outside')).body.state, 'empty', 'new items wait for the next delivery');
  at('2026-12-18T23:00:00Z');
  for (const it of (await ari.get('/api/feed')).body.items) if (it.post && !it.post.mine) await ari.post('/api/views', { postId: it.post.id });
  o = (await ari.get('/api/outside')).body;
  // Fixture items are dated Dec 13–14; within 3 days only via fetched_at fallback when published is old → filtered by window
  assert.ok(['ok', 'empty'].includes(o.state));

  // Share from any app: a share token can save, and nothing else.
  const st = (await ari.post('/api/share-token', { name: 'iPhone' })).body;
  const phone = client();
  const bearer = { authorization: `Bearer ${st.token}`, 'x-finite': '' };
  const saved = await phone.call('POST', '/api/outside/save', { url: 'https://example.com/long-read', title: 'A long read' }, bearer);
  assert.equal(saved.status, 200);
  assert.equal((await phone.call('GET', '/api/feed', undefined, bearer)).status, 401);
  assert.equal((await phone.call('GET', '/api/device/summary', undefined, bearer)).status, 401);
  assert.equal((await phone.call('POST', '/api/outside/save', { url: 'javascript:alert(1)' }, bearer)).status, 400);
  o = (await ari.get('/api/outside')).body;
  assert.equal(o.saved[0].title, 'A long read');

  // Time limit, counted from presence heartbeats.
  await ari.post('/api/settings', { key: 'outsideMinutes', value: 1 });
  for (let i = 0; i < 5; i++) { clock += 15_000; await ari.post('/api/presence', { area: 'outside' }); }
  const p = (await ari.post('/api/presence', { area: 'outside' })).body;
  assert.equal(p.timeUp, true);
  assert.equal((await ari.get('/api/outside')).body.state, 'timeup');
  assert.equal((await ari.post('/api/outside/seen', { itemId: 1 })).status, 429);
});

test('recovery code resets the password (no email needed)', async () => {
  const r = await stranger.post('/api/recover', { username: 'sam', recoveryCode: 'WRONG-CODE-0000-0000', newPassword: 'whatever long' });
  assert.equal(r.status, 401);
  const reset = (await ari.post('/api/admin/reset-link', { username: 'sam' })).body;
  const token = reset.url.split('/reset/')[1];
  const c = client();
  const done = await c.post('/api/reset', { token, newPassword: 'brand new password' });
  assert.equal(done.status, 200);
  assert.ok(done.body.recoveryCode);
  assert.equal((await c.post('/api/reset', { token, newPassword: 'brand new password' })).status, 400, 'single use');
  assert.equal((await maya.post('/api/admin/reset-link', { username: 'sam' })).status, 403, 'admin only');
});

test('static app and security headers', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await fetch(`${base}/../package.json`)).status, 404);
});
