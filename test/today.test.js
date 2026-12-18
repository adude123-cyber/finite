import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/api.js';
import * as T from '../src/today.js';
import * as I from '../src/ideas.js';
import * as Apps from '../src/apps.js';

const tz = 'America/New_York';

// ---------- pure functions ----------

test('sun times match published values within a few minutes', () => {
  const near = (ms, iso) => assert.ok(Math.abs(ms - Date.parse(iso)) < 4 * 60_000, `${new Date(ms).toISOString()} vs ${iso}`);
  const london = T.sunTimes('2024-06-21', 51.5074, -0.1278);
  near(london.sunrise, '2024-06-21T03:43:00Z');
  near(london.sunset, '2024-06-21T20:21:00Z');
  const nyc = T.sunTimes('2026-12-15', 40.7128, -74.006);
  near(nyc.sunrise, '2026-12-15T12:13:00Z'); // 7:13 AM EST
  near(nyc.sunset, '2026-12-15T21:29:00Z'); // 4:29 PM EST
  assert.equal(T.sunTimes('2026-12-15', 78.2, 15.6).polar, 'night');
});

const ICS = [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:a', 'SUMMARY:Standup', 'DTSTART;TZID=America/New_York:20261201T093000', 'DTEND;TZID=America/New_York:20261201T094500',
  'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'EXDATE;TZID=America/New_York:20261216T093000', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:b', 'SUMMARY:Dentist\\, Dr. Lee', 'DTSTART:20261215T200000Z', 'DTEND:20261215T204500Z',
  'BEGIN:VALARM', 'SUMMARY:ignore me', 'END:VALARM', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:c', 'SUMMARY:Mum’s birthday', 'DTSTART;VALUE=DATE:20201215', 'DTEND;VALUE=DATE:20201216', 'RRULE:FREQ=YEARLY', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:d', 'SUMMARY:Book club', 'DTSTART;TZID=W. Europe Standard Time:20260908T190000', 'DURATION:PT2H', 'RRULE:FREQ=MONTHLY;BYDAY=3TU', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:e', 'SUMMARY:Cancelled thing', 'STATUS:CANCELLED', 'DTSTART:20261215T170000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:f', 'SUMMARY:Gym', 'DTSTART:20261201T230000Z', 'RRULE:FREQ=DAILY;COUNT=10', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a', 'RECURRENCE-ID;TZID=America/New_York:20261217T093000', 'SUMMARY:Standup (moved)',
  'DTSTART;TZID=America/New_York:20261217T110000', 'DTEND;TZID=America/New_York:20261217T111500', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n').replace('SUMMARY:Dentist\\, Dr. Lee', 'SUMMARY:Dentist\\, Dr.\r\n  Lee'); // a folded line

test('calendar: recurring, all-day, folded, time zones, exceptions, cancellations', () => {
  const ev = T.parseICS(ICS);
  const day = (d) => T.eventsOn(ev, d, tz).map((e) => e.allDay ? `all ${e.title}` : `${new Date(e.start).toISOString().slice(11, 16)} ${e.title}`);
  // Tue Dec 15 2026: birthday, standup 9:30 EST, book club (3rd Tuesday, 19:00 Berlin = 13:00 EST), dentist.
  assert.deepEqual(day('2026-12-15'), ['all Mum’s birthday', '14:30 Standup', '18:00 Book club', '20:00 Dentist, Dr. Lee']);
  assert.deepEqual(day('2026-12-16'), [], 'standup skipped by EXDATE');
  assert.deepEqual(day('2026-12-17'), ['16:00 Standup (moved)'], 'moved occurrence replaces the original');
  assert.deepEqual(day('2026-12-19'), [], 'weekend');
  assert.equal(day('2026-12-08').includes('18:00 Book club'), false, 'the 2nd Tuesday is not the 3rd');
  assert.deepEqual(T.eventsOn(ev, '2026-12-08', tz).filter((e) => e.title === 'Gym').length, 1, 'COUNT=10 covers Dec 1–10');
  assert.deepEqual(T.eventsOn(ev, '2026-12-12', tz).filter((e) => e.title === 'Gym').length, 0, 'and then stops');
});

test('Shortcut lines: times in either clock, all-day when there’s no time', () => {
  assert.deepEqual(T.parseLines('9:00 AM Standup\n14:30 – Dentist\nAll Day Mum’s birthday\nGym\n12:15pm Lunch\n12:00 AM Midnight thing'), [
    { title: 'Standup', minutes: 540 }, { title: 'Dentist', minutes: 870 }, { title: 'Mum’s birthday', minutes: null },
    { title: 'Gym', minutes: null }, { title: 'Lunch', minutes: 735 }, { title: 'Midnight thing', minutes: 0 },
  ]);
});

test('weather summary spots rain within 6 hours', () => {
  const now = Date.parse('2026-12-15T15:10:00Z');
  const hr = (h) => Date.parse(`2026-12-15T${String(h).padStart(2, '0')}:00:00Z`) / 1000;
  const w = T.summarizeWeather({
    current: { temperature_2m: 41.4, weather_code: 2 },
    daily: { temperature_2m_max: [44.6], temperature_2m_min: [30.1] },
    hourly: { time: [hr(15), hr(16), hr(17), hr(18)], weather_code: [2, 3, 61, 63], precipitation_probability: [5, 30, 80, 90] },
  }, now, 'f');
  assert.equal(w.temp, 41); assert.equal(w.text, 'Partly cloudy'); assert.equal(w.high, 45); assert.equal(w.low, 30);
  assert.equal(new Date(w.rainAt).toISOString(), '2026-12-15T17:00:00.000Z');
  assert.equal(w.tooCold, false);
});

test('ideas bend to the day: rain keeps them indoors, a meeting keeps them short, sunset leads', () => {
  const base = { userId: 1, day: '2026-12-15', hour: 15 };
  for (let sh = 0; sh < 4; sh++) {
    assert.ok(I.pick({ ...base, shuffle: sh, ctx: { rainAt: 1 } }).every((i) => i.where !== 'out'));
    assert.ok(I.pick({ ...base, shuffle: sh, ctx: { nextEvent: { title: 'x', at: 1 } } }).every((i) => i.minutes > 0 && i.minutes <= 10));
  }
  const sunset = I.pick({ ...base, ctx: { sunset: 123 } });
  assert.equal(sunset[0].id, 'sunset'); assert.equal(sunset[0].at, 123); assert.match(sunset[0].text, /\{at\}/);
  assert.equal(I.pick({ ...base, ctx: { sunset: 123, rainAt: 5 } })[0].id === 'sunset', false, 'no sunset in the rain');
  assert.equal(I.pick({ ...base, ctx: { freeEvening: true } })[0].id, 'make-plan');
  assert.equal(I.pick({ ...base, ctx: { freeEvening: true } }).length, 3);
  assert.match(I.contextNote({ rainAt: 5 }).text, /indoors/);
});

// ---------- API, with a fake Open-Meteo and a fake calendar host ----------

let clock = Date.parse('2026-12-15T19:10:00Z'); // 2:10 PM in New York
let server, base, app, dataDir, fake, fakeBase;
let forecasts = 0;
let forecast = null;

before(async () => {
  fake = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/v1/search') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ results: [{ name: 'Brooklyn', admin1: 'New York', country: 'United States', latitude: 40.65, longitude: -73.95 }] }));
    }
    if (u.pathname === '/v1/forecast') {
      forecasts++;
      assert.equal(u.searchParams.get('temperature_unit'), 'fahrenheit');
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(forecast));
    }
    if (u.pathname === '/cal.ics') { res.setHeader('content-type', 'text/calendar'); return res.end(ICS); }
    if (u.pathname === '/todo.ics') {
      const d = new Date(clock).toISOString().slice(0, 10).replace(/-/g, '');
      const ago = new Date(clock - 2 * 86400_000).toISOString().slice(0, 10).replace(/-/g, '');
      const later = new Date(clock + 7 * 86400_000).toISOString().slice(0, 10).replace(/-/g, '');
      return res.end(['BEGIN:VCALENDAR',
        'BEGIN:VTODO', 'UID:t1', 'SUMMARY:Pay rent', `DUE;VALUE=DATE:${d}`, 'END:VTODO',
        'BEGIN:VTODO', 'UID:t2', 'SUMMARY:Call the vet', `DUE;VALUE=DATE:${ago}`, 'END:VTODO',
        'BEGIN:VTODO', 'UID:t3', 'SUMMARY:Done already', `DUE;VALUE=DATE:${d}`, 'STATUS:COMPLETED', 'END:VTODO',
        'BEGIN:VTODO', 'UID:t4', 'SUMMARY:Next week', `DUE;VALUE=DATE:${later}`, 'END:VTODO',
        'END:VCALENDAR'].join('\r\n'));
    }
    if (u.pathname === '/not-a-cal') return res.end('<html>hello</html>');
    res.statusCode = 404; res.end();
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  fakeBase = `http://127.0.0.1:${fake.address().port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finite-today-'));
  app = createApp({ dataDir, now: () => new Date(clock), openSignup: true, allowPrivateFetch: true, weatherBase: fakeBase, geoBase: fakeBase, log: () => {} });
  server = http.createServer((q, r) => app.handle(q, r));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const h = { 'x-finite': '1', ...headers };
    if (cookie) h.cookie = cookie;
    if (body !== undefined) { h['content-type'] = 'application/json'; body = JSON.stringify(body); }
    const res = await fetch(base + p, { method, headers: h, body });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { call, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), put: (p, b) => call('PUT', p, b) };
}
const me = client();

test('Today card: place, weather, sunset, calendar link, Shortcut push; ideas follow it', async () => {
  assert.equal((await me.post('/api/signup', { username: 'tess', password: 'long enough pass', displayName: 'Tess', tz })).status, 200);
  let t = (await me.get('/api/today')).body;
  assert.equal(t.setUp, false);

  const places = (await me.get('/api/today/places?q=brooklyn')).body.places;
  assert.equal(places[0].name, 'Brooklyn');
  assert.equal((await me.put('/api/today/settings', { place: places[0], unit: 'f' })).status, 200);

  const hr = (h) => Date.parse(`2026-12-15T${String(h).padStart(2, '0')}:00:00Z`) / 1000;
  forecast = {
    current: { temperature_2m: 38, weather_code: 1 }, daily: { temperature_2m_max: [41], temperature_2m_min: [29] },
    hourly: { time: [hr(19), hr(20), hr(21)], weather_code: [1, 1, 1], precipitation_probability: [0, 0, 0] },
  };
  t = (await me.get('/api/today')).body;
  assert.equal(t.place, 'Brooklyn');
  assert.equal(t.weather.temp, 38); assert.equal(t.weather.unit, 'F');
  assert.ok(t.sun.sunset > clock, 'sunset is later today');
  assert.ok(t.ctx.sunset, 'clear and within 3 hours: a sunset idea');
  let ins = (await me.get('/api/instead')).body;
  assert.equal(ins.ideas[0].id, 'sunset');
  await me.get('/api/today');
  assert.equal(forecasts, 1, 'weather is cached, not fetched on every open');

  // A calendar link: validated, stored, never echoed back.
  assert.equal((await me.put('/api/today/settings', { calendarLink: `${fakeBase}/not-a-cal` })).status, 400);
  const ok = await me.put('/api/today/settings', { calendarLink: `${fakeBase}/cal.ics` });
  assert.equal(ok.status, 200); assert.equal(ok.body.eventsToday, 4);
  const st = (await me.get('/api/today/settings')).body;
  assert.equal(st.calendarLink, '127.0.0.1'); assert.equal(JSON.stringify(st).includes('cal.ics'), false);
  t = (await me.get('/api/today')).body;
  assert.deepEqual(t.events.map((e) => e.title), ['Mum’s birthday', 'Book club', 'Dentist, Dr. Lee'], 'what’s still ahead or going on now (standup is over)');
  assert.equal(t.ctx.freeEvening, true, 'nothing after 5 PM');

  // The Shortcut, with a share key (no cookie).
  const key = (await me.post('/api/share-token', { name: 'Calendar shortcut' })).body;
  const push = await fetch(key.todayEndpoint, { method: 'POST', headers: { authorization: `Bearer ${key.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ events: '2:30 PM Call with Sam\n6:00 PM Dinner', reminders: 'Buy milk' }) });
  assert.equal(push.status, 200);
  t = (await me.get('/api/today')).body;
  assert.ok(t.events.some((e) => e.title === 'Call with Sam'));
  assert.deepEqual(t.reminders, ['Buy milk']);
  assert.equal(t.ctx.freeEvening, false, 'dinner at 6 fills the evening');
  assert.equal(t.ctx.nextEvent.title, 'Call with Sam', 'within 45 minutes');
  ins = (await me.get('/api/instead')).body;
  assert.ok(ins.ideas.every((i) => i.minutes > 0 && i.minutes <= 10), 'short ideas before the call');
  assert.match(ins.note.text, /Call with Sam/);

  // Rain on the way: indoor ideas.
  clock += 3600_000; // after the call; new hour, new weather fetch
  forecast.hourly = { time: [hr(20), hr(21), hr(22)], weather_code: [3, 63, 63], precipitation_probability: [40, 90, 90] };
  t = (await me.get('/api/today')).body;
  // The forecast is cached for 30 minutes; an hour later it's fetched again.
  assert.equal(forecasts, 2);
  assert.ok(t.weather.rainAt);
  ins = (await me.get('/api/instead')).body;
  assert.ok(ins.ideas.every((i) => i.where !== 'out'));

  // Pushed items are for today only.
  clock += 24 * 3600_000;
  t = (await me.get('/api/today')).body;
  assert.equal(t.reminders.length, 0);
  assert.equal(t.events.some((e) => e.title === 'Call with Sam'), false);
});

