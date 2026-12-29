// Pure time rules: deliveries, bedtime, the ratchet. Everything takes `now` explicitly.

const fmtCache = new Map();
function fmt(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
    }));
  }
  return fmtCache.get(tz);
}

export function validTz(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { fmt(tz); return true; } catch { return false; }
}

/** Local calendar parts of an instant in a time zone. */
export function local(now, tz) {
  const p = Object.fromEntries(fmt(tz).formatToParts(now).map((x) => [x.type, x.value]));
  const y = +p.year, m = +p.month, d = +p.day, hh = +p.hour, mm = +p.minute, ss = +p.second;
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { y, m, d, hh, mm, ss, weekday, minutes: hh * 60 + mm, day: `${p.year}-${p.month}-${p.day}`, md: `${p.month}-${p.day}` };
}

function offsetAt(instantMs, tz) {
  const l = local(new Date(instantMs), tz);
  return Date.UTC(l.y, l.m - 1, l.d, l.hh, l.mm, l.ss) - Math.floor(instantMs / 1000) * 1000;
}

/** The UTC instant for a local wall-clock time on a local day ("YYYY-MM-DD"). DST-safe. */
export function zoned(day, minutes, tz) {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  let t = guess - offsetAt(guess, tz);
  const t2 = guess - offsetAt(t, tz);
  if (t2 !== t) t = t2;
  return new Date(t);
}

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function today(now, tz) { return local(now, tz).day; }

/** Most recent delivery at or before now. */
export function lastDelivery(now, tz, deliveries) {
  const day = today(now, tz);
  let best = null;
  for (const off of [0, -1, -2]) {
    for (const min of deliveries) {
      const t = zoned(addDays(day, off), min, tz);
      if (t <= now && (!best || t > best)) best = t;
    }
  }
  return best ?? new Date(0);
}

export function nextDelivery(now, tz, deliveries) {
  const day = today(now, tz);
  let best = null;
  for (const off of [0, 1, 2]) {
    for (const min of deliveries) {
      const t = zoned(addDays(day, off), min, tz);
      if (t > now && (!best || t < best)) best = t;
    }
  }
  return best;
}

/** Bedtime window [start, end) in local minutes; wraps midnight when start > end. Null = off. */
export function isBedtime(now, tz, bedtime) {
  if (!bedtime) return false;
  const m = local(now, tz).minutes;
  const { start, end } = bedtime;
  if (start === end) return false;
  return start < end ? m >= start && m < end : m >= start || m < end;
}

export function bedtimeEnds(now, tz, bedtime) {
  const day = today(now, tz);
  const m = local(now, tz).minutes;
  const endDay = bedtime.start > bedtime.end && m >= bedtime.start ? addDays(day, 1) : day;
  return zoned(endDay, bedtime.end, tz);
}

function minuteSet(b) {
  const s = new Uint8Array(1440);
  if (!b || b.start === b.end) return s;
  for (let i = 0; i < 1440; i++) {
    s[i] = b.start < b.end ? (i >= b.start && i < b.end) : (i >= b.start || i < b.end);
  }
  return s;
}

/**
 * The ratchet: is `next` at least as strict as `current`? Stricter changes apply now;
 * looser ones apply tomorrow, so no setting can be loosened in the middle of an urge.
 */
export function isTighter(key, current, next) {
  switch (key) {
    case 'dailyLimit':
    case 'outsideMinutes':
      return next <= current;
    case 'deliveries':
      // Removing deliveries is stricter; adding one or moving one earlier is not.
      return next.every((n) => current.includes(n));
    case 'bedtime': {
      const a = minuteSet(current), b = minuteSet(next);
      for (let i = 0; i < 1440; i++) if (a[i] && !b[i]) return false;
      return true;
    }
    default:
      throw new Error(`unknown setting ${key}`);
  }
}

/** Friends' posts arrive every hour, on the hour. Not a setting any more. */
export const HOURLY = Object.freeze(Array.from({ length: 24 }, (_, i) => i * 60));

export const DEFAULTS = Object.freeze({
  dailyLimit: 40,
  deliveries: HOURLY,
  bedtime: { start: 23 * 60, end: 6 * 60 },
  outsideMinutes: 15,
});

export function validateSetting(key, v) {
  const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
  switch (key) {
    case 'dailyLimit': return int(v, 1, 200);
    case 'outsideMinutes': return int(v, 0, 120);
    case 'deliveries':
      return Array.isArray(v) && v.length >= 1 && v.length <= 3 && v.every((x) => int(x, 0, 1439)) && new Set(v).size === v.length;
    case 'bedtime':
      return v === null || (typeof v === 'object' && int(v.start, 0, 1439) && int(v.end, 0, 1439));
    default: return false;
  }
}

/** Apply any pending settings whose effective day has arrived. */
export function effectiveSettings(stored, pending, now, tz) {
  const day = today(now, tz);
  const out = { ...DEFAULTS, ...stored };
  const stillPending = {};
  for (const [k, p] of Object.entries(pending || {})) {
    if (p.from <= day) out[k] = p.value; else stillPending[k] = p;
  }
  out.deliveries = HOURLY; // older accounts stored 1–3 daily times; everyone is hourly now
  delete stillPending.deliveries;
  return { settings: out, pending: stillPending };
}

export const FEED_WINDOW_MS = 3 * 86400_000;
/** At most this many posts in one delivery: your circle first, then the newest from everyone else. */
export const DELIVERY_CAP = 30;
export const POSTS_PER_DAY = 5; // a few a day, still intentional
/** Following more never means more scrolling, but past this Finite asks you to unfollow someone first. */
export const FOLLOW_SOFT_CAP = 300;

export function fmtMinutes(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ---------- delivery sessions ----------
// Open Finite after a delivery and you can scroll as long as you like. Leave (hidden for more than
// the grace period, or "I'm done") and the delivery is spent until the next one. Circles stay open.
export const SESSION_GRACE_MS = 2 * 60_000;

/** 'new' (no session for this delivery yet), 'open', or 'ended'. `row` is a feed_sessions row. */
export function sessionState(row, nowMs) {
  if (!row) return 'new';
  if (row.ended_at != null) return 'ended';
  return nowMs - row.last_seen_at > SESSION_GRACE_MS ? 'ended' : 'open';
}
