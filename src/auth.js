import crypto from 'node:crypto';

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw.normalize('NFKC'), salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(pw, stored) {
  const [kind, salt, key] = String(stored).split('$');
  if (kind !== 'scrypt') return false;
  const got = crypto.scryptSync(pw.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, SCRYPT);
  const want = Buffer.from(key, 'base64');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** Human-friendly code without look-alike characters. */
export function code(len = 6) {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export function recoveryCode() {
  return [code(4), code(4), code(4), code(4)].join('-');
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Fixed-window in-memory rate limiter. */
export class RateLimiter {
  constructor() { this.hits = new Map(); }
  allow(key, max, windowMs, now = Date.now()) {
    const e = this.hits.get(key);
    if (!e || now - e.start > windowMs) { this.hits.set(key, { start: now, n: 1 }); return true; }
    e.n += 1;
    if (this.hits.size > 50_000) this.hits.clear();
    return e.n <= max;
  }
}
