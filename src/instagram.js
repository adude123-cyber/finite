// Follow public Instagram accounts from Finite, without linking your own Instagram.
//
// Uses Meta's Business Discovery API through ONE Instagram professional account that belongs to
// whoever runs this Finite (FINITE_IG_TOKEN + FINITE_IG_USER_ID). People using Finite never log in to
// Instagram. Limits, stated in the app too: only public Creator and Business accounts can be found,
// only by exact username, and photos only (videos and Reels are skipped).

const USERNAME = /^[a-z0-9._]{1,30}$/;
const FIELDS = 'username,name,biography,profile_picture_url,media.limit(12){id,caption,media_type,media_url,permalink,timestamp,children{media_type,media_url}}';
const IMAGE_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;
export const SYNC_EVERY_MS = 30 * 60_000;

export function normalizeUsername(raw) {
  const u = String(raw ?? '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').split(/[/?#]/)[0].toLowerCase();
  return USERNAME.test(u) ? u : null;
}

export class IgError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * @param {object} o
 * @param {import('node:sqlite').DatabaseSync} o.db
 * @param {{ token?: string, userId?: string, graph?: string }} o.config
 * @param {() => number} o.ms   clock
 */
export function createInstagram({ db, config = {}, ms = Date.now, fetchImpl = fetch }) {
  const enabled = !!(config.token && config.userId);
  const graph = (config.graph || 'https://graph.facebook.com/v23.0').replace(/\/$/, '');
  const q = (sql) => db.prepare(sql);

  /** Fetch one account and its recent photos from Business Discovery, and store them. */
  async function refresh(username) {
    if (!enabled) throw new IgError(503, 'Instagram search isn’t set up on this Finite yet.');
    const url = `${graph}/${encodeURIComponent(config.userId)}?fields=${encodeURIComponent(`business_discovery.username(${username}){${FIELDS}}`)}&access_token=${encodeURIComponent(config.token)}`;
    let res, body;
    try {
      res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
      body = await res.json();
    } catch {
      throw new IgError(502, 'Couldn’t reach Instagram. Try again in a bit.');
    }
    const bd = body?.business_discovery;
    if (!res.ok || !bd) {
      const msg = String(body?.error?.message || '');
      // Meta answers "Invalid user id" / code 110 for accounts that are personal, private or don't exist.
      if (body?.error?.code === 110 || /cannot be found|invalid user id|not.*business/i.test(msg)) {
        throw new IgError(404, `@${username} isn’t a public Creator or Business account on Instagram, so Finite can’t show it. If they’re a friend, ask them to join Finite.`);
      }
      if (body?.error?.code === 4 || body?.error?.code === 17 || res.status === 429) throw new IgError(429, 'Instagram is rate limiting this Finite. Try again later.');
      throw new IgError(502, 'Instagram didn’t answer properly. Try again later.');
    }
    const t = ms();
    q(`INSERT INTO ig_accounts (username, ig_id, name, bio, picture_url, fetched_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(username) DO UPDATE SET ig_id = excluded.ig_id, name = excluded.name, bio = excluded.bio, picture_url = excluded.picture_url, fetched_at = excluded.fetched_at`)
      .run(username, String(bd.id ?? ''), String(bd.name ?? '').slice(0, 100), String(bd.biography ?? '').slice(0, 300), bd.profile_picture_url ?? null, t);
    const put = q(`INSERT INTO ig_media (id, username, caption, photos, permalink, posted_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET caption = excluded.caption, photos = excluded.photos, fetched_at = excluded.fetched_at`);
    for (const m of bd.media?.data ?? []) {
      const photos = m.media_type === 'CAROUSEL_ALBUM'
        ? (m.children?.data ?? []).filter((c) => c.media_type === 'IMAGE' && c.media_url).map((c) => c.media_url)
        : m.media_type === 'IMAGE' && m.media_url ? [m.media_url] : [];
      if (!photos.length) continue; // videos and Reels: Finite is photos only
      const posted = Date.parse(m.timestamp);
      if (!Number.isFinite(posted)) continue;
      put.run(String(m.id), username, String(m.caption ?? '').slice(0, 2200), JSON.stringify(photos.slice(0, 10)), m.permalink ?? null, posted, t);
    }
    return account(username);
  }

  function account(username) {
    const a = q('SELECT * FROM ig_accounts WHERE username = ?').get(username);
    return a ? { username: a.username, name: a.name || a.username, bio: a.bio, picture: a.picture_url ? `/igimg/a/${a.username}` : null } : null;
  }

  /** Look someone up: cached for 30 minutes so a search doesn't hammer Instagram. */
  async function lookup(username) {
    const a = q('SELECT fetched_at FROM ig_accounts WHERE username = ?').get(username);
    if (a && ms() - a.fetched_at < SYNC_EVERY_MS) return account(username);
    return refresh(username);
  }

  function recent(username, limit = 9) {
    return q('SELECT * FROM ig_media WHERE username = ? ORDER BY posted_at DESC LIMIT ?').all(username, limit).map(mediaDTO);
  }

  function mediaDTO(m) {
    const photos = JSON.parse(m.photos);
    return { id: m.id, username: m.username, caption: m.caption, permalink: m.permalink, date: m.posted_at,
      photos: photos.map((_, i) => ({ url: `/igimg/m/${encodeURIComponent(m.id)}/${i}`, alt: '' })) };
  }

  /** Keep every followed account fresh. Runs every 30 minutes from server.js. */
  async function syncAll() {
    if (!enabled) return { synced: 0 };
    const due = q('SELECT DISTINCT f.username FROM ig_follows f LEFT JOIN ig_accounts a ON a.username = f.username WHERE a.fetched_at IS NULL OR a.fetched_at < ?').all(ms() - SYNC_EVERY_MS + 60_000);
    let n = 0;
    for (const { username } of due) {
      try { await refresh(username); n++; } catch (e) { if (e.status === 429) break; }
    }
    // Forget what nobody follows any more.
    db.exec(`DELETE FROM ig_media WHERE username NOT IN (SELECT username FROM ig_follows);
             DELETE FROM ig_accounts WHERE username NOT IN (SELECT username FROM ig_follows) AND fetched_at < ${ms() - 7 * 86400_000}`);
    return { synced: n };
  }

  /** The upstream image URL for a proxied picture, or null. Only Instagram's own image hosts. */
  function imageSource(kind, a, b) {
    let src = null;
    if (kind === 'a') src = q('SELECT picture_url FROM ig_accounts WHERE username = ?').get(a)?.picture_url;
    if (kind === 'm') { const m = q('SELECT photos FROM ig_media WHERE id = ?').get(a); src = m ? JSON.parse(m.photos)[Number(b)] : null; }
    if (!src) return null;
    try { const u = new URL(src); if (config.allowAnyImageHost) return u.href; // tests only
      return u.protocol === 'https:' && IMAGE_HOSTS.test(u.hostname) ? u.href : null; } catch { return null; }
  }

  return { enabled, lookup, refresh, account, recent, mediaDTO, syncAll, imageSource };
}
