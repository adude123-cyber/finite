// Finite 2.0: circles (in person or a confirmed invite), following (search, no suggestions),
// comments in circles only, delivery sessions, blocking, reporting and deleting your account.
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
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-social-'));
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

const ana = client(), ben = client(), cy = client(), dee = client();

test('session rule: open, then spent after the grace period', () => {
  assert.equal(R.sessionState(null, 0), 'new');
  assert.equal(R.sessionState({ last_seen_at: 0, ended_at: null }, R.SESSION_GRACE_MS), 'open');
  assert.equal(R.sessionState({ last_seen_at: 0, ended_at: null }, R.SESSION_GRACE_MS + 1), 'ended');
  assert.equal(R.sessionState({ last_seen_at: 0, ended_at: 5 }, 10), 'ended');
});

test('circles: in person with a code that changes every 30 seconds; never by username', async () => {
  for (const [c, n] of [[ana, 'ana'], [ben, 'ben'], [cy, 'cy'], [dee, 'dee']]) assert.equal((await signup(c, n)).status, 200);
  assert.equal((await meet(ana, ben)).status, 200);
  assert.deepEqual((await ana.get('/api/friends')).body.map((f) => f.username), ['ben']);

  // A code is good for its 30-second slot and the one after, then it's useless.
  const old = (await ana.get('/api/circle/code')).body;
  clock += 61_000;
  assert.equal((await cy.post('/api/circle/hold', { token: old.token })).status, 400, 'a photo of an old code doesn’t work');
  assert.equal((await cy.post('/api/circle/hold', { token: old.token.replace(/.$/, 'x') })).status, 400);
  assert.equal((await ana.post('/api/friends/request', { username: 'cy' })).status, 404, 'no circle requests to strangers');

  // Someone new scans first, signs up within 15 minutes, and lands in the circle.
  const code = (await ana.get('/api/circle/code')).body;
  const hold = (await client().post('/api/circle/hold', { token: code.token })).body;
  assert.equal(hold.inviter.username, 'ana');
  const eve = client();
  assert.equal((await signup(eve, 'eve', { hold: hold.hold })).status, 200);
  assert.ok((await eve.get('/api/friends')).body.some((f) => f.username === 'ana'));
  assert.equal((await client().post('/api/circle/join', { hold: hold.hold })).status, 401);
});

test('circles: a personal invite needs the inviter to say yes; the cap is 150', async () => {
  const inv = (await ana.post('/api/invites')).body;
  const r = await dee.post(`/api/invite/${inv.code}/accept`);
  assert.equal(r.body.waitingForConfirm, true);
  assert.equal((await dee.get('/api/friends')).body.length, 0);
  const deeId = await id(dee);
  assert.equal((await ana.post(`/api/circle/requests/${deeId}/confirm`)).status, 200);
  assert.ok((await dee.get('/api/friends')).body.some((f) => f.username === 'ana'));

  // Fill Cy's circle to 150 directly in the database, then a 151st is refused, kindly.
  const cyId = await id(cy);
  const ins = app.db.prepare('INSERT INTO users (username, display_name, pass_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?)');
  const fr = app.db.prepare('INSERT INTO friendships VALUES (?, ?, ?)');
  for (let i = 0; i < 150; i++) {
    const uid = Number(ins.run(`filler${i}`, `Filler ${i}`, 'x', 'x', clock).lastInsertRowid);
    fr.run(cyId, uid, clock); fr.run(uid, cyId, clock);
  }
  const full = await meet(cy, ben);
  assert.equal(full.status, 409); assert.match(full.body.error, /150/);
  assert.equal((await cy.get('/api/me')).body.circleSize, 150);
  app.db.prepare("DELETE FROM users WHERE username LIKE 'filler%'").run();
});

