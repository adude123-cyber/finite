// Finite 2.1: edit and archive, tags with consent, keeps, questions for your circle, free today,
// phone down, and a year in photos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/api.js';
import * as R from '../src/rules.js';

let clock = Date.parse('2026-12-15T15:05:00Z'); // 10:05 AM in New York, just after a delivery
const tz = 'America/New_York';
let server, base, app, dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-feat-'));
  app = createApp({ dataDir, now: () => new Date(clock), openSignup: true, log: () => {} });
  server = http.createServer((q, r) => app.handle(q, r));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const h = { 'x-finite': '1', ...headers };
    if (cookie) h.cookie = cookie;
    let payload = body;
    if (body && !(body instanceof Buffer)) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + p, { method, headers: h, body: payload });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { call, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p, b) => call('DELETE', p, b) };
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x0b, 0x08, 0x05, 0xdc, 0x04, 0xb0, 0x01, 0x01, 0x11, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x12, 0xff, 0xd9]);
async function post(c, body = {}) {
  const up = (await c.post('/api/uploads', JPEG, { 'content-type': 'image/jpeg' })).body;
  const r = await c.call('POST', '/api/posts', { photos: [{ uploadId: up.id }], ...body });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id;
}
const signup = (c, username, extra = {}) => c.post('/api/signup', { username, password: 'long enough pass', displayName: username[0].toUpperCase() + username.slice(1), tz, ...extra });
const id = async (c) => (await c.get('/api/me')).body.user.id;
const meet = async (shows, scans) => {
  const code = (await shows.get('/api/circle/code')).body;
  const hold = (await scans.post('/api/circle/hold', { token: code.token })).body;
  return scans.post('/api/circle/join', { hold: hold.hold });
};
const posts = (f) => f.items.filter((i) => i.post).map((i) => i.post.caption);


const ana = client(), ben = client(), cy = client();

test('setup: ana and ben are a circle; cy follows ana', async () => {
  for (const [c, n] of [[ana, 'ana'], [ben, 'ben'], [cy, 'cy']]) assert.equal((await signup(c, n)).status, 200);
  assert.equal((await meet(ana, ben)).status, 200);
  assert.equal((await cy.post('/api/follows', { userId: await id(ana) })).status, 200);
});

test('edit a caption and alt text; archive hides a post from everyone but you', async () => {
  const pid = await post(ana, { caption: 'Frist light' });
  const ed = await ana.patch(`/api/posts/${pid}`, { caption: 'First light', alts: [{ photoId: (await ana.get(`/api/posts/${pid}`)).body.photos[0].id, alt: 'Sun over the river' }] });
  assert.equal(ed.status, 200);
  assert.equal(ed.body.caption, 'First light');
  assert.equal(ed.body.photos[0].alt, 'Sun over the river');
  assert.equal((await ben.patch(`/api/posts/${pid}`, { caption: 'hijack' })).status, 404, 'only the poster edits');

  assert.equal((await ana.post(`/api/posts/${pid}/archive`, { archived: true })).status, 200);
  assert.equal((await ben.get(`/api/posts/${pid}`)).status, 404, 'archived: hidden from the circle');
  assert.equal((await ana.get(`/api/posts/${pid}`)).status, 200, 'still yours');
  assert.equal((await ana.get('/api/users/ana')).body.posts.some((p) => p.id === pid), false, 'not on the grid');
  assert.deepEqual((await ana.get('/api/me/archive')).body.posts.map((p) => p.id), [pid]);
  await ana.post(`/api/posts/${pid}/archive`, { archived: false });
  assert.equal((await ben.get(`/api/posts/${pid}`)).status, 200, 'back');
});

test('tags: circle only, and they show only after the tagged person says yes', async () => {
  const benId = await id(ben), cyId = await id(cy);
  const up = (await ana.post('/api/uploads', JPEG, { 'content-type': 'image/jpeg' })).body;
  assert.equal((await ana.post('/api/posts', { photos: [{ uploadId: up.id }], tags: [cyId] })).status, 400, 'not in your circle');
  const pid = await post(ana, { caption: 'Hike', tags: [benId] });
  const p = (await ana.get(`/api/posts/${pid}`)).body;
  assert.deepEqual(p.tags.map((t) => [t.username, t.pending]), [['ben', true]], 'the poster sees it waiting');
  assert.deepEqual((await ben.get(`/api/posts/${pid}`)).body.tags, [], 'nobody sees it yet');
  assert.equal((await ben.get('/api/me')).body.tagsWaiting, 1);
  assert.equal((await ben.post(`/api/tags/${pid}`, { show: true })).status, 200);
  assert.deepEqual((await ben.get(`/api/posts/${pid}`)).body.tags.map((t) => t.username), ['ben']);
  assert.ok((await ana.get('/api/users/ben')).body.tagged.some((x) => x.id === pid), 'on his profile for his circle');
  await ben.post(`/api/tags/${pid}`, { show: false });
  assert.deepEqual((await ben.get(`/api/posts/${pid}`)).body.tags, []);
});

