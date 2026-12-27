import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/api.js';

// FINITE_NO_DELIVERIES=1 (instantDelivery): a test mode where posts show up right away.
test('no-deliveries test mode: a friend’s post is in the feed straight away', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-instant-'));
  const clock = Date.parse('2026-12-15T15:20:00Z'); // 10:20 AM in New York, 20 minutes after a delivery
  const app = createApp({ dataDir, now: () => new Date(clock), openSignup: true, instantDelivery: true, log: () => {} });
  const server = http.createServer((q, r) => app.handle(q, r));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    return async (method, p, body, headers = {}) => {
      const h = { 'x-finite': '1', ...headers };
      if (cookie) h.cookie = cookie;
      let payload = body;
      if (body && !(body instanceof Buffer)) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
      const res = await fetch(base + p, { method, headers: h, body: payload });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      return { status: res.status, body: await res.json().catch(() => null) };
    };
  };
  try {
    const a = client(), b = client();
    const tz = 'America/New_York';
    assert.equal((await a('POST', '/api/signup', { username: 'ari', password: 'long enough pass', tz })).status, 200);
    assert.equal((await b('POST', '/api/signup', { username: 'bo', password: 'long enough pass', tz })).status, 200);
    const code = (await a('GET', '/api/circle/code')).body;
    const hold = (await b('POST', '/api/circle/hold', { token: code.token })).body;
    assert.equal((await b('POST', '/api/circle/join', { hold: hold.hold })).status, 200);
    assert.ok((await a('GET', '/api/friends')).body.some((f) => f.username === 'bo'), 'friends');
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x0b, 0x08, 0x05, 0xdc, 0x04, 0xb0, 0x01, 0x01, 0x11, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x12, 0xff, 0xd9])]);
    const up = (await b('POST', '/api/uploads', jpeg, { 'content-type': 'image/jpeg' })).body;
    const p = await b('POST', '/api/posts', { caption: 'Right now', photos: [{ uploadId: up.id }] });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.deliversAt ?? null, null, 'no delivery time to wait for');
    const f = (await a('GET', '/api/feed')).body;
    assert.equal(f.testMode, true, 'the app knows not to show the quote page when you’re caught up');
    assert.ok(f.items.some((x) => x.caption === 'Right now' || x.post?.caption === 'Right now'), JSON.stringify(f).slice(0, 300));
  } finally { server.close(); app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); }
});