test('following: search finds people (never suggests), open by default, approval if you choose, latest post at once', async () => {
  assert.equal((await ben.patch('/api/me', { searchable: false })).status, 200);
  const found = (await cy.get('/api/search?q=an')).body.results.map((x) => x.username);
  assert.ok(found.includes('ana'));
  assert.equal((await cy.get('/api/search?q=be')).body.results.length, 0, 'hidden from search');
  assert.equal((await cy.get('/api/search?q=ben')).body.results[0].username, 'ben', 'but the exact username still finds them');
  assert.equal((await cy.get('/api/search')).body.results.length, 0, 'no query, no list: nothing is suggested');

  assert.equal((await ana.get('/api/me')).body.followMode, 'open', 'following is open by default');
  await ana.patch('/api/me', { followMode: 'approve' });
  await post(ana, { caption: 'Ana for followers' });
  clock = Date.parse('2026-12-15T16:05:00Z'); // next delivery
  assert.equal((await cy.post('/api/follows', { username: 'ana' })).body.relation, 'requested');
  assert.equal((await cy.get('/api/users/ana')).body.posts.length, 0, 'nothing until approved');
  const anaReq = (await ana.get('/api/follows')).body.requests;
  assert.deepEqual(anaReq.map((x) => x.username), ['cy']);
  assert.equal((await ana.post(`/api/follows/requests/${anaReq[0].id}/accept`)).status, 200);
  const f = (await cy.get('/api/feed')).body;
  assert.deepEqual(posts(f), ['Ana for followers']);
  assert.equal(f.items.find((i) => i.post).label, 'New to you');
  assert.equal(f.items.find((i) => i.post).post.canComment, false, 'followers like, they don’t comment');

  await ben.patch('/api/me', { followMode: 'open' });
  assert.equal((await cy.post('/api/follows', { username: 'ben' })).body.relation, 'following');
});

test('audience: circle-only posts stay in the circle; feed is newest first', async () => {
  clock = Date.parse('2026-12-16T15:10:00Z');
  await post(ana, { caption: 'Circle only', audience: 'circle' });
  clock += 60_000;
  await post(ben, { caption: 'Ben for everyone' });
  clock = Date.parse('2026-12-16T16:01:00Z');
  const cyFeed = posts((await cy.get('/api/feed')).body);
  assert.ok(!cyFeed.includes('Circle only'), 'a follower never sees circle-only posts');
  assert.ok(cyFeed.includes('Ben for everyone'));
  assert.deepEqual(posts((await dee.get('/api/feed')).body), ['Circle only', 'Ana for followers'], 'Dee is in Ana’s circle: both of Ana’s posts, newest first');
  const anaFeed = posts((await ana.get('/api/feed')).body);
  assert.deepEqual(anaFeed, ['Ben for everyone'], 'circle members see each other’s posts');
});

test('delivery sessions: scroll as long as you like, leave, then wait; circles stay open', async () => {
  clock = Date.parse('2026-12-17T15:00:30Z');
  await post(ben, { caption: 'Thursday' });
  clock = Date.parse('2026-12-17T16:00:30Z');
  assert.equal((await ana.get('/api/feed')).body.state, 'ok');
  for (let i = 0; i < 8; i++) { clock += 15_000; await ana.post('/api/presence', { area: 'app' }); } // 2 minutes of scrolling
  assert.equal((await ana.get('/api/feed')).body.state, 'ok', 'still in the session');
  clock += 90_000; // a quick text
  assert.equal((await ana.get('/api/feed')).body.state, 'ok', 'short breaks don’t end it');
  clock += 3 * 60_000; // closed the app
  const w = (await ana.get('/api/feed')).body;
  assert.equal(w.state, 'waiting');
  assert.equal(w.items.length, 0);
  assert.equal(w.nextDelivery, '2026-12-17T17:00:00.000Z');
  const prof = (await ana.get('/api/users/ben')).body;
  assert.ok(prof.posts.length >= 2, 'your circle is open any time');

  clock = Date.parse('2026-12-17T17:00:10Z');
  assert.notEqual((await ana.get('/api/feed')).body.state, 'waiting', 'the next delivery opens a new session');
  const done = (await ana.post('/api/feed/done')).body;
  assert.ok(done.summary && done.summary.minutes >= 1);
  assert.equal((await ana.get('/api/feed')).body.state, 'waiting', '“I’m done” spends it at once');
});

test('comments: only the circle, no counts', async () => {
  clock = Date.parse('2026-12-18T15:00:30Z');
  const pid = await post(ana, { caption: 'Comment on me' });
  assert.equal((await ben.post(`/api/posts/${pid}/comments`, { text: 'Lovely' })).status, 200);
  assert.equal((await cy.post(`/api/posts/${pid}/comments`, { text: 'Hi' })).status, 403, 'followers can’t comment');
  assert.equal((await cy.get(`/api/posts/${pid}/comments`)).status, 404, 'or read them');
  const list = (await ana.get(`/api/posts/${pid}/comments`)).body.comments;
  assert.deepEqual(list.map((c) => c.text), ['Lovely']);
  assert.equal(list[0].canDelete, true, 'the poster can remove any comment on their post');
  const dto = (await ana.get(`/api/posts/${pid}`)).body;
  assert.equal(dto.hasComments, true);
  assert.equal(JSON.stringify(dto).match(/commentCount|count/i), null);
  assert.equal((await ana.del(`/api/comments/${list[0].id}`)).status, 200);
});