test('links: your apps and sites on the card, never endless feeds; Join and Map from the calendar', async () => {
  const bad = await me.put('/api/today/links', { items: [{ label: 'IG', url: 'https://www.instagram.com/' }] });
  assert.equal(bad.status, 400); assert.match(bad.body.error, /endless feeds/);
  assert.equal((await me.put('/api/today/links', { items: [{ label: 'x', url: 'javascript:alert(1)' }] })).status, 400);
  assert.equal((await me.put('/api/today/links', { items: Array.from({ length: 9 }, () => ({ url: 'https://example.com' })) })).status, 400);
  const ok = await me.put('/api/today/links', { items: [{ label: 'Guitar', url: 'justinguitar.com' }, { label: 'Album', url: 'spotify:album:4LH4d3cOWNNsVw41Gqt2kv' }, { url: 'https://libbyapp.com/' }] });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.links.map((l) => l.url), ['https://justinguitar.com/', 'spotify:album:4LH4d3cOWNNsVw41Gqt2kv', 'https://libbyapp.com/']);
  assert.equal(ok.body.links[2].label, 'libbyapp.com', 'a missing name becomes the site');
  const t = (await me.get('/api/today')).body;
  assert.equal(t.links.length, 3);
  assert.match(t.weatherUrl, /^https:\/\/duckduckgo\.com\/\?q=weather/);
  assert.equal(t.calendarUrl, null, 'yesterday’s Shortcut list has expired and the link host is unknown');
  await me.post('/api/today/push', { events: '7:00 PM Dinner' });
  assert.equal((await me.get('/api/today')).body.calendarUrl, 'calshow:', 'sent by the iPhone Shortcut today → open the Calendar app');
  assert.equal(T.calendarHome('https://calendar.google.com/calendar/ical/x/basic.ics', false), 'https://calendar.google.com/calendar/r/day');
  const cat = (await me.get('/api/today/settings')).body.catalog;
  assert.ok(cat.flatMap((g) => g.apps).length >= 60, 'a catalog of apps to add');
  for (const a of cat.flatMap((g) => g.apps)) assert.equal(T.checkLink(a.url), a.url, `${a.name} passes the link check as-is`);
});

