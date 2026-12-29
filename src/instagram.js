// Follow public Instagram accounts from Finite, without linking your own Instagram.
//
// Two sources, nobody using Finite ever logs in to Instagram:
// - Default: Instagram's public profile embed (instagram.com/<user>/embed/), the page websites use to show a
//   profile. No developer app needed. It lists an account's most recent posts (about six). Unofficial to parse,
//   so it can change; Instagram may also refuse servers. Turn it off with FINITE_IG_EMBED=0.
// - If FINITE_IG_TOKEN + FINITE_IG_USER_ID are set: Meta's Business Discovery API through one Instagram
//   professional account owned by whoever runs this Finite (public Creator and Business accounts only).
// Both: exact username only, photos only (videos and Reels are skipped).

import { fetchAccount, platformOf, platformName, handleOf, PLATFORM_NAMES, PlatformError, guessKeys, searchBluesky } from './platforms.js';
import { safeFetch } from './feeds.js';

const USERNAME = /^[a-z0-9._]{1,30}$/;
const FIELDS = 'username,name,biography,profile_picture_url,media.limit(12){id,caption,media_type,media_url,permalink,timestamp,children{media_type,media_url}}';
const IMAGE_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;
export const SYNC_EVERY_MS = 30 * 60_000;

export function normalizeUsername(raw) {
  const u = String(raw ?? '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').split(/[/?#]/)[0].toLowerCase();
  return USERNAME.test(u) ? u : null;
}

/** An Instagram username, or a key for another platform ("bsky:…", "fedi:user@server", "rss:https://…"). */
export function normalizeKey(raw) {
  const s = String(raw ?? '').trim();
  const m = s.match(/^(bsky|fedi|tumblr|flickr|reddit|rss|yt|pin|vimeo|letterboxd|glass|mb|nostr):(.+)$/);
  if (!m) return normalizeUsername(s);
  const [, p, id] = m;
  const ok = {
    rss: () => /^https?:\/\/\S+$/i.test(id) && id.length < 500,
    bsky: () => /^(([a-z0-9-]+\.)+[a-z]{2,}|did:plc:[a-z0-9]+)$/i.test(id),
    fedi: () => /^[a-z0-9_.-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(id),
    tumblr: () => /^[a-z0-9-]{1,32}$/i.test(id),
    flickr: () => /^\d+@N\d\d$/i.test(id),
    reddit: () => /^[a-z0-9_-]{3,20}$/i.test(id),
    yt: () => /^(@[a-z0-9_.-]{3,30}|UC[\w-]{22})$/i.test(id),
    pin: () => /^[a-z0-9_]{3,30}(\/[a-z0-9_-]{1,80})?$/i.test(id),
    vimeo: () => /^[a-z0-9_]{2,40}$/i.test(id),
    letterboxd: () => /^[a-z0-9_]{2,15}$/i.test(id),
    glass: () => /^[a-z0-9_-]{1,30}$/i.test(id),
    mb: () => /^[a-z0-9_]{1,30}$/i.test(id),
    nostr: () => /^npub1[02-9ac-hj-np-z]{58}$/i.test(id),
  }[p]();
  if (!ok) return null;
  return `${p}:${p === 'rss' || p === 'flickr' || (p === 'yt' && !id.startsWith('@')) ? id : id.toLowerCase()}`;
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
/** Pull the profile data out of an embed page: a JSON string assigned to "contextJSON". */
export function parseEmbed(html) {
  const key = '"contextJSON":"';
  const i = html.indexOf(key);
  if (i < 0) return null;
  let j = i + key.length, esc = false;
  for (; j < html.length; j++) {
    const c = html[j];
    if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') break;
  }
  try { return JSON.parse(JSON.parse(html.slice(i + key.length - 1, j + 1)))?.context ?? null; } catch { return null; }
}

// Image addresses carry ids as base64url: post ids from other platforms contain slashes, and some proxies
// (GitHub's port forwarding among them) decode %2F, which broke those images.
export const imgId = (id) => `~${Buffer.from(String(id)).toString('base64url')}`;
export const fromImgId = (s) => (s.startsWith('~') ? Buffer.from(s.slice(1), 'base64url').toString() : decodeURIComponent(s));

export function createInstagram({ db, config = {}, ms = Date.now, fetchImpl = fetch, fetcher = safeFetch }) {
  const graphOn = !!(config.token && config.userId);
  const embedOn = !graphOn && config.embed !== false;
  const enabled = graphOn || embedOn;
  const graph = (config.graph || 'https://graph.facebook.com/v23.0').replace(/\/$/, '');
  const web = (config.web || 'https://www.instagram.com').replace(/\/$/, '');
  const every = embedOn ? 2 * 3600_000 : SYNC_EVERY_MS; // gentle with the embed route
  const q = (sql) => db.prepare(sql);

  /** Business Discovery (official): normalised account + photos. */
  async function fromGraph(username) {
    const url = `${graph}/${encodeURIComponent(config.userId)}?fields=${encodeURIComponent(`business_discovery.username(${username}){${FIELDS}}`)}&access_token=${encodeURIComponent(config.token)}`;
    let res, body;
    try { res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) }); body = await res.json(); }
    catch { throw new IgError(502, 'Couldn’t reach Instagram. Try again in a bit.'); }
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
    return {
      id: bd.id, name: bd.name, bio: bd.biography, picture: bd.profile_picture_url,
      media: (bd.media?.data ?? []).map((m) => ({
        id: m.id, caption: m.caption, permalink: m.permalink, posted: Date.parse(m.timestamp),
        photos: m.media_type === 'CAROUSEL_ALBUM' ? (m.children?.data ?? []).filter((c) => c.media_type === 'IMAGE' && c.media_url).map((c) => c.media_url)
          : m.media_type === 'IMAGE' && m.media_url ? [m.media_url] : [],
      })),
    };
  }

  /** Instagram's public profile embed: no login, no developer app. */
  async function fromEmbed(username) {
    let res, html;
    try {
      res = await fetchImpl(`${web}/${encodeURIComponent(username)}/embed/`, { signal: AbortSignal.timeout(10_000), redirect: 'manual', headers: { accept: 'text/html' } });
      html = res.status === 200 ? await res.text() : '';
    } catch { throw new IgError(502, 'Couldn’t reach Instagram. Try again in a bit.'); }
    if (res.status === 404) throw new IgError(404, `There’s no Instagram account called @${username}.`);
    if (res.status !== 200) throw new IgError(429, 'Instagram isn’t answering this Finite right now. Try again later.');
    const ctx = parseEmbed(html);
    if (!ctx || !ctx.username) throw new IgError(404, `There’s no public Instagram account called @${username}.`);
    const media = (ctx.graphql_media ?? []).map((g) => g.shortcode_media).filter(Boolean);
    if (!media.length && ctx.posts_count !== 0) {
      throw new IgError(404, `@${username} doesn’t share posts publicly, so Finite can’t show them. If they’re a friend, ask them to join Finite.`);
    }
    return {
      id: ctx.owner_id, name: ctx.full_name || ctx.username, bio: '', picture: ctx.profile_pic_url,
      media: media.map((m) => {
        const kids = (m.edge_sidecar_to_children?.edges ?? []).map((e) => e.node);
        return {
          id: m.id, caption: m.edge_media_to_caption?.edges?.[0]?.node?.text ?? '', permalink: m.shortcode ? `https://www.instagram.com/p/${m.shortcode}/` : null,
          posted: (m.taken_at_timestamp ?? 0) * 1000,
          photos: kids.length ? kids.filter((k) => !k.is_video && k.display_url).map((k) => k.display_url) : !m.is_video && m.display_url ? [m.display_url] : [],
        };
      }),
    };
  }

  /** Fetch one account and its recent photos, and store them. */
  async function refresh(username) {
    const other = platformOf(username) !== 'ig';
    if (!other && !enabled) throw new IgError(503, 'Instagram search isn’t set up on this Finite yet.');
    let a;
    if (other) {
      try { a = await fetchAccount(username, { fetcher, bskyBase: config.bskyBase, nostrOpts: config.nostr }); }
      catch (e) { if (e instanceof PlatformError) throw new IgError(e.status, e.message); throw new IgError(502, 'Couldn’t reach that site. Try again in a bit.'); }
    } else a = graphOn ? await fromGraph(username) : await fromEmbed(username);
    const t = ms();
    q(`INSERT INTO ig_accounts (username, ig_id, name, bio, picture_url, fetched_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(username) DO UPDATE SET ig_id = excluded.ig_id, name = excluded.name, bio = excluded.bio, picture_url = excluded.picture_url, fetched_at = excluded.fetched_at`)
      .run(username, String(a.id ?? ''), String(a.name ?? '').slice(0, 100), String(a.bio ?? '').slice(0, 300), a.picture ?? null, t);
    const put = q(`INSERT INTO ig_media (id, username, caption, photos, permalink, posted_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET caption = excluded.caption, photos = excluded.photos, fetched_at = excluded.fetched_at`);
    for (const m of a.media.slice(0, 12)) {
      if (!Number.isFinite(m.posted) || !m.posted) continue;
      if (!m.photos.length && (!other || !String(m.caption || '').trim())) continue; // Instagram videos and Reels: photos only. Elsewhere, text posts are fine.
      put.run(String(m.id), username, String(m.caption ?? '').slice(0, 2200), JSON.stringify(m.photos.slice(0, 10)), m.permalink ?? null, m.posted, t);
    }
    return account(username);
  }

  function account(username) {
    const a = q('SELECT * FROM ig_accounts WHERE username = ?').get(username);
    if (!a) return null;
    const platform = platformOf(a.username);
    return { username: a.username, name: a.name || handleOf(a.username), bio: a.bio, picture: a.picture_url ? `/igimg/a/${imgId(a.username)}` : null,
      platform, platformName: platformName(a.username), handle: handleOf(a.username) };
  }

  /** Look someone up: cached for 30 minutes so a search doesn't hammer Instagram. */
  async function lookup(username) {
    const a = q('SELECT fetched_at FROM ig_accounts WHERE username = ?').get(username);
    if (a && ms() - a.fetched_at < (platformOf(username) === 'ig' ? every : SYNC_EVERY_MS)) return account(username);
    return refresh(username);
  }

  function recent(username, limit = 9) {
    return q('SELECT * FROM ig_media WHERE username = ? ORDER BY posted_at DESC LIMIT ?').all(username, limit).map(mediaDTO);
  }

  function mediaDTO(m) {
    const photos = JSON.parse(m.photos);
    const platform = platformOf(m.username);
    return { id: m.id, username: m.username, platform, platformName: platformName(m.username), handle: handleOf(m.username), video: ['yt', 'vimeo'].includes(platform), caption: m.caption, permalink: m.permalink, date: m.posted_at,
      photos: photos.map((_, i) => ({ url: `/igimg/m/${imgId(m.id)}/${i}`, alt: '' })) };
  }

  /** Keep every followed account fresh. Runs every 30 minutes from server.js. */
  async function syncAll() {
    const due = q('SELECT DISTINCT f.username FROM ig_follows f LEFT JOIN ig_accounts a ON a.username = f.username WHERE a.fetched_at IS NULL OR a.fetched_at < ?').all(ms() - Math.min(every, SYNC_EVERY_MS) + 60_000);
    let n = 0, igLimited = false;
    for (const { username } of due) {
      const isIg = platformOf(username) === 'ig';
      if (isIg && (!enabled || igLimited)) continue;
      if (isIg && q('SELECT fetched_at FROM ig_accounts WHERE username = ?').get(username)?.fetched_at > ms() - every + 60_000) continue;
      try { await refresh(username); n++; } catch (e) { if (e.status === 429 && isIg) igLimited = true; }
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
      if (u.protocol !== 'https:') return null;
      if (platformOf(a.includes(':') || kind === 'a' ? a : (q('SELECT username FROM ig_media WHERE id = ?').get(a)?.username || '')) !== 'ig') return u.href; // other platforms: fetched SSRF-safe
      return IMAGE_HOSTS.test(u.hostname) ? u.href : null; } catch { return null; }
  }

  /** Which accounts a plain name might be, across every platform (no network except Bluesky's name search). */
  async function guesses(raw) {
    const keys = guessKeys(raw);
    const bs = await searchBluesky(raw, { fetcher, base: config.bskyBase });
    return [...new Set([...keys, ...bs])];
  }

  return { enabled, mode: graphOn ? 'api' : embedOn ? 'embed' : null, guesses, lookup, refresh, account, recent, mediaDTO, syncAll, imageSource };
}
