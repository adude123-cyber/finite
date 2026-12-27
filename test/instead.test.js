import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/api.js';
import * as I from '../src/ideas.js';

// Tuesday 2026-12-15, 10:00 in New York.
let clock = Date.parse('2026-12-15T15:00:00Z');
const tz = 'America/New_York';
let server, base, app, dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-instead-'));
  fs.mkdirSync(path.join(dataDir, 'downloads'));
  fs.writeFileSync(path.join(dataDir, 'downloads', 'Longform.zip'), 'PK fake');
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
    if (body !== undefined && !(body instanceof Buffer)) { h['content-type'] = 'application/json'; body = JSON.stringify(body); }
    const res = await fetch(base + p, { method, headers: h, body, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, body: ct.includes('json') ? await res.json() : await res.text(), headers: res.headers };
  };
  return { call, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), del: (p) => call('DELETE', p), put: (p, b) => call('PUT', p, b) };
}
const a = client(), b = client(), c = client();
const signup = (cl, username) => cl.post('/api/signup', { username, password: 'long enough pass', displayName: username, tz });

test('open sign-up: no invite needed, then circles in person', async () => {
  assert.equal((await a.get('/api/state')).body.openSignup, true);
  for (const [cl, n] of [[a, 'ana'], [b, 'ben'], [c, 'cy']]) assert.equal((await signup(cl, n)).status, 200);
  assert.equal((await signup(client(), 'x1') && await client().post('/api/signup', { username: 'x2', password: 'long enough pass', invite: 'NOPE', tz })).status, 400, 'a bad invite is an error, not silently ignored');
  // Circles are made in person: one shows a code, the other scans it.
  const meet = async (shows, scans) => {
    const code = (await shows.get('/api/circle/code')).body;
    const hold = await scans.post('/api/circle/hold', { token: code.token });
    assert.equal(hold.status, 200, JSON.stringify(hold.body));
    assert.equal((await scans.post('/api/circle/join', { hold: hold.body.hold })).status, 200);
  };
  await meet(a, b);
  assert.deepEqual((await a.get('/api/friends')).body.map((f) => f.username), ['ben']);
  await meet(c, a);
  assert.deepEqual((await a.get('/api/friends')).body.map((f) => f.username).sort(), ['ben', 'cy']);
  assert.equal((await a.post('/api/friends/request', { username: 'cy' })).status, 404, 'no adding to your circle by username');
});

test('instead: three ideas from different kinds, stable, shuffle limited', async () => {
  const r1 = (await a.get('/api/instead')).body;
  assert.equal(r1.ideas.length, 3);
  assert.equal(new Set(r1.ideas.map((i) => i.kind)).size, 3);
  assert.deepEqual((await a.get('/api/instead')).body.ideas.map((i) => i.id), r1.ideas.map((i) => i.id));
  const r2 = (await a.get('/api/instead?shuffle=1')).body;
  assert.notDeepEqual(r2.ideas.map((i) => i.id), r1.ideas.map((i) => i.id));
  assert.equal((await a.get('/api/instead?shuffle=99')).body.shufflesLeft, 0);
  // Evening-only ideas never appear in the morning.
  for (let h = 0; h < 24; h++) for (const i of I.pick({ userId: 1, day: 'd', hour: h })) {
    if (i.when === 'evening') assert.ok(h >= 17 && h < 23);
    if (i.when === 'day') assert.ok(h >= 7 && h < 19);
  }
});

test('instead: logging things done, with stats and Longform numbers side by side', async () => {
  const idea = (await a.get('/api/instead')).body.ideas[0];
  const r = await a.post('/api/instead/done', { ideaId: idea.id });
  assert.equal(r.body.stats.today.done, 1);
  assert.ok(!(await a.get('/api/instead')).body.ideas.some((i) => i.id === idea.id), 'done ideas leave today’s picks');
  const own = await a.post('/api/instead/done', { text: 'Fixed my bike', kind: 'make', minutes: 25 });
  assert.equal(own.body.stats.today.minutes, idea.minutes + 25);
  assert.equal((await a.post('/api/instead/done', { text: '' })).status, 400);
  assert.equal((await a.post('/api/instead/done', { ideaId: 'nope' })).status, 400);
  await a.del(`/api/instead/done/${own.body.done.id}`);
  assert.equal((await b.del(`/api/instead/done/${r.body.done.id}`)).status, 200);
  let st = (await a.get('/api/instead')).body.stats;
  assert.equal(st.today.done, 1, 'someone else can’t delete your entries');
  assert.equal(st.macLinked, false);
  assert.equal(st.week.length, 7);

  // Link a Mac and send a summary: reaches show up beside things done.
  const code = (await a.post('/api/device/pair-code')).body.code;
  const link = await fetch(base + '/api/device/link', { method: 'POST', headers: { 'content-type': 'application/json', 'x-finite-client': 'longform' }, body: JSON.stringify({ code, name: 'Test Mac' }) }).then((x) => x.json());
  const auth = { authorization: `Bearer ${link.token}`, 'content-type': 'application/json' };
  await fetch(base + '/api/device/summary', { method: 'POST', headers: auth, body: JSON.stringify({ days: [{ date: '2026-12-15', reaches: 6, intervalSec: 2520 }] }) });
  st = (await a.get('/api/instead')).body.stats;
  assert.equal(st.macLinked, true);
  assert.equal(st.today.reaches, 6);
  assert.equal(st.today.intervalSec, 2520);
  const sum = await fetch(base + '/api/device/summary', { headers: auth }).then((x) => x.json());
  assert.equal(typeof sum.idea, 'string');
  assert.equal(sum.doneToday, 1);

  const mine = await a.put('/api/instead/mine', { items: ['Call grandma', '', 'Practice guitar'] });
  assert.deepEqual(mine.body.mine, ['Call grandma', 'Practice guitar']);
});