test('your apps: ideas open the app you use, events map in your maps app', async () => {
  const roles = (await me.get('/api/apps')).body.roles;
  assert.ok(roles.find((r) => r.id === 'music').apps.some((a) => a.id === 'spotify'));
  assert.equal((await me.put('/api/apps', { role: 'music', app: 'libby' })).status, 400, 'Libby isn’t a music app');
  assert.equal((await me.put('/api/apps', { role: 'nope', app: 'spotify' })).status, 400);
  assert.equal((await me.put('/api/apps', { role: 'maps', app: 'apple-maps' })).status, 200);
  assert.deepEqual((await me.put('/api/apps', { role: 'music', app: 'spotify' })).body.chosen, { maps: 'apple-maps', music: 'spotify' });
  assert.equal((await me.get('/api/instead')).body.appsChosen, true);

  assert.deepEqual(Apps.ideaLink('album', { music: 'spotify' }), { label: 'Open Spotify', url: 'https://open.spotify.com/' });
  assert.equal(Apps.ideaLink('bake', { recipes: 'nyt-cooking' }).url, 'https://cooking.nytimes.com/search?q=easy%20bake');
  assert.equal(Apps.ideaLink('museum', { maps: 'apple-maps' }).url, 'https://maps.apple.com/?q=museum%20near%20me');
  assert.match(Apps.ideaLink('park', {}).url, /^https:\/\/www\.google\.com\/maps\/search/, 'nearby works before you choose');
  assert.equal(Apps.ideaLink('chapter', {}), null, 'no book app chosen: no link');
  assert.equal(Apps.ideaLink('chapter', { books: 'apple-books' }, { apple: false }), null, 'Apple-only links stay off other phones');
  assert.equal(Apps.ideaLink('walk-block', { music: 'spotify' }), null, 'the walk is without your phone');
  for (const i of I.IDEAS) Apps.ideaLink(i.id, Object.fromEntries(Apps.ROLES.map((r) => [r.id, Apps.forRole(r.id)[0]?.id])));

  // Pushed events from automation apps (ISO times, places) get Map links in your maps app.
  const r = await me.post('/api/today/push', { events: [{ title: 'Climbing', start: new Date(clock + 3 * 3600_000).toISOString(), location: 'Brooklyn Boulders' }], reminders: ['Return library book'] });
  assert.equal(r.status, 200);
  const t = (await me.get('/api/today')).body;
  const ev = t.events.find((e) => e.title === 'Climbing');
  assert.ok(ev && !ev.allDay);
  assert.equal(ev.mapUrl, 'https://maps.apple.com/?q=Brooklyn%20Boulders');
  assert.ok(t.reminders.includes('Return library book'));
  await me.put('/api/apps', { role: 'maps', app: null });

  // Easy linking: one-tap setups, and ideas that offer apps when none is chosen.
  const apps = (await me.get('/api/apps')).body;
  assert.deepEqual(apps.presets.map((p) => p.id), ['google', 'popular'], 'iPhone setup only on Apple devices');
  const pre = await me.post('/api/apps/preset', { preset: 'popular' });
  assert.equal(pre.body.chosen.books, 'libby'); assert.equal(pre.body.chosen.calm, 'headspace');
  assert.equal((await me.post('/api/apps/preset', { preset: 'nope' })).status, 400);
  for (const r of Apps.ROLES) await me.put('/api/apps', { role: r.id, app: null });
  for (let shuffle = 0; shuffle <= 3; shuffle++) {
    for (const i of (await me.get(`/api/instead?shuffle=${shuffle}`)).body.ideas) {
      if (Apps.ideaRole(i.id)) { assert.ok(i.pick && i.pick.apps.length >= 2, `${i.id} offers apps`); assert.equal(i.link, null); }
      else assert.equal(i.pick, null);
    }
  }
  assert.ok(Apps.quickLinks({ apple: false }).every((a) => !Apps.APP[a.id].apple && !a.id.startsWith('apple')));
});

