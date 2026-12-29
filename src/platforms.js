// Follow public accounts on other platforms, with no developer account or login anywhere.
// Every source here is a public, unauthenticated endpoint the platform offers to anyone:
//   Bluesky   public AppView API (public.api.bsky.app)
//   Mastodon  and other fediverse servers: the public v1 API, falling back to the profile RSS feed
//   Tumblr    the blog's RSS feed
//   Flickr    the public photos feed (needs the account's numeric id, e.g. 12345678@N00)
//   Threads   accounts that share to the fediverse, read through mastodon.social's public copy
//   Lemmy     a user's public feed (tried after the Mastodon API for user@server)
//   YouTube   a channel's public video feed (thumbnails and titles; Finite doesn't play video)
//   Pinterest a user's or board's public RSS feed
//   Vimeo, Letterboxd, Glass, Micro.blog: each user's public RSS feed
//   Nostr     an npub's profile and notes from public relays
//   RSS/Atom  any blog or website with a feed
// Not possible without an API account or login: X/Twitter, TikTok, Facebook, Snapchat, Reddit.
//
// Accounts are stored under a key "<platform>:<id>" next to Instagram usernames (which have no colon).

import { safeFetch, decodeEntities, toText, discover, looksLikeFeed, FetchError } from './feeds.js';

export const PLATFORM_NAMES = { bsky: 'Bluesky', fedi: 'Mastodon', tumblr: 'Tumblr', flickr: 'Flickr', reddit: 'Reddit', rss: 'Website',
  yt: 'YouTube', pin: 'Pinterest', vimeo: 'Vimeo', letterboxd: 'Letterboxd', glass: 'Glass', mb: 'Micro.blog', nostr: 'Nostr' };