test('keep: a private save of a circle post; nobody is told', async () => {
  const pid = await post(ben, { caption: 'Soup' });
  assert.equal((await cy.post(`/api/keeps/${pid}`)).status, 404, 'not your circle');
  assert.equal((await ana.post(`/api/keeps/${pid}`)).status, 200);
  assert.equal((await ana.get(`/api/posts/${pid}`)).body.keptByMe, true);
  assert.equal((await ben.get(`/api/posts/${pid}`)).body.keptByMe, false, 'ben learns nothing');
  assert.deepEqual((await ana.get('/api/me/keeps')).body.posts.map((p) => p.id), [pid]);
  await ana.del(`/api/keeps/${pid}`);
  assert.deepEqual((await ana.get('/api/me/keeps')).body.posts, []);
});

test('ask your circle: words-only questions, circle only, answered in comments', async () => {
  const r = await ana.post('/api/posts', { kind: 'ask', caption: 'Best soup in town?' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const q1 = (await ben.get(`/api/posts/${r.body.id}`)).body;
  assert.equal(q1.kind, 'ask');
  assert.equal(q1.canComment, true);
  assert.equal((await cy.get(`/api/posts/${r.body.id}`)).status, 404, 'followers don’t see circle questions');
  assert.equal((await ana.post('/api/posts', { kind: 'ask', caption: '?' })).status, 400);
  assert.equal((await ana.del(`/api/posts/${r.body.id}`)).status, 200, 'a words-only post can be deleted');
});

test('free today: circle only, today only, and friends can say they\'re in', async () => {
  const anaId = await id(ana);
  assert.equal((await ana.put('/api/free', { note: 'x' })).status, 400);
  assert.equal((await ana.put('/api/free', { note: 'Free after 6 for a walk' })).status, 200);
  const mine = (await ana.get('/api/free')).body.mine;
  assert.equal(mine.note, 'Free after 6 for a walk');
  assert.deepEqual(mine.going, []);
  // Ben is in Ana's circle and sees it; Cy isn't, and doesn't.
  const seen = (await ben.get('/api/free')).body.circle;
  assert.equal(seen.length, 1);
  assert.equal(seen[0].user.id, anaId);
  assert.equal(seen[0].imIn, false);
  assert.equal((await cy.get('/api/free')).body.circle.length, 0);
  assert.equal((await cy.post(`/api/free/${anaId}/join`)).status, 404);
  assert.equal((await ben.post(`/api/free/${anaId}/join`)).status, 200);
  assert.equal((await ben.get('/api/free')).body.circle[0].imIn, true);
  assert.equal((await ana.get('/api/free')).body.mine.going[0].id, await id(ben));
  assert.equal((await ben.post(`/api/free/${anaId}/join`, { in: false })).status, 200);
  assert.deepEqual((await ana.get('/api/free')).body.mine.going, []);
  // It's gone the next day.
  await ben.post(`/api/free/${anaId}/join`);
  const saved = clock;
  clock += 24 * 3600_000;
  assert.equal((await ana.get('/api/free')).body.mine, null);
  assert.equal((await ben.get('/api/free')).body.circle.length, 0);
  // Saying it again on a new day starts with nobody in.
  await ana.put('/api/free', { note: 'Lunch?' });
  assert.deepEqual((await ana.get('/api/free')).body.mine.going, []);
  assert.equal((await ana.del('/api/free')).status, 200);
  assert.equal((await ana.get('/api/free')).body.mine, null);
  clock = saved;
  assert.equal('lettersWaiting' in (await ana.get('/api/me')).body, false);
});

test('phone down: the feed and posting close until the timer ends; then a summary', async () => {
  assert.equal((await ben.post('/api/me/phonedown', { minutes: 5 })).status, 400);
  assert.equal((await ben.post('/api/me/phonedown', { minutes: 30 })).status, 200);
  assert.equal((await ben.get('/api/feed')).body.state, 'down');
  assert.ok((await ben.get('/api/me')).body.downUntil);
  const up = (await ben.post('/api/uploads', JPEG, { 'content-type': 'image/jpeg' })).body;
  assert.equal((await ben.post('/api/posts', { photos: [{ uploadId: up.id }] })).status, 423);
  await ben.post('/api/instead/done', { text: 'Walked to the river', kind: 'outside', minutes: 20 });
  clock += 31 * 60_000;
  assert.notEqual((await ben.get('/api/feed')).body.state, 'down');
  const end = (await ben.post('/api/me/phonedown/end')).body;
  assert.equal(end.did[0].text, 'Walked to the river');
  assert.ok(end.minutes >= 30);
});

test('a year in photos: one of your own posts per month, shared with your circle if you want', async () => {
  const pid = await post(ana, { caption: 'December' });
  const local = new Date(clock).toLocaleDateString('en-CA', { timeZone: tz });
  const [y, m] = local.split('-').map(Number);
  assert.ok((await ana.get(`/api/me/posts-by-month?y=${y}&m=${m}`)).body.posts.some((p) => p.id === pid));
  assert.equal((await ana.put('/api/me/year', { year: y, month: m, postId: pid })).status, 200);
  assert.equal((await ben.put('/api/me/year', { year: y, month: m, postId: pid })).status, 400, 'only your own posts');
  assert.deepEqual((await ben.get(`/api/users/ana/year?y=${y}`)).body.months.map((x) => x.id), [pid]);
  assert.equal((await cy.get(`/api/users/ana/year?y=${y}`)).status, 404, 'circle only');
  await ana.put('/api/me/year', { shared: false });
  assert.equal((await ben.get(`/api/users/ana/year?y=${y}`)).status, 404, 'private now');
});