test('blocking hides people both ways; reports reach the admin; deleting an account removes everything', async () => {
  // Ana blocks Cy: no follow, no search, no profile, either way.
  const cyId = await id(cy);
  assert.equal((await ana.post('/api/blocks', { userId: cyId })).status, 200);
  assert.equal((await cy.get('/api/users/ana')).status, 404);
  assert.equal((await ana.get('/api/users/cy')).status, 404);
  assert.equal((await cy.get('/api/search?q=ana')).body.results.length, 0);
  assert.equal((await cy.post('/api/follows', { username: 'ana' })).status, 404);

  // Ben reports Dee; Ana (the first account, admin) sees it and removes it.
  const deeId = await id(dee);
  assert.equal((await ben.post('/api/reports', { kind: 'user', id: deeId, reason: 'Spam' })).status, 200);
  assert.equal((await ben.get('/api/admin/reports')).status, 404, 'only the admin sees reports');
  const reps = (await ana.get('/api/admin/reports')).body;
  assert.equal(reps[0].what.username, 'dee');
  assert.equal((await ana.post(`/api/admin/reports/${reps[0].id}`, { action: 'dismiss' })).status, 200);

  // Ben deletes his account: posts, photos and connections go with it.
  const benPhotos = app.db.prepare('SELECT id FROM photos WHERE owner_id = (SELECT id FROM users WHERE username = ?)').all('ben').map((p) => p.id);
  assert.ok(benPhotos.length > 0);
  assert.equal((await ben.del('/api/me', { password: 'wrong' })).status, 401);
  assert.equal((await ben.del('/api/me', { password: 'long enough pass' })).status, 200);
  assert.equal((await ben.get('/api/me')).status, 401);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM users WHERE username = 'ben'").get().n, 0);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM posts WHERE user_id NOT IN (SELECT id FROM users)').get().n, 0);
  for (const p of benPhotos) assert.equal(fs.existsSync(path.join(dataDir, 'photos', `${p}.jpg`)), false);
  assert.ok(!(await ana.get('/api/friends')).body.some((f) => f.username === 'ben'));
});

test('your week: time here, deliveries read, things done instead, days you posted (only for you)', async () => {
  const c = client();
  assert.equal((await signup(c, 'wren')).status, 200);
  await post(c, { caption: 'One' });
  await c.get('/api/feed');
  for (let i = 0; i < 5; i++) { clock += 15_000; await c.post('/api/presence', { area: 'app' }); }
  await c.post('/api/instead/done', { ideaId: 'tea' });
  const w = (await c.get('/api/me/week')).body;
  assert.equal(w.week.length, 7);
  assert.equal(w.totals.deliveries, 1);
  assert.equal(w.totals.done, 1);
  assert.equal(w.totals.postedDays, 1);
  assert.ok(w.week.at(-1).minutes >= 1);
  assert.equal((await client().get('/api/me/week')).status, 401);
});

test('deliveries: your circle in full, everyone else only their latest new post', async () => {
  const me = client(), pal = client(), star = client();
  await signup(me, 'robin'); await signup(pal, 'pal'); await signup(star, 'star');
  await meet(me, pal);
  await me.post('/api/follows', { username: 'star' });
  clock += 2 * 3600_000;
  for (let i = 1; i <= 3; i++) { for (const [c, n] of [[pal, 'Pal'], [star, 'Star']]) await post(c, { caption: `${n} ${i}` }); clock += 20 * 3600_000; }
  clock += 7 * 3600_000; // daytime, not bedtime
  const caps = posts((await me.get('/api/feed')).body);
  assert.deepEqual(caps.filter((c) => c.startsWith('Star')), ['Star 3'], 'one latest post from someone you follow');
  assert.ok(caps.filter((c) => c.startsWith('Pal')).length >= 2, 'your circle comes in full');
});

test('search opens only while a delivery is open', async () => {
  const c = client();
  await signup(c, 'heron');
  assert.equal((await c.get('/api/search/status')).body.open, true);
  assert.equal((await c.get('/api/search?q=pal')).status, 200);
  await c.get('/api/feed');
  await c.post('/api/feed/done');
  const st = (await c.get('/api/search/status')).body;
  assert.equal(st.open, false);
  assert.ok(st.opensAt);
  assert.equal((await c.get('/api/search?q=pal')).status, 423);
  assert.equal((await c.get('/api/ig/resolve?q=alice.bsky.social')).status, 423);
  clock += 3600_000; // the next delivery
  await c.get('/api/feed');
  assert.equal((await c.get('/api/search?q=pal')).status, 200);
});