test('plans: friends see them and can say they are in; strangers cannot', async () => {
  const p = await a.post('/api/plans', { text: 'Walk by the river', place: 'Main St bridge', startsAt: '2026-12-15T23:00:00Z' });
  assert.equal(p.status, 200);
  const seen = (await b.get('/api/instead')).body.plans;
  assert.equal(seen[0].text, 'Walk by the river');
  assert.equal((await b.post(`/api/plans/${p.body.id}/join`, { in: true })).status, 200);
  assert.deepEqual((await a.get('/api/instead')).body.plans[0].going.map((x) => x.username), ['ben']);
  const d = client(); await signup(d, 'dee');
  assert.equal((await d.get('/api/instead')).body.plans.length, 0);
  assert.equal((await d.post(`/api/plans/${p.body.id}/join`, {})).status, 404);
  assert.equal((await a.post('/api/plans', { text: 'Later', startsAt: '2027-06-01T00:00:00Z' })).status, 400);
  const sum = (await b.get('/api/instead')).body;
  assert.equal(sum.plans[0].imIn, true);
});

test('website and download are served', async () => {
  const site = await fetch(base + '/site');
  assert.equal(site.status, 200);
  const dl = await fetch(base + '/download/Longform.zip');
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get('content-disposition'), /Longform\.zip/);
});

async function jpeg() {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0x00, 0x01, 0x00, 0x01, 0x01, 0x11, 0x00]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x12, 0xff, 0xd9]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, sos]);
}

test('friends see what you do instead, with an optional photo that skips the daily-post rule', async () => {
  const done = (await b.post('/api/instead/done', { text: 'Swam in the lake', kind: 'outside', minutes: 40 })).body.done;
  let feed = (await a.get('/api/instead')).body.friends;
  assert.equal(feed[0].text, 'Swam in the lake');
  assert.equal(feed[0].user.username, 'ben');
  assert.equal((await c.get('/api/instead')).body.friends.some((x) => x.text === 'Swam in the lake'), false, 'only friends');

  const up = await fetch(base + '/api/uploads', { method: 'POST', headers: { 'x-finite': '1', 'content-type': 'image/jpeg', cookie: '' }, body: await jpeg() });
  assert.equal(up.status, 401);
  // Ben already posted today? No: share a normal post first, then an Instead photo still works.
  const up1 = await b.call('POST', '/api/uploads', await jpeg(), { 'content-type': 'image/jpeg' });
  assert.equal((await b.post('/api/posts', { caption: 'Normal post', photos: [{ uploadId: up1.body.id }] })).status, 200);
  const up2 = await b.call('POST', '/api/uploads', await jpeg(), { 'content-type': 'image/jpeg' });
  const p = await b.post('/api/posts', { caption: 'Cold!', insteadDoneId: done.id, photos: [{ uploadId: up2.body.id }] });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  const post = (await b.get(`/api/posts/${p.body.id}`)).body;
  assert.equal(post.instead, 'Swam in the lake');
  assert.equal((await b.post('/api/posts', { insteadDoneId: done.id, photos: [] })).status, 400, 'one photo per thing');
  feed = (await a.get('/api/instead')).body.friends;
  assert.equal(feed[0].hasPhoto, true);

  await b.put('/api/instead/share', { share: false });
  assert.equal((await a.get('/api/instead')).body.friends.some((x) => x.user.username === 'ben'), false, 'sharing can be turned off');
  assert.equal((await b.get('/api/instead')).body.share, false);
});