/** The fediverse covers several apps; name the one people know. */
export const fediName = (acct) => (/@threads\.(net|com)$/i.test(acct) ? 'Threads' : /@pixelfed\./i.test(acct) ? 'Pixelfed' : /@lemmy\./i.test(acct) ? 'Lemmy' : 'Mastodon');
export const platformName = (k) => { const p = platformOf(k); return p === 'ig' ? 'Instagram' : p === 'fedi' ? fediName(idOf(k)) : PLATFORM_NAMES[p] || 'Website'; };
export const UNSUPPORTED = /(^|\.)(x\.com|twitter\.com|tiktok\.com|facebook\.com|fb\.com|snapchat\.com)$/i;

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
    if ((host === 'threads.net' || host === 'threads.com') && parts[0]?.startsWith('@')) return key('fedi', `${parts[0].slice(1).toLowerCase()}@threads.net`);
    if ((host === 'youtube.com' || host === 'm.youtube.com') && parts[0]?.startsWith('@')) return key('yt', parts[0].toLowerCase());
    if ((host === 'youtube.com' || host === 'm.youtube.com') && parts[0] === 'channel' && /^UC[\w-]{22}$/.test(parts[1] || '')) return key('yt', parts[1]);
    if (/(^|\.)pinterest\.[a-z.]+$/.test(host) && parts[0] && !['pin', 'search', 'ideas'].includes(parts[0])) return key('pin', parts.slice(0, 2).join('/').toLowerCase());
    if (host === 'vimeo.com' && /^[a-z0-9_]{2,40}$/i.test(parts[0] || '') && !/^\d+$/.test(parts[0])) return key('vimeo', parts[0].toLowerCase());
    if (host === 'letterboxd.com' && /^[a-z0-9_]{2,15}$/i.test(parts[0] || '')) return key('letterboxd', parts[0].toLowerCase());
    if (host === 'glass.photo' && /^[a-z0-9_-]{1,30}$/i.test(parts[0] || '')) return key('glass', parts[0].toLowerCase());
    if (host.endsWith('.micro.blog')) return key('mb', host.split('.')[0]);
    if (host === 'micro.blog' && /^[a-z0-9_]{1,30}$/i.test(parts[0] || '')) return key('mb', parts[0].toLowerCase());
    const np = parts.find((x) => /^(nostr:)?npub1[02-9ac-hj-np-z]{58}$/i.test(x));
    if (np && /(^|\.)(primal\.net|njump\.me|snort\.social|iris\.to|coracle\.social|nostr\.band)$/.test(host)) return key('nostr', np.replace(/^nostr:/i, '').toLowerCase());
    if (host.endsWith('.tumblr.com')) return key('tumblr', host.split('.')[0]);
    if (host === 'tumblr.com' && parts[0]) return key('tumblr', parts[0].toLowerCase());
    if (host === 'flickr.com' && parts[0] === 'photos' && /^\d+@N\d\d$/i.test(parts[1] || '')) return key('flickr', parts[1].toUpperCase());
    if (/(^|\.)reddit\.com$/.test(host) || host === 'redd.it') return { unsupported: 'Reddit' };
    if (parts[0]?.startsWith('@') && parts.length === 1) return key('fedi', `${parts[0].slice(1).toLowerCase()}@${host}`); // https://mastodon.social/@user
    if (host === 'instagram.com') return null; // Instagram has its own path
    return key('rss', url.href.replace(/#.*$/, ''));
  }
  s = s.replace(/^@/, '');
  // npub1… (Nostr)
  if (/^(nostr:)?npub1[02-9ac-hj-np-z]{58}$/i.test(s)) return key('nostr', s.replace(/^nostr:/i, '').toLowerCase());
  // @user@server.tld (fediverse)
  if (/^[a-z0-9_.-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s)) return key('fedi', s.toLowerCase());
  // u/name (Reddit)
  let m = s.match(/^\/?u\/([a-z0-9_-]{3,20})$/i);
  if (m) return { unsupported: 'Reddit' };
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
  if (/^[a-z0-9_.-]{3,30}$/.test(n)) out.push(`yt:@${n}`);
  if (/^[a-z0-9_]{3,30}$/.test(n)) out.push(`pin:${n}`);
  if (/^[a-z0-9_]{2,15}$/.test(n)) out.push(`letterboxd:${n}`);
  if (/^[a-z0-9_-]{2,30}$/.test(n)) out.push(`glass:${n}`);
  if (/^[a-z0-9_]{2,30}$/.test(n)) out.push(`mb:${n}`);
  if (/^[a-z0-9_]{3,30}$/.test(n)) out.push(`vimeo:${n}`);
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
  if (p === 'yt') return id.startsWith('@') ? id : 'YouTube channel';
  if (p === 'pin') return `pinterest.com/${id}`;
  if (p === 'mb') return `@${id}@micro.blog`;
  if (p === 'nostr') return `${id.slice(0, 10)}…${id.slice(-4)}`;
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
    const photos = [], thumbs = [];
    for (const m of c.matchAll(/<(media:content|media:thumbnail|enclosure)\b[^>]*>/gi)) {
      const type = attrOf(m[0], 'type') || attrOf(m[0], 'medium') || '';
      const u = attrOf(m[0], 'url');
      if (u && /^<media:thumbnail/i.test(m[0])) thumbs.push(httpsOnly(u, baseUrl)); // a video's still, or a smaller copy
      else if (u && (/image/i.test(type) || (!type && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u)))) photos.push(httpsOnly(u, baseUrl));
    }
    const body = decodeEntities(tag(c, ['content:encoded', 'description', 'content', 'summary']));
    for (const m of body.matchAll(/<img\b[^>]*>/gi)) { const u = attrOf(m[0], 'src'); if (u) photos.push(httpsOnly(u, baseUrl)); }
    const link = isAtom ? attrOf(c.match(/<link\b[^>]*rel="alternate"[^>]*>/i)?.[0] || c.match(/<link\b[^>]*>/i)?.[0] || '', 'href') : tag(c, ['link']);
    const id = tag(c, ['guid', 'id']) || link;
    const posted = Date.parse(tag(c, ['pubDate', 'published', 'updated', 'dc:date']));
    const title = strip(tag(c, ['title']), 300);
    const text = strip(body, 2200);
    if (!id) continue;
    if (!photos.filter(Boolean).length && !/<img\b/i.test(body)) photos.push(...thumbs.slice(0, 1));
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
    // Threads (and servers that close their API) can still be read through mastodon.social's public copy.
    if (server !== 'mastodon.social') {
      try {
        const m = 'https://mastodon.social';
        const a = await getJSON(`${m}/api/v1/accounts/lookup?acct=${encodeURIComponent(acct)}`, fetcher);
        if (a?.id) {
          const st = await getJSON(`${m}/api/v1/accounts/${encodeURIComponent(a.id)}/statuses?exclude_replies=true&exclude_reblogs=true&limit=30`, fetcher);
          return {
            id: a.id, name: a.display_name || a.username, bio: strip(a.note, 300), picture: a.avatar_static || a.avatar || null,
            media: (Array.isArray(st) ? st : []).map((s) => ({
              id: s.uri || s.url || s.id, caption: strip(s.content), posted: Date.parse(s.created_at), permalink: s.url || null,
              photos: (s.media_attachments ?? []).filter((x) => x.type === 'image' && x.url).map((x) => x.url).slice(0, 10),
            })),
          };
        }
      } catch { /* next */ }
    }
    // Some servers (and Pixelfed) don't open the API to everyone; their RSS feed usually works. Lemmy has its own feed.
    for (const u of [`${origin}/@${user}.rss`, `${origin}/users/${user}.atom`, `${origin}/feeds/u/${user}.xml`]) {
      try { return await getFeed(u, fetcher); } catch { /* next */ }
    }
    if (/^threads\.(net|com)$/.test(server)) throw new PlatformError(404, `@${user} on Threads doesn’t share to the fediverse, so Finite can’t see their posts. They can turn it on in Threads → Settings → Account → Fediverse sharing.`);
    throw new PlatformError(404, `Couldn’t find a public account @${acct}.`);
  }
}

