// The Today card: weather, sun, your calendar, a few headlines. Small, fixed, and then it ends.
// Pure functions here; fetching and storage live in api.js.
import * as R from './rules.js';
import * as A from './apps.js';

// ---------- weather (Open-Meteo, WMO weather codes) ----------

export const WMO = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm',
};
/** Drizzle, rain, snow or storms (not fog). */
export const isWet = (code) => Number(code) >= 51;

export function forecastURL(base, lat, lon, unit) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(3), longitude: lon.toFixed(3),
    current: 'temperature_2m,weather_code',
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min',
    timezone: 'auto', timeformat: 'unixtime', forecast_days: '2',
    temperature_unit: unit === 'f' ? 'fahrenheit' : 'celsius',
  });
  return `${base}/v1/forecast?${p}`;
}

export function geocodeURL(base, name) {
  return `${base}/v1/search?${new URLSearchParams({ name, count: '6', language: 'en', format: 'json' })}`;
}

export function places(json) {
  return (json?.results || []).slice(0, 6).map((r) => ({
    name: String(r.name || '').slice(0, 60),
    region: [r.admin1, r.country].filter(Boolean).join(', ').slice(0, 80),
    lat: Number(r.latitude), lon: Number(r.longitude),
  })).filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

/** Boil a forecast down to what the card shows and what the ideas need. */
export function summarizeWeather(json, nowMs, unit) {
  const cur = json?.current || {};
  const hourly = json?.hourly || {};
  const times = (hourly.time || []).map((t) => t * 1000);
  const code = Number(cur.weather_code);
  const temp = Math.round(Number(cur.temperature_2m));
  let rainAt = null;
  for (let i = 0; i < times.length; i++) {
    if (times[i] + 3600_000 <= nowMs || times[i] > nowMs + 6 * 3600_000) continue;
    if (isWet(hourly.weather_code?.[i]) || Number(hourly.precipitation_probability?.[i]) >= 60) { rainAt = Math.max(times[i], nowMs); break; }
  }
  const tempC = unit === 'f' ? (temp - 32) * 5 / 9 : temp;
  return {
    temp: Number.isFinite(temp) ? temp : null,
    unit: unit === 'f' ? 'F' : 'C',
    text: WMO[code] || null,
    code: Number.isFinite(code) ? code : null,
    high: json?.daily?.temperature_2m_max?.[0] != null ? Math.round(json.daily.temperature_2m_max[0]) : null,
    low: json?.daily?.temperature_2m_min?.[0] != null ? Math.round(json.daily.temperature_2m_min[0]) : null,
    wetNow: isWet(code),
    rainAt: isWet(code) ? null : rainAt,
    tooCold: Number.isFinite(tempC) && tempC < -10,
    tooHot: Number.isFinite(tempC) && tempC > 34,
  };
}

// ---------- sunrise & sunset (the sunrise equation; within a couple of minutes) ----------

const rad = Math.PI / 180;

/** Sunrise and sunset (ms) for a calendar day at a place. Null when the sun doesn't rise or set. */
export function sunTimes(day, lat, lon) {
  const [y, m, d] = day.split('-').map(Number);
  const jd = Date.UTC(y, m - 1, d, 12) / 86400_000 + 2440587.5;
  const n = Math.round(jd - 2451545.0 + 0.0008); // jd is at 12:00 UTC, so this is the day itself
  const jStar = n - lon / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const L = (M + C + 180 + 102.9372) % 360;
  const transit = 2451545.0 + jStar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
  const sinDec = Math.sin(L * rad) * Math.sin(23.4397 * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosW = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * sinDec) / (Math.cos(lat * rad) * cosDec);
  if (cosW > 1 || cosW < -1) return { sunrise: null, sunset: null, polar: cosW > 1 ? 'night' : 'day' };
  const w = Math.acos(cosW) / rad;
  const toMs = (j) => Math.round((j - 2440587.5) * 86400_000);
  return { sunrise: toMs(transit - w / 360), sunset: toMs(transit + w / 360) };
}

// ---------- calendar: iCalendar (.ics) ----------

const WIN_TZ = {
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver', 'US Mountain Standard Time': 'America/Phoenix',
  'Pacific Standard Time': 'America/Los_Angeles', 'Alaskan Standard Time': 'America/Anchorage',
  'Hawaiian Standard Time': 'Pacific/Honolulu', 'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw',
  'E. Europe Standard Time': 'Europe/Bucharest', 'FLE Standard Time': 'Europe/Helsinki',
  'India Standard Time': 'Asia/Kolkata', 'China Standard Time': 'Asia/Shanghai', 'Tokyo Standard Time': 'Asia/Tokyo',
  'AUS Eastern Standard Time': 'Australia/Sydney', 'New Zealand Standard Time': 'Pacific/Auckland',
  'E. South America Standard Time': 'America/Sao_Paulo', 'Canada Central Standard Time': 'America/Regina',
};

/** "20251210", "20251210T090000", "20251210T090000Z" → { date, minutes (null = all day), tz (null = floating) }. */
function icsTime(value, params) {
  const m = String(value).trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return { date, minutes: null, tz: null };
  let tz = m[7] ? 'UTC' : (params.TZID ? (WIN_TZ[params.TZID] || params.TZID) : null);
  if (tz && tz !== 'UTC' && !R.validTz(tz)) tz = null;
  return { date, minutes: +m[4] * 60 + +m[5], tz };
}

function icsText(v) {
  return v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').replace(/\s+/g, ' ').trim();
}

function duration(v) {
  const m = String(v).match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const ms = ((+m[2] || 0) * 7 * 86400 + (+m[3] || 0) * 86400 + (+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) * 1000;
  return m[1] === '-' ? -ms : ms;
}

export function parseICS(text) {
  const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events = [];
  let cur = null, nested = 0;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; nested = 0; continue; }
    if (line === 'END:VEVENT') { if (cur?.start) events.push(cur); cur = null; continue; }
    if (line === 'BEGIN:VTODO') { cur = { todo: true, exdates: [] }; nested = 0; continue; } // to-dos (TickTick, Nextcloud…)
    if (line === 'END:VTODO') { if (cur?.due && cur.title) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    if (line.startsWith('BEGIN:')) { nested++; continue; } // e.g. VALARM
    if (line.startsWith('END:')) { nested--; continue; }
    if (nested > 0) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const [rawName, ...ps] = line.slice(0, i).split(';');
    const value = line.slice(i + 1);
    const params = Object.fromEntries(ps.map((p) => { const j = p.indexOf('='); return [p.slice(0, j).toUpperCase(), p.slice(j + 1).replace(/^"|"$/g, '')]; }));
    switch (rawName.toUpperCase()) {
      case 'SUMMARY': cur.title = icsText(value).slice(0, 120); break;
      case 'LOCATION': cur.location = icsText(value).slice(0, 200); break;
      case 'URL': cur.url = value.trim().slice(0, 500); break;
      case 'DESCRIPTION': cur.description = icsText(value).slice(0, 2000); break;
      case 'DTSTART': cur.start = icsTime(value, params); break;
      case 'DTEND': cur.end = icsTime(value, params); break;
      case 'DURATION': cur.duration = duration(value); break;
      case 'RRULE': cur.rrule = Object.fromEntries(value.split(';').map((kv) => kv.split('=')).map(([k, v]) => [k.toUpperCase(), v])); break;
      case 'EXDATE': for (const v of value.split(',')) { const t = icsTime(v, params); if (t) cur.exdates.push(t.date); } break;
      case 'RECURRENCE-ID': cur.recurrenceId = icsTime(value, params); break;
      case 'UID': cur.uid = value; break;
      case 'STATUS': cur.status = value.trim().toUpperCase(); break;
      case 'DUE': cur.due = icsTime(value, params); break;
      case 'COMPLETED': cur.completed = true; break;
      case 'PERCENT-COMPLETE': if (+value >= 100) cur.completed = true; break;
      default: break;
    }
  }
  return events;
}

const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (a, b) => Math.round((dayMs(b) - dayMs(a)) / 86400_000);
const weekday = (d) => new Date(dayMs(d)).getUTCDay();
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function nthMatch(spec, d) {
  const m = spec.match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/);
  if (!m || WD[weekday(d)] !== m[2]) return false;
  if (!m[1]) return true;
  const n = parseInt(m[1], 10), dom = +d.slice(8, 10);
  if (n > 0) return Math.ceil(dom / 7) === n;
  const [y, mo] = d.split('-').map(Number);
  return Math.floor((daysInMonth(y, mo) - dom) / 7) === -n - 1;
}

