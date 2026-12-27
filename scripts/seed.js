// Seeds a demo Finite: you + four friends, delivered posts, a Memory, a birthday,
// a circle with a shared album, and a saved link. Run: npm run seed && npm start
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../src/api.js';
import * as R from '../src/rules.js';

const dataDir = path.resolve(process.env.DATA_DIR || './data');
if (fs.existsSync(path.join(dataDir, 'finite.db'))) {
  console.error(`${dataDir} already has data. Remove it first (rm -rf ${dataDir}) to reseed.`);
  process.exit(1);
}
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const PASSWORD = 'finite-demo-pass';

// Photos: macOS ships wallpaper thumbnails; convert a few to JPEG at seed time (not committed).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-seed-'));
const thumbs = '/System/Library/Desktop Pictures/.thumbnails';
const names = ['Big Sur Coastline', 'Catalina Sunset', 'Big Sur Road', 'Catalina Clouds', 'Big Sur Waters Edge', 'Catalina Rock', 'Big Sur Mountains', 'Catalina Shoreline', 'Big Sur Shore Rocks', 'Catalina Evening', 'Big Sur Horizon', 'Catalina Coast'];
const photos = [];
for (const n of names) {
  const src = path.join(thumbs, `${n}.heic`);
  if (!fs.existsSync(src)) continue;
  const out = path.join(tmp, `${n}.jpg`);
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', '--resampleWidth', '1080', src, '--out', out], { stdio: 'ignore' });
  photos.push(fs.readFileSync(out));
}
if (!photos.length) { console.error('No sample images found (this seed script uses macOS wallpapers).'); process.exit(1); }
let pi = 0;
const nextPhoto = () => photos[pi++ % photos.length];

let clock = Date.now();
const app = createApp({ dataDir, now: () => new Date(clock), openSignup: true, log: () => {} });
const server = http.createServer((q, r) => app.handle(q, r));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function client() {
  let cookie = '';
  return async (method, p, body, raw) => {
    const headers = { 'x-finite': '1', cookie };
    let payload;
    if (raw) { headers['content-type'] = 'image/jpeg'; payload = raw; }
    else if (body) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + p, { method, headers, body: payload });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await res.json();
    if (!res.ok) throw new Error(`${method} ${p}: ${j.error}`);
    return j;
  };
}
const at = (hoursAgo) => { clock = Date.now() - hoursAgo * 3600_000; };
async function post(c, caption, n = 1, extra = {}) {
  const ups = [];
  for (let i = 0; i < n; i++) ups.push({ uploadId: (await c('POST', '/api/uploads', null, nextPhoto())).id, alt: '' });
  return c('POST', '/api/posts', { caption, photos: ups, ...extra });
}

const you = client();
await you('POST', '/api/signup', { username: 'you', displayName: 'You', password: PASSWORD, tz });
await you('PATCH', '/api/me', { bio: 'Trying the slow internet.' });
const people = [
  ['maya', 'Maya Okafor', 'Ceramics, tea, long walks.'],
  ['sam', 'Sam Lindqvist', 'Mostly soup photos.'],
  ['jo', 'Jo Alvarez', 'Trail runner. Bad at sitting still.'],
  ['lee', 'Lee Park', 'Film camera, patient.'],
];
const c = {};
for (const [u, name, bio] of people) {
  const inv = await you('POST', '/api/invites');
  c[u] = client();
  await c[u]('POST', '/api/signup', { invite: inv.code, username: u, displayName: name, password: PASSWORD, tz });
  await c[u]('PATCH', '/api/me', { bio });
  // A personal invite puts them in your circle only once you say "yes, that's them".
  await you('POST', `/api/circle/requests/${(await c[u]('GET', '/api/me')).user.id}/confirm`);
}
// People you follow but don't know personally: no circle, likes only.
for (const [u, name, bio, mode] of [['nora', 'Nora Quinn', 'Illustrator. Draws her breakfast.', 'open'], ['theo', 'Theo Marsh', 'Woodworking, slowly.', 'approve']]) {
  c[u] = client();
  await c[u]('POST', '/api/signup', { username: u, displayName: name, password: PASSWORD, tz, invite: (await you('POST', '/api/invites')).code });
  await you('DELETE', `/api/circle/requests/${(await c[u]('GET', '/api/me')).user.id}`);
  await c[u]('PATCH', '/api/me', { bio, followMode: mode });
}
await you('POST', '/api/follows', { username: 'nora' });
await you('POST', '/api/follows', { username: 'theo' });
const theoReq = (await c.theo('GET', '/api/follows')).requests[0];
await c.theo('POST', `/api/follows/requests/${theoReq.id}/accept`);
// And someone who'd like to follow you.
c.ivy = client();
await c.ivy('POST', '/api/signup', { username: 'ivy', displayName: 'Ivy Chen', password: PASSWORD, tz, invite: (await you('POST', '/api/invites')).code });
await you('DELETE', `/api/circle/requests/${(await c.ivy('GET', '/api/me')).user.id}`);
await c.ivy('POST', '/api/follows', { username: 'you' });
// Avatars
for (const u of ['you', 'maya', 'sam', 'jo', 'lee', 'nora', 'theo']) {
  const cl = u === 'you' ? you : c[u];
  const up = await cl('POST', '/api/uploads', null, nextPhoto());
  await cl('PATCH', '/api/me', { avatarUploadId: up.id });
}

