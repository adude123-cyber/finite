// Feeds for "Outside": a dependency-free RSS/Atom/RDF parser, feed discovery,
// and a fetcher that refuses to touch private networks (SSRF-safe).
import dns from 'node:dns/promises';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';

// ---------- text helpers ----------

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', middot: '·', bull: '•' };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; } catch { return ''; }
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

function unCdata(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => c.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
}

/** Plain text only: tags stripped, entities decoded, whitespace collapsed. Never HTML. */
export function toText(s, max = 0) {
  if (!s) return '';
  let t = unCdata(s);
  t = decodeEntities(t);             // escaped HTML inside RSS becomes real tags…
  t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/p>/gi, ' ').replace(/<[^>]*>/g, ' ');
  t = decodeEntities(t);             // …which we strip, then decode text entities
  t = t.replace(/\s+/g, ' ').trim();
  if (max && t.length > max) t = t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  return t;
}

function tag(block, names) {
  for (const n of names) {
    const re = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i');
    const m = block.match(re);
    if (m) return m[1];
  }
  return null;
}

function attr(s, name) {
  const m = s.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? decodeEntities(m[2] ?? m[3]) : null;
}

function atomLink(block) {
  const links = block.match(/<link\b[^>]*>/gi) || [];
  let fallback = null;
  for (const l of links) {
    const rel = attr(l, 'rel');
    const href = attr(l, 'href');
    if (!href) continue;
    if (!rel || rel === 'alternate') return href;
    fallback ??= href;
  }
  return fallback;
}

function parseDate(s) {
  if (!s) return null;
  const t = Date.parse(toText(s));
  return Number.isFinite(t) ? t : null;
}