async function youtube(id, fetcher) {
  let channel = id;
  let picture = null;
  if (id.startsWith('@')) {
    let page;
    try { page = await fetcher(`https://www.youtube.com/${encodeURIComponent(id)}`, { maxBytes: 4 * 1024 * 1024 }); }
    catch (e) { throw new PlatformError(/4\d\d/.test(e.message) ? 404 : 502, `There’s no YouTube channel ${id}.`); }
    channel = page.body.match(/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})/)?.[1] || page.body.match(/"(?:externalId|channelId)":"(UC[\w-]{22})"/)?.[1];
    if (!channel) throw new PlatformError(404, `There’s no YouTube channel ${id}.`);
    picture = httpsOnly(decodeEntities(page.body.match(/<meta property="og:image" content="([^"]+)"/)?.[1] || ''));
  }
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`;
  let f;
  try { f = await getFeed(feedUrl, fetcher); } catch { await new Promise((r) => setTimeout(r, 400)); f = await getFeed(feedUrl, fetcher); } // YouTube's feed sometimes fails once
  return { ...f, id: channel, picture: picture || f.picture, media: f.media.map((m) => ({ ...m, photos: m.photos.slice(0, 1) })) };
}

// ---------- Nostr: public relays over WebSocket (fixed list, so nothing user-chosen is contacted) ----------
const B32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
export function npubToHex(npub) {
  const s = String(npub).toLowerCase();
  if (!s.startsWith('npub1')) return null;
  const data = [...s.slice(5)].map((c) => B32.indexOf(c));
  if (data.some((v) => v < 0)) return null;
  let acc = 0, bits = 0; const out = [];
  for (const v of data.slice(0, -6)) { acc = (acc << 5) | v; bits += 5; while (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); } }
  return out.length >= 32 ? Buffer.from(out.slice(0, 32)).toString('hex') : null;
}
export const NOSTR_RELAYS = ['wss://relay.primal.net', 'wss://relay.damus.io', 'wss://nos.lol'];

function askRelay(url, filters, { WS = globalThis.WebSocket, timeoutMs = 6000 } = {}) {
  return new Promise((resolve) => {
    const events = []; let open = filters.length; let w;
    const finish = () => { clearTimeout(t); try { w?.close(); } catch { /* closed */ } resolve(events); };
    const t = setTimeout(finish, timeoutMs);
    try { w = new WS(url); } catch { return finish(); }
    w.onopen = () => filters.forEach((f, i) => w.send(JSON.stringify(['REQ', `f${i}`, f])));
    w.onmessage = (m) => {
      let msg; try { msg = JSON.parse(String(m.data)); } catch { return; }
      if (msg[0] === 'EVENT' && msg[2]) events.push(msg[2]);
      if (msg[0] === 'EOSE' && --open <= 0) finish();
    };
    w.onerror = finish;
  });
}

async function nostr(npub, { relays = NOSTR_RELAYS, WS } = {}) {
  const hex = npubToHex(npub);
  if (!hex) throw new PlatformError(404, 'That isn’t a Nostr key.');
  for (const r of relays) {
    const ev = await askRelay(r, [{ kinds: [0], authors: [hex], limit: 1 }, { kinds: [1], authors: [hex], limit: 120 }], { WS });
    const mine = ev.filter((e) => e.pubkey === hex);
    if (!mine.length) continue;
    const prof = mine.filter((e) => e.kind === 0).sort((a, b) => b.created_at - a.created_at)[0];
    let p = {}; try { p = JSON.parse(prof?.content || '{}'); } catch { /* no profile */ }
    const IMG = /https:\/\/\S+?\.(?:jpe?g|png|webp|gif)(?:\?\S*)?(?=\s|$)/gi;
    const media = mine.filter((e) => e.kind === 1 && !(e.tags || []).some((t) => t[0] === 'e')) // their own notes, not replies
      .sort((a, b) => b.created_at - a.created_at).slice(0, 30)
      .map((e) => ({ id: `nostr:${e.id}`, caption: toText(String(e.content).replace(IMG, '').trim(), 2200), posted: e.created_at * 1000, permalink: null,
        photos: [...new Set(String(e.content).match(IMG) || [])].map((u) => httpsOnly(u)).filter(Boolean).slice(0, 10) }));
    return { id: hex, name: String(p.display_name || p.name || `${npub.slice(0, 12)}…`).slice(0, 100), bio: toText(String(p.about || ''), 300), picture: httpsOnly(String(p.picture || '')), media };
  }
  throw new PlatformError(404, 'Couldn’t find that Nostr account on the public relays.');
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
/** Feed titles carry boilerplate ("Photo feed of …", "Letterboxd - …"); keep just the name. */
const cleanName = (p, n) => String(n || '').replace(/^Letterboxd - /i, '').replace(/^Photo feed of /i, '').replace(/\s*\/\s*.*’s videos$/i, '').replace(/ on (Pinterest|Glass)$/i, '').trim();

export async function fetchAccount(k, opts = {}) {
  const a = await fetchAccountRaw(k, opts);
  const p = platformOf(k);
  if (p === 'letterboxd' && !a.media.length) throw new PlatformError(404, 'There’s no public account there.'); // Letterboxd answers even for names nobody has
  return { ...a, name: cleanName(p, a.name) || a.name };
}

async function fetchAccountRaw(k, { fetcher = safeFetch, bskyBase, nostrOpts } = {}) {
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
    case 'yt': return youtube(id, fetcher);
    case 'pin': return getFeed(`https://www.pinterest.com/${id.includes('/') ? id : `${id}/feed`}.rss`, fetcher);
    case 'vimeo': return getFeed(`https://vimeo.com/${encodeURIComponent(id)}/videos/rss`, fetcher);
    case 'letterboxd': return getFeed(`https://letterboxd.com/${encodeURIComponent(id)}/rss/`, fetcher);
    case 'glass': return getFeed(`https://glass.photo/${encodeURIComponent(id)}/rss`, fetcher);
    case 'mb': return getFeed(`https://${id}.micro.blog/feed.xml`, fetcher);
    case 'nostr': return nostr(id, nostrOpts);
    default: throw new PlatformError(400, 'That platform isn’t supported.');
  }
}