/** Does a recurring rule, starting on `start`, have an occurrence on day `d`? (Common RRULEs; not BYSETPOS.) */
export function occurs(start, rule, d, checkCount = true) {
  const n = daysBetween(start, d);
  if (n < 0) return false;
  if (rule.UNTIL) {
    const u = rule.UNTIL.slice(0, 8);
    if (d > `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`) return false;
  }
  const interval = Math.max(1, parseInt(rule.INTERVAL, 10) || 1);
  const byday = rule.BYDAY ? rule.BYDAY.split(',') : null;
  const [sy, sm, sd] = start.split('-').map(Number);
  const [y, m, dd] = d.split('-').map(Number);
  let ok = false;
  switch (rule.FREQ) {
    case 'DAILY':
      ok = n % interval === 0 && (!byday || byday.some((b) => b.slice(-2) === WD[weekday(d)]));
      break;
    case 'WEEKLY': {
      const days = byday ? byday.map((b) => b.slice(-2)) : [WD[weekday(start)]];
      const wkst = Math.max(0, WD.indexOf(rule.WKST || 'MO'));
      const weekStart = R.addDays(start, -((weekday(start) - wkst + 7) % 7));
      ok = days.includes(WD[weekday(d)]) && Math.floor(daysBetween(weekStart, d) / 7) % interval === 0;
      break;
    }
    case 'MONTHLY': {
      const months = (y - sy) * 12 + (m - sm);
      if (months % interval !== 0) break;
      if (byday) ok = byday.some((b) => nthMatch(b, d));
      else if (rule.BYMONTHDAY) ok = rule.BYMONTHDAY.split(',').map(Number).some((x) => x === dd || (x < 0 && dd === daysInMonth(y, m) + x + 1));
      else ok = dd === sd;
      break;
    }
    case 'YEARLY':
      ok = (y - sy) % interval === 0 && m === sm && dd === sd;
      break;
    default: ok = false;
  }
  if (!ok) return false;
  if (rule.COUNT && checkCount) {
    if (n > 3700) return false;
    let seen = 0;
    for (let i = 0; i <= n; i++) {
      const x = R.addDays(start, i);
      if (occurs(start, rule, x, false)) seen++;
      if (seen > Number(rule.COUNT)) return false;
    }
  }
  return true;
}