test('up to three calendars, and to-dos due today become reminders', async () => {
  const two = await me.put('/api/today/settings', { calendarLink: `${fakeBase}/todo.ics` });
  assert.equal(two.status, 200); assert.equal(two.body.todosToday, 2);
  assert.equal((await me.put('/api/today/settings', { calendarLink: `${fakeBase}/todo.ics` })).status, 400, 'no duplicates');
  const st = (await me.get('/api/today/settings')).body;
  assert.equal(st.calendars.length, 2);
  const t = (await me.get('/api/today')).body;
  assert.ok(t.reminders.includes('Pay rent') && t.reminders.includes('Call the vet'));
  assert.ok(!t.reminders.includes('Done already') && !t.reminders.includes('Next week'));
  await me.put('/api/today/settings', { removeCalendar: st.calendars[1].id });
  assert.equal((await me.get('/api/today/settings')).body.calendars.length, 1);
});

test('calendar events carry Join and Map links', () => {
  const ev = T.parseICS(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:z', 'SUMMARY:1:1', 'DTSTART:20261215T200000Z', 'DTEND:20261215T203000Z',
    'LOCATION:Café Grumpy\\, 193 Meserole Ave', 'DESCRIPTION:Join Zoom: https://us02web.zoom.us/j/123?pwd=abc. See you!', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:y', 'SUMMARY:Feed', 'DTSTART:20261215T210000Z', 'URL:https://www.instagram.com/live/x', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
  const [a, b] = T.eventsOn(ev, '2026-12-15', tz);
  assert.equal(a.joinUrl, 'https://us02web.zoom.us/j/123?pwd=abc');
  assert.match(a.mapUrl, /query=Caf%C3%A9%20Grumpy%2C%20193%20Meserole%20Ave$/);
  assert.equal(b.joinUrl, undefined);
});
