// Follow public accounts on other platforms, with no developer account or login anywhere.
// Every source here is a public, unauthenticated endpoint the platform offers to anyone:
//   Bluesky   public AppView API (public.api.bsky.app)
//   Mastodon  and other fediverse servers: the public v1 API, falling back to the profile RSS feed
//   Tumblr    the blog's RSS feed
//   Flickr    the public photos feed (needs the account's numeric id, e.g. 12345678@N00)
//   Reddit    a user's submissions RSS feed (Reddit may refuse servers; then it says so)
//   RSS/Atom  any blog or website with a feed
// Not possible without an API account or login: X/Twitter, TikTok, Threads, Facebook, Snapchat.
//
// Accounts are stored under a key "<platform>:<id>" next to Instagram usernames (which have no colon).

import { safeFetch, decodeEntities, toText, discover, looksLikeFeed, FetchError } from './feeds.js';

export const PLATFORM_NAMES = { bsky: 'Bluesky', fedi: 'Mastodon', tumblr: 'Tumblr', flickr: 'Flickr', reddit: 'Reddit', rss: 'Website' };
export const UNSUPPORTED = /(^|\.)(x\.com|twitter\.com|tiktok\.com|threads\.net|threads\.com|facebook\.com|fb\.com|snapchat\.com)$/i;