function instant(t, userTz) {
  if (t.tz === 'UTC') {
    const [y, m, d] = t.date.split('-').map(Number);
    return Date.UTC(y, m - 1, d) + t.minutes * 60_000;
  }
  return R.zoned(t.date, t.minutes, t.tz || userTz).getTime();
}

/** Events on the user's local `day`, sorted: all-day first, then by start. */
export function eventsOn(events, day, userTz, mapsApp) {
  const dayStart = R.zoned(day, 0, userTz).getTime();
  const dayEnd = R.zoned(R.addDays(day, 1), 0, userTz).getTime();
  const moved = new Set(events.filter((e) => e.recurrenceId && e.uid).map((e) => `${e.uid}|${e.recurrenceId.date}`));
  const out = [];
  const seen = new Set();
  for (const e of events) {
    if (e.todo || e.status === 'CANCELLED' || !e.start) continue;
    const allDay = e.start.minutes == null;
    const recurring = e.rrule && !e.recurrenceId;
    const candidates = recurring
      ? [R.addDays(day, -1), day, R.addDays(day, 1)].filter((d) => occurs(e.start.date, e.rrule, d) && !e.exdates.includes(d) && !moved.has(`${e.uid}|${d}`))
      : [e.start.date];
    for (const d of candidates) {
      const title = e.title || 'Busy';
      if (allDay) {
        const span = Math.max(1, e.end?.minutes === null && e.end?.date ? daysBetween(e.start.date, e.end.date) : 1);
        if (day >= d && daysBetween(d, day) < span) {
          const k = `${title}|all`;
          if (!seen.has(k)) { seen.add(k); out.push({ title, allDay: true, start: null, end: null, ...eventLinks(e, mapsApp) }); }
        }
        continue;
      }
      const start = instant({ ...e.start, date: d }, userTz);
      let end;
      if (e.end && e.end.minutes != null) end = start + (instant(e.end, userTz) - instant(e.start, userTz));
      else if (e.duration != null) end = start + e.duration;
      else end = start;
      if (start < dayEnd && (end > dayStart || start >= dayStart)) {
        const k = `${title}|${start}`;
        if (!seen.has(k)) { seen.add(k); out.push({ title, allDay: false, start, end: Math.max(end, start), ...eventLinks(e, mapsApp) }); }
      }
    }
  }
  return out.sort((a, b) => (a.allDay === b.allDay ? (a.start ?? 0) - (b.start ?? 0) : a.allDay ? -1 : 1));
}