function safeUrl(u, base) {
  try {
    const url = new URL(toText(u), base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

export function looksLikeFeed(text) {
  const head = text.slice(0, 2000);
  return /<rss[\s>]|<feed[\s>]|<rdf:RDF[\s>]/i.test(head);
}

/** Parse RSS 2.0, Atom or RSS 1.0 (RDF). Returns { title, siteUrl, items }. */
export function parseFeed(xml, baseUrl) {
  if (!looksLikeFeed(xml)) throw new Error('Not a feed');
  const isAtom = /<feed[\s>]/i.test(xml.slice(0, 2000));
  const chunks = xml.match(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi) || [];
  const headEnd = xml.search(isAtom ? /<entry[\s>]/i : /<item[\s>]/i);
  const head = headEnd > 0 ? xml.slice(0, headEnd) : xml;
  const title = toText(tag(head, ['title']), 120) || new URL(baseUrl).hostname;
  const siteUrl = safeUrl(isAtom ? (atomLink(head) || baseUrl) : (tag(head, ['link']) || baseUrl), baseUrl);

  const items = [];
  for (const c of chunks.slice(0, 50)) {
    const link = safeUrl(isAtom ? atomLink(c) : (tag(c, ['link']) || attr(c.match(/<item\b[^>]*>/i)?.[0] || '', 'rdf:about') || ''), baseUrl);
    const itemTitle = toText(tag(c, ['title']), 300);
    const summary = toText(tag(c, ['description', 'summary', 'content:encoded', 'content', 'media:description']), 600);
    const guid = toText(tag(c, ['guid', 'id'])) || link || itemTitle;
    const published = parseDate(tag(c, ['pubDate', 'published', 'updated', 'dc:date']));
    if (!guid || (!itemTitle && !summary)) continue;
    items.push({ guid: guid.slice(0, 500), title: itemTitle || summary.slice(0, 80), link, summary, published });
  }
  return { title, siteUrl, items };
}

// ---------- SSRF-safe fetching ----------

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && (ip.split('.')[2] === '0' || ip.split('.')[2] === '2')) ||
      (a === 198 && b === 51 && ip.split('.')[2] === '100') || (a === 203 && b === 0 && ip.split('.')[2] === '113') ||
      (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    if (x.startsWith('::ffff:')) return isPrivateAddress(x.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x) || x.startsWith('64:ff9b:') || x.startsWith('2001:db8');
  }
  return true;
}

export class FetchError extends Error {}

/**
 * GET a public http(s) URL. Every hop's DNS answer is checked and then pinned for
 * the connection, so DNS rebinding can't sneak a private address in.
 */
export async function safeFetch(rawUrl, { maxBytes = 2 * 1024 * 1024, timeoutMs = 10_000, maxRedirects = 3, allowPrivate = false, binary = false } = {}) {
  let url = new URL(rawUrl);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchError('Only http and https links work.');
    if (url.username || url.password) throw new FetchError('Links with passwords are not allowed.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    let address, family;
    if (net.isIP(host)) { address = host; family = net.isIPv6(host) ? 6 : 4; }
    else {
      const all = await dns.lookup(host, { all: true }).catch(() => { throw new FetchError(`Couldn't find ${host}.`); });
      if (!allowPrivate && all.some((a) => isPrivateAddress(a.address))) throw new FetchError('That address points to a private network.');
      ({ address, family } = all[0]);
    }
    if (!allowPrivate && isPrivateAddress(address)) throw new FetchError('That address points to a private network.');

    const res = await new Promise((resolve, reject) => {
      const mod = url.protocol === 'https:' ? https : http;
      const req = mod.request(url, {
        method: 'GET',
        headers: { 'user-agent': 'Finite/1.0 (+feed reader)', accept: binary ? 'image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8' : 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5' },
        lookup: (_h, opts, cb) => (opts && opts.all ? cb(null, [{ address, family }]) : cb(null, address, family)),
        timeout: timeoutMs,
      }, resolve);
      req.on('timeout', () => req.destroy(new FetchError('The site took too long to answer.')));
      req.on('error', reject);
      req.end();
    });

    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (res.statusCode !== 200) { res.resume(); throw new FetchError(`The site answered ${res.statusCode}.`); }
    const chunks = [];
    let size = 0;
    for await (const c of res) {
      size += c.length;
      if (size > maxBytes) { res.destroy(); throw new FetchError('That page is too large.'); }
      chunks.push(c);
    }
    const buf = Buffer.concat(chunks);
    return { url: url.href, contentType: String(res.headers['content-type'] || ''), body: binary ? buf : buf.toString('utf8') };
  }
  throw new FetchError('Too many redirects.');
}

// ---------- discovery ----------

/** Turn a pasted link (site, profile, channel, feed) into candidate feed URLs, best first. */
export function feedGuesses(input) {
  const u = new URL(input);
  const out = [];
  const h = u.hostname.replace(/^www\./, '');
  const bsky = u.pathname.match(/^\/profile\/([^/]+)/);
  if (h === 'bsky.app' && bsky) out.push(`https://bsky.app/profile/${bsky[1]}/rss`);
  const masto = u.pathname.match(/^\/@([A-Za-z0-9_]+)\/?$/);
  if (masto) out.push(`${u.origin}/@${masto[1]}.rss`);
  if (h === 'youtube.com') {
    const ch = u.pathname.match(/^\/channel\/(UC[\w-]+)/);
    if (ch) out.push(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch[1]}`);
  }
  if (h.endsWith('substack.com')) out.push(`${u.origin}/feed`);
  return out;
}

export async function discover(input, fetcher = safeFetch) {
  let start;
  try { start = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`); }
  catch { throw new FetchError("That doesn't look like a link."); }
  const tried = new Set();
  const attempt = async (u) => {
    if (tried.has(u)) return null;
    tried.add(u);
    try {
      const r = await fetcher(u);
      return looksLikeFeed(r.body) ? { feedUrl: r.url, feed: parseFeed(r.body, r.url) } : { html: r.body, url: r.url };
    } catch (e) { if (e instanceof FetchError && tried.size === 1) throw e; return null; }
  };

  for (const g of feedGuesses(start.href)) {
    const r = await attempt(g);
    if (r?.feed) return r;
  }
  const first = await attempt(start.href);
  if (first?.feed) return first;
  if (first?.html) {
    const links = first.html.match(/<link\b[^>]*>/gi) || [];
    for (const l of links) {
      const type = (attr(l, 'type') || '').toLowerCase();
      if (/alternate/i.test(attr(l, 'rel') || '') && /(rss|atom)\+xml|application\/feed\+json|text\/xml/.test(type)) {
        const href = safeUrl(attr(l, 'href') || '', first.url);
        if (href) { const r = await attempt(href); if (r?.feed) return r; }
      }
    }
  }
  const origin = new URL(first?.url || start.href).origin;
  for (const p of ['/feed', '/rss', '/feed.xml', '/rss.xml', '/atom.xml', '/index.xml', '/feed/']) {
    const r = await attempt(origin + p);
    if (r?.feed) return r;
  }
  throw new FetchError("Couldn't find a feed there. Try the site's home page or its RSS link.");
}

export async function pageTitle(url, fetcher = safeFetch) {
  try {
    const r = await fetcher(url, { maxBytes: 512 * 1024, timeoutMs: 6000 });
    const og = r.body.match(/<meta[^>]+property=["']og:title["'][^>]*>/i);
    const t = (og && attr(og[0], 'content')) || tag(r.body, ['title']);
    return toText(t || '', 200) || new URL(url).hostname;
  } catch { return new URL(url).hostname; }
}

/** One tap, nothing pre-selected: established outlets that publish open feeds. */
export const SUGGESTED = [
  { title: 'BBC News', url: 'https://feeds.bbci.co.uk/news/rss.xml', blurb: 'World and UK headlines' },
  { title: 'NPR News', url: 'https://feeds.npr.org/1001/rss.xml', blurb: 'US public radio news' },
  { title: 'The Guardian: World', url: 'https://www.theguardian.com/world/rss', blurb: 'International news' },
  { title: 'AP News: Top stories', url: 'https://apnews.com/index.rss', blurb: 'Wire service headlines' },
  { title: 'The Conversation', url: 'https://theconversation.com/us/articles.atom', blurb: 'Academics explaining research' },
  { title: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', blurb: 'Technology and science' },
  { title: 'Nature News', url: 'https://www.nature.com/nature.rss', blurb: 'Science research news' },
  { title: 'NASA Image of the Day', url: 'https://www.nasa.gov/feeds/iotd-feed/', blurb: 'One image a day' },
];