export class PlatformError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Turn whatever someone typed into a platform key, or null if it isn't one of these. */
export function parseHandle(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return null;
  // Full links
  let url = null;
  try { if (/^https?:\/\//i.test(s)) url = new URL(s); } catch { /* not a link */ }
  if (url) {
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    if (UNSUPPORTED.test(host)) return { unsupported: host };
    if (host === 'bsky.app' && parts[0] === 'profile' && parts[1]) return key('bsky', parts[1].toLowerCase());
    if (host.endsWith('.tumblr.com')) return key('tumblr', host.split('.')[0]);
    if (host === 'tumblr.com' && parts[0]) return key('tumblr', parts[0].toLowerCase());
    if (host === 'flickr.com' && parts[0] === 'photos' && /^\d+@N\d\d$/i.test(parts[1] || '')) return key('flickr', parts[1].toUpperCase());
    if (host === 'reddit.com' && /^(u|user)$/.test(parts[0]) && parts[1]) return key('reddit', parts[1].toLowerCase());
    if (parts[0]?.startsWith('@') && parts.length === 1) return key('fedi', `${parts[0].slice(1).toLowerCase()}@${host}`); // https://mastodon.social/@user
    if (host === 'instagram.com') return null; // Instagram has its own path
    return key('rss', url.href.replace(/#.*$/, ''));
  }
  s = s.replace(/^@/, '');
  // @user@server.tld (fediverse)
  if (/^[a-z0-9_.-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s)) return key('fedi', s.toLowerCase());
  // u/name (Reddit)
  let m = s.match(/^\/?u\/([a-z0-9_-]{3,20})$/i);
  if (m) return key('reddit', m[1].toLowerCase());
  // name.tumblr.com
  m = s.match(/^([a-z0-9-]{1,32})\.tumblr\.com$/i);
  if (m) return key('tumblr', m[1].toLowerCase());
  // A Bluesky handle: name.bsky.social, or any domain handle like person.com
  if (/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(s)) {
    if (UNSUPPORTED.test(s)) return { unsupported: s };
    return key('bsky', s.toLowerCase());
  }
  return null;
}
const key = (platform, id) => ({ platform, id, key: `${platform}:${id}` });

/** A plain name like "nasa" could be an account anywhere: the same name on each platform that has names. */
export function guessKeys(raw) {
  const n = String(raw ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_.-]{2,30}$/.test(n)) return [];
  const out = [];
  if (/^[a-z0-9-]+$/.test(n)) out.push(`bsky:${n}.bsky.social`);
  if (/^[a-z0-9_]{1,30}$/.test(n)) out.push(`fedi:${n}@mastodon.social`);
  if (/^[a-z0-9-]{1,32}$/.test(n)) out.push(`tumblr:${n}`);
  if (/^[a-z0-9_-]{3,20}$/.test(n)) out.push(`reddit:${n}`);
  return out;
}

/** Bluesky's public name search: a few accounts whose name or handle starts with what you typed. */
export async function searchBluesky(q, { fetcher = safeFetch, base = 'https://public.api.bsky.app', limit = 3 } = {}) {
  const term = String(q ?? '').trim().replace(/^@/, '');
  if (term.length < 2) return [];
  try {
    const r = await getJSON(`${base}/xrpc/app.bsky.actor.searchActorsTypeahead?q=${encodeURIComponent(term)}&limit=${limit}`, fetcher);
    return (r?.actors ?? []).map((a) => String(a.handle || '').toLowerCase()).filter((h) => h && h !== 'handle.invalid').map((h) => `bsky:${h}`);
  } catch { return []; }
}
export const platformOf = (k) => (String(k).includes(':') ? String(k).split(':')[0] : 'ig');
export const idOf = (k) => String(k).slice(String(k).indexOf(':') + 1);

/** A short @-style label for an account key. */
export function handleOf(k) {
  const p = platformOf(k), id = idOf(k);
  if (p === 'ig') return `@${k}`;
  if (p === 'rss') { try { return new URL(id).hostname.replace(/^www\./, ''); } catch { return id; } }
  if (p === 'reddit') return `u/${id}`;
  if (p === 'tumblr') return `${id}.tumblr.com`;
  if (p === 'fedi') return `@${id}`;
  return `@${id}`;
}

// ---------- shared helpers ----------
const strip = (html, max = 2200) => toText(String(html ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p>/gi, '\n\n'), max);
const tag = (chunk, names) => {
  for (const n of names) {
    const m = chunk.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)<\\/${n}>`, 'i'));
    if (m) return m[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1').trim();
  }
  return '';
};
const attrOf = (s, a) => s.match(new RegExp(`\\b${a}\\s*=\\s*"([^"]*)"`, 'i'))?.[1] ?? s.match(new RegExp(`\\b${a}\\s*=\\s*'([^']*)'`, 'i'))?.[1] ?? null;
const httpsOnly = (u, base) => { try { const x = new URL(decodeEntities(u), base); return x.protocol === 'https:' ? x.href : null; } catch { return null; } };

/** Read an RSS/Atom feed into the account shape, with photos taken from media tags or images in the post. */
export function parseFeedMedia(xml, baseUrl) {
  if (!looksLikeFeed(xml)) throw new PlatformError(404, 'That isn’t a feed.');
  const isAtom = /<feed[\s>]/i.test(xml.slice(0, 2000));
  const head = xml.slice(0, Math.max(0, xml.search(isAtom ? /<entry[\s>]/i : /<item[\s>]/i)) || xml.length);
  const chunks = xml.match(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi) || [];
  const media = [];
  for (const c of chunks.slice(0, 20)) {
    const photos = [];
    for (const m of c.matchAll(/<(media:content|media:thumbnail|enclosure)\b[^>]*>/gi)) {
      const type = attrOf(m[0], 'type') || attrOf(m[0], 'medium') || '';
      const u = attrOf(m[0], 'url');
      if (u && (/image/i.test(type) || (!type && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u)))) photos.push(httpsOnly(u, baseUrl));
    }
    const body = decodeEntities(tag(c, ['content:encoded', 'description', 'content', 'summary']));
    for (const m of body.matchAll(/<img\b[^>]*>/gi)) { const u = attrOf(m[0], 'src'); if (u) photos.push(httpsOnly(u, baseUrl)); }
    const link = isAtom ? attrOf(c.match(/<link\b[^>]*rel="alternate"[^>]*>/i)?.[0] || c.match(/<link\b[^>]*>/i)?.[0] || '', 'href') : tag(c, ['link']);
    const id = tag(c, ['guid', 'id']) || link;
    const posted = Date.parse(tag(c, ['pubDate', 'published', 'updated', 'dc:date']));
    const title = strip(tag(c, ['title']), 300);
    const text = strip(body, 2200);
    if (!id) continue;
    media.push({ id: String(id).slice(0, 300), caption: text || title, permalink: httpsOnly(link || '', baseUrl), posted, photos: [...new Set(photos.filter(Boolean))].slice(0, 10) });
  }
  const pic = attrOf(head.match(/<(itunes:image|media:thumbnail)\b[^>]*>/i)?.[0] || '', 'href') || attrOf(head.match(/<media:thumbnail\b[^>]*>/i)?.[0] || '', 'url') || tag(tag(head, ['image']), ['url']) || tag(head, ['icon', 'logo']);
  return { id: baseUrl, name: strip(tag(head, ['title']), 100), bio: strip(tag(head, ['description', 'subtitle']), 300), picture: pic ? httpsOnly(pic, baseUrl) : null, media };
}

async function getJSON(url, fetcher) {
  let r;
  try { r = await fetcher(url, { maxBytes: 4 * 1024 * 1024 }); }
  catch (e) { if (e instanceof FetchError && /answered 4\d\d/.test(e.message)) throw new PlatformError(404, 'There’s no public account there.'); throw new PlatformError(502, 'Couldn’t reach that site. Try again in a bit.'); }
  try { return JSON.parse(r.body); } catch { throw new PlatformError(502, 'That site didn’t answer properly.'); }
}
async function getFeed(url, fetcher) {
  let r;
  try { r = await fetcher(url, { maxBytes: 4 * 1024 * 1024 }); }
  catch (e) { if (e instanceof FetchError && /answered 4\d\d/.test(e.message)) throw new PlatformError(404, 'There’s no public account there.'); throw new PlatformError(502, 'Couldn’t reach that site. Try again in a bit.'); }
  return parseFeedMedia(r.body, r.url);
}

// ---------- the platforms ----------
async function bluesky(handle, fetcher, base = 'https://public.api.bsky.app') {
  const p = await getJSON(`${base}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(handle)}`, fetcher);
  if (!p?.did) throw new PlatformError(404, `There’s no Bluesky account called @${handle}.`);
  const f = await getJSON(`${base}/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(p.did)}&filter=posts_no_replies&limit=30`, fetcher);
  const media = [];
  for (const it of f?.feed ?? []) {
    if (it.reason) continue; // reposts: only their own posts
    const post = it.post;
    const emb = post?.embed?.images ? post.embed : post?.embed?.media?.images ? post.embed.media : null;
    const rkey = String(post?.uri || '').split('/').pop();
    media.push({
      id: post.uri, caption: post?.record?.text || '', posted: Date.parse(post?.record?.createdAt || post?.indexedAt),
      permalink: `https://bsky.app/profile/${p.handle}/post/${rkey}`,
      photos: (emb?.images ?? []).map((i) => i.fullsize || i.thumb).filter(Boolean).slice(0, 10),
    });
  }
  return { id: p.did, name: p.displayName || p.handle, bio: p.description || '', picture: p.avatar || null, media };
}

async function fediverse(acct, fetcher) {
  const [user, server] = acct.split('@');
  const origin = `https://${server}`;
  try {
    const a = await getJSON(`${origin}/api/v1/accounts/lookup?acct=${encodeURIComponent(user)}`, fetcher);
    if (!a?.id) throw new PlatformError(404, 'not found');
    const st = await getJSON(`${origin}/api/v1/accounts/${encodeURIComponent(a.id)}/statuses?exclude_replies=true&exclude_reblogs=true&limit=30`, fetcher);
    return {
      id: a.id, name: a.display_name || a.username, bio: strip(a.note, 300), picture: a.avatar_static || a.avatar || null,
      media: (Array.isArray(st) ? st : []).map((s) => ({
        id: s.uri || s.url || s.id, caption: strip(s.content), posted: Date.parse(s.created_at), permalink: s.url || null,
        photos: (s.media_attachments ?? []).filter((m) => m.type === 'image' && m.url).map((m) => m.url).slice(0, 10),
      })),
    };
  } catch {
    // Some servers (and Pixelfed) don't open the API to everyone; their RSS feed usually works.
    for (const u of [`${origin}/@${user}.rss`, `${origin}/users/${user}.atom`]) {
      try { return await getFeed(u, fetcher); } catch { /* next */ }
    }
    throw new PlatformError(404, `Couldn’t find a public account @${acct}.`);
  }
}

async function fetchRss(url, fetcher) {
  try {
    const d = await discover(url, fetcher);
    return await getFeed(d.feedUrl, fetcher);
  } catch (e) {
    if (e instanceof PlatformError) throw e;
    throw new PlatformError(404, e.message || 'Couldn’t find a feed there.');
  }
}

/** Fetch one account by key: { id, name, bio, picture, media: [{ id, caption, posted, permalink, photos[] }] }. */
export async function fetchAccount(k, { fetcher = safeFetch, bskyBase } = {}) {
  const p = platformOf(k), id = idOf(k);
  switch (p) {
    case 'bsky': return bluesky(id, fetcher, bskyBase);
    case 'fedi': return fediverse(id, fetcher);
    case 'tumblr': return getFeed(`https://${id}.tumblr.com/rss`, fetcher);
    case 'flickr': return getFeed(`https://www.flickr.com/services/feeds/photos_public.gne?id=${encodeURIComponent(id)}&format=atom`, fetcher);
    case 'reddit': {
      try { return await getFeed(`https://www.reddit.com/user/${encodeURIComponent(id)}/submitted/.rss`, fetcher); }
      catch (e) { throw new PlatformError(e.status === 404 ? 404 : 502, 'Reddit didn’t answer this Finite. It often refuses servers; try again later.'); }
    }
    case 'rss': return fetchRss(id, fetcher);
    default: throw new PlatformError(400, 'That platform isn’t supported.');
  }
}