// ---------- calendar & reminders pushed by an iPhone Shortcut ----------


/** Open to-dos from a calendar feed that are due today or overdue by up to a week, soonest first. Titles only. */
export function todosOn(events, day, userTz, max = 5) {
  const due = [];
  for (const e of events) {
    if (!e.todo || e.completed || e.status === 'COMPLETED' || e.status === 'CANCELLED') continue;
    const d = e.due.minutes == null ? e.due.date : R.local(new Date(instant(e.due, userTz)), userTz).day;
    if (d <= day && daysBetween(d, day) <= 7) due.push({ title: e.title, d });
  }
  return due.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).slice(0, max).map((x) => x.title);
}

/**
 * Lines like "9:00 AM Standup", "14:30 – Dentist", "All Day Mum's birthday" or just "Gym".
 * Lines without a time are all-day. Returns minutes after local midnight.
 */
export function parseLines(input, max = 30, tz = 'UTC') {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(/\r?\n/);
  const out = [];
  for (let line of raw) {
    if (out.length >= max) break;
    if (line && typeof line === 'object') {
      // From automation apps: { title, time: "9:30" | start: "2026-12-17T09:30:00-05:00", location, allDay }
      const title = String(line.title ?? line.summary ?? '').trim().slice(0, 120);
      if (!title) continue;
      let mins = null;
      if (line.time != null) mins = parseLines([`${line.time} ${title}`])[0]?.minutes ?? null;
      else if (typeof line.start === 'string' && /T\d{2}:\d{2}/.test(line.start) && !Number.isNaN(Date.parse(line.start))) {
        mins = R.local(new Date(line.start), tz).minutes;
      }
      const location = line.location ? String(line.location).trim().slice(0, 200) : undefined;
      out.push({ title, minutes: line.allDay ? null : mins, ...(location ? { location } : {}) });
      continue;
    }
    line = String(line).trim();
    if (!line) continue;
    const m = line.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*[-–—|·:]?\s+(.+)$/i);
    if (m && (m[2] || m[3])) {
      let hh = +m[1];
      const mm = +(m[2] || 0);
      const ap = (m[3] || '').toLowerCase().replace(/\./g, '');
      if (ap === 'pm' && hh < 12) hh += 12;
      if (ap === 'am' && hh === 12) hh = 0;
      if (hh < 24 && mm < 60) { out.push({ title: m[4].trim().slice(0, 120), minutes: hh * 60 + mm }); continue; }
    }
    out.push({ title: line.replace(/^all[- ]day\s*[-–—|·:]?\s*/i, '').slice(0, 120), minutes: null });
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

// ---------- links out: your apps and sites, and links inside the card ----------

/** Feeds Finite is the alternative to. It won't link to them (web or app). */
const FEED_HOSTS = ['instagram.com', 'tiktok.com', 'facebook.com', 'fb.com', 'fb.watch', 'm.me', 'x.com', 'twitter.com',
  'reddit.com', 'redd.it', 'threads.net', 'threads.com', 'snapchat.com'];
const FEED_SCHEMES = ['instagram', 'fb', 'fb-messenger', 'twitter', 'x', 'tiktok', 'snssdk1233', 'snssdk1128', 'reddit', 'snapchat', 'barcelona'];
const BAD_SCHEMES = ['javascript', 'data', 'vbscript', 'file', 'blob', 'about', 'chrome', 'view-source'];

export class LinkError extends Error {}

/** A link someone can tap: https/http sites or app links (spotify:, music://…). Returns the cleaned URL or throws. */
export function checkLink(raw) {
  let v = String(raw ?? '').trim();
  if (!v) throw new LinkError('Add a link.');
  if (v.length > 500) throw new LinkError('That link is too long.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`; // "spotify.com" → https://spotify.com
  const scheme = v.slice(0, v.indexOf(':')).toLowerCase();
  if (BAD_SCHEMES.includes(scheme)) throw new LinkError('That kind of link isn’t allowed.');
  if (FEED_SCHEMES.includes(scheme)) throw new LinkError('Finite doesn’t link to endless feeds. That’s the point.');
  if (scheme === 'http' || scheme === 'https') {
    let u;
    try { u = new URL(v); } catch { throw new LinkError('That doesn’t look like a link.'); }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (FEED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) throw new LinkError('Finite doesn’t link to endless feeds. That’s the point.');
    return u.href;
  }
  if (/\s/.test(v)) throw new LinkError('That doesn’t look like a link.');
  return v;
}

/** Same check, but quietly drops links Finite shouldn't show (for links found inside calendars and feeds). */
export function safeLink(raw) {
  try { return checkLink(raw); } catch { return null; }
}

const MEETING = /https:\/\/[^\s<>"']*(zoom\.us\/(j|my|w)\/|meet\.google\.com\/|teams\.microsoft\.com\/l\/meetup-join|teams\.live\.com\/meet\/|webex\.com\/(meet|join)|whereby\.com\/|meet\.jit\.si\/|facetime\.apple\.com\/join)[^\s<>"')\]]*/i;

/** Join (video call) and Map (place) links for a calendar event. */
export function eventLinks(e, mapsApp) {
  const out = {};
  const hay = [e.url, e.location, e.description].filter(Boolean).join(' ');
  const join = hay.match(MEETING)?.[0];
  if (join) out.joinUrl = safeLink(join.replace(/[.,;]+$/, ''));
  const loc = e.location && !/^https?:\/\//i.test(e.location) && !MEETING.test(e.location) ? e.location : null;
  if (loc) out.mapUrl = A.mapsSearch(mapsApp, loc);
  if (!out.joinUrl) delete out.joinUrl;
  return out;
}

/** Where "open your calendar" should go: the calendar app you chose, else a guess from how it's connected. */
export function calendarHome(icsUrl, viaShortcut, chosen) {
  if (chosen && A.APP[chosen]?.roles.includes('calendar')) return A.APP[chosen].url;
  if (icsUrl) {
    const host = (() => { try { return new URL(icsUrl).hostname; } catch { return ''; } })();
    if (/google\.com$/.test(host)) return 'https://calendar.google.com/calendar/r/day';
    if (/outlook\.(live|office|office365)\.com$|office\.com$/.test(host)) return 'https://outlook.live.com/calendar/';
    if (/icloud\.com$/.test(host)) return viaShortcut ? 'calshow:' : 'https://www.icloud.com/calendar/';
    if (/proton\.me$/.test(host)) return 'https://calendar.proton.me/';
    if (/fastmail\.com$/.test(host)) return 'https://app.fastmail.com/calendar/';
    if (/yahoo\.com$/.test(host)) return 'https://calendar.yahoo.com/';
    if (/todoist\.com$/.test(host)) return 'https://app.todoist.com/';
    if (/ticktick\.com$/.test(host)) return 'https://ticktick.com/webapp';
  }
  return viaShortcut ? 'calshow:' : null; // calshow: opens the Calendar app on iPhone
}

export function weatherLink(place, lat, lon) {
  return `https://duckduckgo.com/?q=${encodeURIComponent(`weather ${place || `${lat.toFixed(2)},${lon.toFixed(2)}`}`)}&ia=weather`;
}