// Two days ago and yesterday (already delivered, inside the 3-day window).
at(50); await post(c.jo, 'Ridge loop before the rain. 14 km, zero notifications.', 2);
at(30); await post(c.lee, 'Finished a roll. This one was worth the wait.', 1, { location: 'Point Reyes' });
at(28); await post(c.maya, 'New glaze test. The blue one cracked; I love it anyway.', 3);
at(27); await post(c.sam, 'Soup number 41. Leek and potato.', 1);
at(26); await post(c.nora, 'Tuesday’s breakfast, in ink.', 1);
at(3); await post(c.theo, 'Walnut stool, finally square.', 2);
at(2); const mayaCircle = (await post(c.maya, 'Just for my circle: the kiln is fixed!', 1, { audience: 'circle' })).id;
{ // Maya and Sam know each other too: they met up and Sam scanned Maya's code.
  const code = await c.maya('GET', '/api/circle/code');
  const hold = await c.sam('POST', '/api/circle/hold', { token: code.token });
  await c.sam('POST', '/api/circle/join', { hold: hold.hold });
}
at(0.5); await c.sam('POST', `/api/posts/${mayaCircle}/comments`, { text: 'Finally!! Bowls for everyone' });
// Today, before the latest delivery (or still waiting, depending on the time you run this).
at(0.2); await post(c.jo, 'Posted just now. Friends see this at the next delivery.', 1);

// You: a circle with a shared album, an imported post from years ago today (a Memory), today's post.
const friends = await you('GET', '/api/friends');
const ids = Object.fromEntries(friends.map((f) => [f.username, f.id]));
const fam = await you('POST', '/api/circles', { name: 'Close friends', memberIds: [ids.maya, ids.sam], albumTitle: 'Summer at the lake' });
at(40); 
for (const [who, cap] of [['maya', 'Dock at 7am'], ['sam', 'Someone forgot the paddles']]) {
  const up = await c[who]('POST', '/api/uploads', null, nextPhoto());
  await c[who]('POST', '/api/posts', { albumCircleId: fam.id, caption: cap, photos: [{ uploadId: up.id }] });
}
clock = Date.now();
const loc = R.local(new Date(), tz);
for (const yearsAgo of [3, 6]) {
  const up = await you('POST', '/api/uploads', null, nextPhoto());
  const takenAt = R.zoned(`${loc.y - yearsAgo}-${String(loc.m).padStart(2, '0')}-${String(loc.d).padStart(2, '0')}`, 12 * 60, tz).getTime();
  await you('POST', '/api/import/post', { caption: `Imported from Instagram, ${yearsAgo} years ago today.`, takenAt, photos: [{ uploadId: up.id }] });
}
await c.maya('PATCH', '/api/me', { birthday: loc.md });
// Instead: what friends did, a plan, and one photo of real life.
clock = Date.now() - 3 * 3600_000;
const swim = await c.jo('POST', '/api/instead/done', { text: 'Ran the river loop', kind: 'move', minutes: 35 });
await c.maya('POST', '/api/instead/done', { text: 'Threw three bowls on the wheel', kind: 'make', minutes: 60 });
await c.sam('POST', '/api/instead/done', { text: 'Called my grandma', kind: 'people', minutes: 20 });
await c.lee('POST', '/api/instead/done', { text: 'Read two chapters of a paperback', kind: 'read', minutes: 40 });
const up = await c.jo('POST', '/api/uploads', null, nextPhoto());
await c.jo('POST', '/api/posts', { caption: 'Legs are toast.', insteadDoneId: swim.done.id, photos: [{ uploadId: up.id }] });
clock = Date.now();
await c.maya('POST', '/api/plans', { text: 'Sunday pottery session, I have extra clay', place: 'Maya’s studio', startsAt: (() => { const d = new Date(Date.now() + 2 * 86400_000); d.setHours(11, 0, 0, 0); return d.toISOString(); })() });
await c.sam('POST', '/api/plans', { text: 'Soup night. Bring bread', place: 'Sam’s place', startsAt: (() => { const d = new Date(Date.now() + 86400_000); d.setHours(19, 0, 0, 0); return d.toISOString(); })() });
await you('PUT', '/api/today/settings', { place: { name: 'Brooklyn', lat: 40.65, lon: -73.95 }, unit: 'f' });
await you('PUT', '/api/today/links', { items: [{ label: 'Guitar lesson', url: 'https://www.justinguitar.com/' }, { label: 'Library', url: 'https://libbyapp.com/' }, { label: 'Music', url: 'https://music.apple.com/' }] });
for (const [role, app] of [['maps', 'google-maps'], ['music', 'spotify'], ['books', 'libby'], ['recipes', 'nyt-cooking'], ['games', 'lichess']]) await you('PUT', '/api/apps', { role, app });
await you('PUT', '/api/instead/mine', { items: ['Practice guitar', 'Text an old friend', 'Walk to the bakery'] });
await you('POST', '/api/instead/done', { ideaId: 'tea' });
await you('POST', '/api/outside/save', { url: 'https://en.wikipedia.org/wiki/Slow_movement_(culture)', title: 'The Slow Movement (Wikipedia)' });

server.close(); app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Seeded ${dataDir}
  Log in as:  you / ${PASSWORD}   (friends: maya, sam, jo, lee, same password)
  Today is Maya's birthday, and you have two Memories from this date.
  Start:      npm start   →  http://localhost:8787`);
