import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { open, tx } from './db.js';
import * as R from './rules.js';
import * as A from './auth.js';
import * as F from './feeds.js';
import * as I from './ideas.js';
import * as T from './today.js';
import * as Apps from './apps.js';
import { createInstagram, normalizeKey, normalizeUsername, IgError, fromImgId } from './instagram.js';
import { parseHandle, platformName, PLATFORM_NAMES } from './platforms.js';

const DAY = 86400_000;
const SESSION_DAYS = 90;
const MAX_PHOTOS = 10;
const MAX_SOURCES = 12;
const PER_SOURCE = 5;

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const bad = (m, extra) => new HttpError(400, m, extra);

// ---------- JPEG handling (server-side guarantee that no EXIF/GPS is stored) ----------

export function inspectJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw bad('Photos must be JPEG.');
  const keep = [buf.subarray(0, 2)];
  let i = 2, width = 0, height = 0;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) throw bad('That photo looks damaged.');
    const marker = buf[i + 1];
    if (marker === 0xd9) { keep.push(buf.subarray(i)); break; }
    if (marker === 0xda) { keep.push(buf.subarray(i)); break; } // start of scan: rest is image data
    if (marker >= 0xd0 && marker <= 0xd7 || marker === 0x01) { keep.push(buf.subarray(i, i + 2)); i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) throw bad('That photo looks damaged.');
    const seg = buf.subarray(i, i + 2 + len);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      height = buf.readUInt16BE(i + 5); width = buf.readUInt16BE(i + 7);
    }
    // Drop APP1 (EXIF/XMP incl. GPS), APP13 (IPTC) and comments; keep JFIF, ICC, Adobe.
    if (!(marker === 0xe1 || marker === 0xed || marker === 0xfe)) keep.push(seg);
    i += 2 + len;
  }
  if (!width || !height) throw bad('That photo looks damaged.');
  return { clean: Buffer.concat(keep), width, height };
}

// ---------- app ----------

export function createApp({ dataDir, now = () => new Date(), allowPrivateFetch = false, openSignup = false, downloadURL = null, log = console.log,
  weatherBase = 'https://api.open-meteo.com', geoBase = 'https://geocoding-api.open-meteo.com', instantDelivery = false, instagram = {} } = {}) {
  const db = open(dataDir);
  const ig = createInstagram({ db, config: instagram, ms: () => now().getTime(), fetcher: (u, o) => F.safeFetch(u, { ...o, allowPrivate: allowPrivateFetch }) });
  const igCache = path.join(dataDir, 'igcache');
  // Test mode: no deliveries. Friends' posts and Outside items show as soon as they exist.
  const RD = instantDelivery ? { lastDelivery: (n) => new Date(n.getTime() + 1), nextDelivery: () => null } : R;
  const photoDir = path.join(dataDir, 'photos');
  const publicDir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const limiter = new A.RateLimiter();
  const stmts = new Map();
  const q = (sql) => { let s = stmts.get(sql); if (!s) { s = db.prepare(sql); stmts.set(sql, s); } return s; };
  const ms = () => now().getTime();
  const fetcher = (u, o) => F.safeFetch(u, { ...o, allowPrivate: allowPrivateFetch });

  // ---------- users & settings ----------

  function settingsOf(u) {
    const { settings, pending } = R.effectiveSettings(JSON.parse(u.settings), JSON.parse(u.pending), now(), u.tz);
    const storedPending = JSON.parse(u.pending);
    if (Object.keys(pending).length !== Object.keys(storedPending).length) {
      const stored = { ...JSON.parse(u.settings) };
      for (const k of Object.keys(storedPending)) if (!pending[k]) stored[k] = storedPending[k].value;
      q('UPDATE users SET settings = ?, pending = ? WHERE id = ?').run(JSON.stringify(stored), JSON.stringify(pending), u.id);
      u.settings = JSON.stringify(stored); u.pending = JSON.stringify(pending);
    }
    return { settings, pending };
  }

  const userById = (id) => q('SELECT * FROM users WHERE id = ?').get(id);
  const isFriend = (a, b) => a === b || !!q('SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?').get(a, b); // same circle
  const blockedEither = (a, b) => a !== b && !!q('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').get(a, b, b, a);
  const followsActive = (a, b) => !!q("SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ? AND status = 'active'").get(a, b);
  const CIRCLE_MAX = 150; // about as many relationships as people can really keep up
  const circleSize = (uid) => q('SELECT COUNT(*) AS n FROM friendships WHERE user_id = ?').get(uid).n;
  /** How `viewer` is connected to `other`. */
  function relation(viewer, other) {
    if (viewer === other) return 'self';
    if (isFriend(viewer, other)) return 'circle';
    const f = q('SELECT status FROM follows WHERE follower_id = ? AND followee_id = ?').get(viewer, other);
    return f ? (f.status === 'active' ? 'following' : 'requested') : 'none';
  }
  // A per-server secret for signing in-person circle codes.
  const secret = (() => {
    const r = q("SELECT v FROM kv WHERE k = 'secret'").get();
    if (r) return r.v;
    const v = crypto.randomBytes(32).toString('hex');
    q("INSERT INTO kv (k, v) VALUES ('secret', ?)").run(v);
    return v;
  })();
  const inCircle = (circleId, uid) => !!q('SELECT 1 FROM circles c WHERE c.id = ? AND (c.owner_id = ? OR EXISTS (SELECT 1 FROM circle_members m WHERE m.circle_id = c.id AND m.user_id = ?))').get(circleId, uid, uid);

  function canSee(uid, p) {
    if (!p) return false;
    if (p.user_id === uid) return true;
    if (p.archived_at) return false; // archived: only the poster sees it
    if (blockedEither(uid, p.user_id)) return false;
    if (p.album_circle_id) return inCircle(p.album_circle_id, uid);
    if (isFriend(uid, p.user_id)) {
      if (p.circle_id) return !!q('SELECT 1 FROM circle_members WHERE circle_id = ? AND user_id = ?').get(p.circle_id, uid);
      return true;
    }
    return !p.circle_id && p.audience === 'followers' && followsActive(uid, p.user_id);
  }
  /** Comments belong to the circle: the poster and people in the poster's circle. */
  const canComment = (uid, p) => canSee(uid, p) && !p.album_circle_id && (p.user_id === uid || isFriend(uid, p.user_id));

  const VISIBLE_SQL = `(p.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM blocks bl WHERE (bl.blocker_id = $me AND bl.blocked_id = p.user_id) OR (bl.blocker_id = p.user_id AND bl.blocked_id = $me)) AND (
    (p.album_circle_id IS NULL AND EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = $me AND f.friend_id = p.user_id)
      AND (p.circle_id IS NULL OR EXISTS (SELECT 1 FROM circle_members cm WHERE cm.circle_id = p.circle_id AND cm.user_id = $me)))
    OR (p.album_circle_id IS NULL AND p.circle_id IS NULL AND p.audience = 'followers'
      AND EXISTS (SELECT 1 FROM follows fo WHERE fo.follower_id = $me AND fo.followee_id = p.user_id AND fo.status = 'active'))
    OR (p.album_circle_id IS NOT NULL AND (
      EXISTS (SELECT 1 FROM circle_members cm WHERE cm.circle_id = p.album_circle_id AND cm.user_id = $me)
      OR EXISTS (SELECT 1 FROM circles c WHERE c.id = p.album_circle_id AND c.owner_id = $me)))
  ))`;

  function userDTO(u, viewerId) {
    return {
      id: u.id, username: u.username, displayName: u.display_name, bio: u.bio,
      avatar: u.avatar_photo ? `/photos/${u.avatar_photo}` : null,
      birthday: viewerId && (viewerId === u.id || isFriend(viewerId, u.id)) ? u.birthday : undefined,
    };
  }

  function postDTO(p, viewerId) {
    const author = userById(p.user_id);
    const photos = q('SELECT id, width, height, alt FROM photos WHERE post_id = ? ORDER BY idx').all(p.id)
      .map((ph) => ({ id: ph.id, url: `/photos/${ph.id}`, width: ph.width, height: ph.height, alt: ph.alt }));
    const dto = {
      id: p.id, author: userDTO(author, viewerId), caption: p.caption, location: p.location, photos,
      createdAt: p.created_at, takenAt: p.taken_at, imported: !!p.imported,
      likedByMe: !!q('SELECT 1 FROM likes WHERE post_id = ? AND user_id = ?').get(p.id, viewerId),
      mine: p.user_id === viewerId,
      instead: p.instead_text || null,
      fromCircle: p.user_id !== viewerId && isFriend(viewerId, p.user_id),
      canComment: canComment(viewerId, p),
      kind: p.kind || 'photo',
      // Tags show once the tagged person says yes; the poster also sees who hasn't answered.
      tags: q(`SELECT u.username, u.display_name AS displayName, t.status FROM post_tags t JOIN users u ON u.id = t.user_id WHERE t.post_id = ? ${p.user_id === viewerId ? "AND t.status != 'hidden'" : "AND t.status = 'shown'"} ORDER BY u.display_name`).all(p.id)
        .map((t) => ({ username: t.username, displayName: t.displayName, ...(p.user_id === viewerId ? { pending: t.status === 'pending' } : {}) })),
      keptByMe: !!q('SELECT 1 FROM keeps WHERE user_id = ? AND post_id = ?').get(viewerId, p.id),
      canKeep: p.user_id !== viewerId && isFriend(viewerId, p.user_id),
    };
    if (dto.canComment) dto.hasComments = !!q('SELECT 1 FROM comments c WHERE c.post_id = ? AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = c.user_id) OR (b.blocker_id = c.user_id AND b.blocked_id = ?))').get(p.id, viewerId, viewerId);
    if (p.album_circle_id) dto.album = q('SELECT album_title FROM circles WHERE id = ?').get(p.album_circle_id)?.album_title;
    if (p.user_id === viewerId) {
      // Only the poster sees who liked, never a count shown to anyone else.
      dto.likers = q('SELECT u.username, u.display_name AS displayName FROM likes l JOIN users u ON u.id = l.user_id WHERE l.post_id = ? ORDER BY l.created_at').all(p.id);
      if (p.circle_id) dto.circle = q('SELECT name FROM circles WHERE id = ?').get(p.circle_id)?.name;
      dto.audience = p.circle_id ? 'group' : p.audience;
      dto.archived = !!p.archived_at;
    }
    return dto;
  }

  // ---------- daily counters ----------

  const today = (u) => R.today(now(), u.tz);
  const viewsToday = (u) => q('SELECT COUNT(*) AS n FROM views WHERE user_id = ? AND day = ?').get(u.id, today(u)).n
    + q("SELECT COUNT(*) AS n FROM cards_seen WHERE user_id = ? AND day = ? AND kind = 'memory'").get(u.id, today(u)).n;
  const presence = (u, area) => q('SELECT seconds FROM presence WHERE user_id = ? AND day = ? AND area = ?').get(u.id, today(u), area)?.seconds ?? 0;

  function recordView(u, postId) {
    if (q('SELECT 1 FROM views WHERE user_id = ? AND post_id = ?').get(u.id, postId)) return { counted: false };
    q('INSERT INTO views (user_id, post_id, day, created_at) VALUES (?, ?, ?, ?)').run(u.id, postId, today(u), ms());
    return { counted: true };
  }

  // ---------- the feed ----------

  function unseenDelivered(u, s, limit = 1000) {
    const t = ms();
    const ld = RD.lastDelivery(now(), u.tz, s.deliveries).getTime();
    return q(`SELECT p.* FROM posts p
      WHERE p.imported = 0 AND p.user_id != $me AND p.created_at < $ld AND p.created_at >= $since
        AND NOT EXISTS (SELECT 1 FROM views v WHERE v.user_id = $me AND v.post_id = p.id)
        AND ${VISIBLE_SQL}
      ORDER BY p.created_at DESC LIMIT $lim`).all({ me: u.id, ld, since: t - R.FEED_WINDOW_MS, lim: limit });
  }

  /** Someone you just followed: their latest post comes at the top of your next delivery, even if it's older. */
  function newFollowLatest(u, ld) {
    return q(`SELECT p.* FROM follows f JOIN posts p ON p.user_id = f.followee_id
      WHERE f.follower_id = $me AND f.status = 'active' AND f.created_at >= $since
        AND p.imported = 0 AND p.album_circle_id IS NULL AND p.circle_id IS NULL AND p.audience = 'followers' AND p.created_at < $ld
        AND p.id = (SELECT MAX(p2.id) FROM posts p2 WHERE p2.user_id = f.followee_id AND p2.imported = 0 AND p2.album_circle_id IS NULL
                    AND p2.circle_id IS NULL AND p2.audience = 'followers' AND p2.created_at < $ld)
        AND NOT EXISTS (SELECT 1 FROM views v WHERE v.user_id = $me AND v.post_id = p.id)
        AND ${VISIBLE_SQL}
      ORDER BY f.created_at DESC LIMIT 20`).all({ me: u.id, ld, since: ms() - R.FEED_WINDOW_MS });
  }

  function sessionSummary(u, row) {
    if (!row) return null;
    const end = row.ended_at ?? row.last_seen_at;
    const v = q(`SELECT COUNT(*) AS n, COUNT(DISTINCT p.user_id) AS people FROM views v JOIN posts p ON p.id = v.post_id
      WHERE v.user_id = ? AND v.created_at >= ? AND v.created_at <= ?`).get(u.id, row.started_at, end + 1000);
    return { posts: v.n, people: v.people, minutes: Math.max(1, Math.round((end - row.started_at) / 60_000)) };
  }

  function feed(u) {
    const { settings: s } = settingsOf(u);
    const n = now();
    const t = ms();
    const nd = RD.nextDelivery(n, u.tz, s.deliveries);
    const ld = RD.lastDelivery(n, u.tz, s.deliveries).getTime();
    const base = {
      nextDelivery: nd?.toISOString(), testMode: instantDelivery || undefined, lastDelivery: new Date(ld).toISOString(),
      timeToday: presence(u, 'app'), macReaches: q('SELECT reaches FROM mac_days WHERE user_id = ? AND date = ?').get(u.id, today(u))?.reaches ?? null,
    };
    if (R.isBedtime(n, u.tz, s.bedtime)) return { ...base, state: 'bedtime', until: R.bedtimeEnds(n, u.tz, s.bedtime).toISOString(), items: [] };

    // One session per delivery. Test mode never locks.
    if (!instantDelivery) {
      const row = q('SELECT * FROM feed_sessions WHERE user_id = ? AND delivery_at = ?').get(u.id, ld);
      const st = R.sessionState(row, t);
      if (st === 'ended') {
        if (row.ended_at == null) { row.ended_at = row.last_seen_at + R.SESSION_GRACE_MS; q('UPDATE feed_sessions SET ended_at = ? WHERE user_id = ? AND delivery_at = ?').run(row.ended_at, u.id, ld); }
        return { ...base, state: 'waiting', items: [], summary: sessionSummary(u, row) };
      }
      if (st === 'new') q('INSERT INTO feed_sessions (user_id, delivery_at, started_at, last_seen_at) VALUES (?, ?, ?, ?)').run(u.id, ld, t, t);
      else q('UPDATE feed_sessions SET last_seen_at = ? WHERE user_id = ? AND delivery_at = ?').run(t, u.id, ld);
    }

    const items = [];
    const day = today(u);
    const md = R.local(n, u.tz).md;
    // Birthdays open the delivery: a nudge toward a real conversation.
    for (const f of q('SELECT u.* FROM friendships fr JOIN users u ON u.id = fr.friend_id WHERE fr.user_id = ? AND u.birthday = ?').all(u.id, md)) {
      if (!q("SELECT 1 FROM cards_seen WHERE user_id = ? AND kind = 'birthday' AND ref = ? AND day = ?").get(u.id, String(f.id), day)) {
        items.push({ kind: 'birthday', ref: String(f.id), user: userDTO(f, u.id) });
      }
    }
    // Newest first: everyone you follow and your circle, in the order they posted. No ranking.
    const seen = new Set();
    for (const p of newFollowLatest(u, ld)) { seen.add(p.id); items.push({ kind: 'post', post: postDTO(p, u.id), label: 'New to you' }); }
    const stream = unseenDelivered(u, s).filter((p) => !seen.has(p.id)).map((p) => ({ at: p.created_at, item: { kind: 'post', post: postDTO(p, u.id) } }));
    // Public Instagram accounts you follow, in the same delivery and the same order: by time, nothing ranked.
    const cut = instantDelivery ? ms() + 1 : ld;
    const igNew = q(`SELECT m.* FROM ig_follows f JOIN ig_media m ON m.username = f.username
      WHERE f.user_id = $me AND f.created_at >= $since AND m.posted_at < $cut
        AND m.posted_at = (SELECT MAX(m2.posted_at) FROM ig_media m2 WHERE m2.username = f.username AND m2.posted_at < $cut)
        AND NOT EXISTS (SELECT 1 FROM ig_seen s WHERE s.user_id = $me AND s.media_id = m.id)`).all({ me: u.id, since: ms() - R.FEED_WINDOW_MS, cut });
    const igSeenNow = new Set();
    for (const m of igNew) { igSeenNow.add(m.id); items.push({ kind: 'ig', ig: { ...ig.mediaDTO(m), account: ig.account(m.username) }, label: 'New to you' }); }
    for (const m of q(`SELECT m.* FROM ig_follows f JOIN ig_media m ON m.username = f.username
      WHERE f.user_id = $me AND m.posted_at < $cut AND m.posted_at >= $since AND m.posted_at >= f.created_at
        AND NOT EXISTS (SELECT 1 FROM ig_seen s WHERE s.user_id = $me AND s.media_id = m.id)
      ORDER BY m.posted_at DESC LIMIT 200`).all({ me: u.id, cut, since: ms() - R.FEED_WINDOW_MS })) {
      if (!igSeenNow.has(m.id)) stream.push({ at: m.posted_at, item: { kind: 'ig', ig: { ...ig.mediaDTO(m), account: ig.account(m.username) } } });
    }
    // Your circle comes in full. Everyone else you follow: only their latest new post per delivery.
    // At most DELIVERY_CAP posts in all (circle first, then newest), so following more never means scrolling more.
    const circleIds = new Set(q('SELECT friend_id FROM friendships WHERE user_id = ?').all(u.id).map((r) => r.friend_id));
    stream.sort((a, b) => b.at - a.at);
    const seenAuthor = new Set(items.flatMap((i) => i.kind === 'post' && !circleIds.has(i.post.author.id) ? [`u:${i.post.author.id}`] : i.kind === 'ig' ? [`ig:${i.ig.username}`] : []));
    const kept = [];
    for (const x of stream) {
      const it = x.item;
      const inCircle = it.kind === 'post' && circleIds.has(it.post.author.id);
      const key = it.kind === 'ig' ? `ig:${it.ig.username}` : `u:${it.post.author.id}`;
      if (!inCircle) { if (seenAuthor.has(key)) continue; seenAuthor.add(key); }
      kept.push({ ...x, inCircle });
    }
    const room = Math.max(0, R.DELIVERY_CAP - items.filter((i) => i.post || i.ig).length);
    const chosen = new Set([...kept.filter((x) => x.inCircle), ...kept.filter((x) => !x.inCircle)].slice(0, room));
    for (const x of kept) if (chosen.has(x)) items.push(x.item);

    // Sunday evening: up to 9 posts from your circle this week that you missed.
    const loc = R.local(n, u.tz);
    if (loc.weekday === 0 && loc.minutes >= 18 * 60) {
      const recap = q(`SELECT p.* FROM posts p
        WHERE p.imported = 0 AND p.user_id != $me AND p.created_at < $from AND p.created_at >= $weekAgo
          AND EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = $me AND f.friend_id = p.user_id)
          AND NOT EXISTS (SELECT 1 FROM views v WHERE v.user_id = $me AND v.post_id = p.id)
          AND ${VISIBLE_SQL}
        ORDER BY p.created_at DESC LIMIT 9`).all({ me: u.id, from: ms() - R.FEED_WINDOW_MS, weekAgo: ms() - 7 * DAY });
      for (const p of recap) items.push({ kind: 'recap', post: postDTO(p, u.id) });
    }

    // One Memory at the end, at most once a day.
    if (!q("SELECT 1 FROM cards_seen WHERE user_id = ? AND kind = 'memory' AND day = ?").get(u.id, day)) {
      const mine = q('SELECT * FROM posts WHERE user_id = ? AND album_circle_id IS NULL ORDER BY COALESCE(taken_at, created_at) DESC').all(u.id);
      const thisYear = loc.y;
      const mem = mine.find((p) => {
        const l = R.local(new Date(p.taken_at ?? p.created_at), u.tz);
        return l.md === md && l.y < thisYear;
      });
      if (mem) items.push({ kind: 'memory', ref: String(mem.id), yearsAgo: thisYear - R.local(new Date(mem.taken_at ?? mem.created_at), u.tz).y, post: postDTO(mem, u.id) });
    }
    return { ...base, state: items.some((i) => i.kind !== 'birthday') ? 'ok' : 'caughtup', items };
  }

  /** "I'm done": spend this delivery now. */
  function endSession(u) {
    const { settings: s } = settingsOf(u);
    const ld = RD.lastDelivery(now(), u.tz, s.deliveries).getTime();
    const row = q('SELECT * FROM feed_sessions WHERE user_id = ? AND delivery_at = ?').get(u.id, ld);
    if (!row) return null;
    if (row.ended_at == null && !instantDelivery) {
      row.ended_at = ms();
      q('UPDATE feed_sessions SET ended_at = ?, last_seen_at = ? WHERE user_id = ? AND delivery_at = ?').run(row.ended_at, row.ended_at, u.id, ld);
    }
    return sessionSummary(u, { ...row, ended_at: row.ended_at ?? ms() });
  }

  // ---------- Outside ----------

  function outside(u) {
    const { settings: s } = settingsOf(u);
    const n = now();
    const used = presence(u, 'outside');
    const base = { limitSec: s.outsideMinutes * 60, usedSec: used, nextDelivery: RD.nextDelivery(n, u.tz, s.deliveries)?.toISOString() };
    if (R.isBedtime(n, u.tz, s.bedtime)) return { ...base, state: 'bedtime' };
    if (s.outsideMinutes === 0) return { ...base, state: 'off' };
    // Friends first, but only while this delivery is still open to you: once it's spent, nothing's waiting.
    const ldNow = RD.lastDelivery(now(), u.tz, s.deliveries).getTime();
    const spent = !instantDelivery && R.sessionState(q('SELECT * FROM feed_sessions WHERE user_id = ? AND delivery_at = ?').get(u.id, ldNow), ms()) === 'ended';
    const friendsLeft = spent ? 0 : unseenDelivered(u, s, 50).length;
    if (friendsLeft > 0) return { ...base, state: 'friends-first', friendsLeft };
    if (used >= s.outsideMinutes * 60) return { ...base, state: 'timeup' };
    const ld = RD.lastDelivery(n, u.tz, s.deliveries).getTime();
    const sources = q('SELECT s.* FROM user_sources us JOIN sources s ON s.id = us.source_id WHERE us.user_id = ? ORDER BY s.title').all(u.id);
    const groups = sources.map((src) => ({
      source: { id: src.id, title: src.title, siteUrl: src.site_url },
      items: q(`SELECT i.id, i.title, i.link, i.summary, i.published_at AS publishedAt FROM source_items i
        WHERE i.source_id = ? AND i.fetched_at < ? AND COALESCE(i.published_at, i.fetched_at) >= ?
          AND NOT EXISTS (SELECT 1 FROM item_seen s WHERE s.user_id = ? AND s.item_id = i.id)
        ORDER BY COALESCE(i.published_at, i.fetched_at) DESC LIMIT ?`).all(src.id, ld, ms() - R.FEED_WINDOW_MS, u.id, PER_SOURCE),
    })).filter((g) => g.items.length);
    const saved = q('SELECT id, url, title, note, saved_at AS savedAt FROM saved_links WHERE user_id = ? AND read_at IS NULL ORDER BY saved_at DESC LIMIT 20').all(u.id);
    return { ...base, state: groups.length || saved.length ? 'ok' : 'empty', groups, saved, sourceCount: sources.length };
  }

  async function refreshSource(src) {
    try {
      const r = await fetcher(src.feed_url);
      const feed = F.parseFeed(r.body, r.url);
      const ins = q('INSERT OR IGNORE INTO source_items (source_id, guid, title, link, summary, published_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      const t = ms();
      for (const it of feed.items) ins.run(src.id, it.guid, it.title, it.link, it.summary, it.published, t);
      q('UPDATE sources SET last_fetch = ?, last_error = NULL WHERE id = ?').run(t, src.id);
    } catch (e) {
      q('UPDATE sources SET last_fetch = ?, last_error = ? WHERE id = ?').run(ms(), String(e.message).slice(0, 200), src.id);
    }
  }

  async function fetchAllSources() {
    const all = q('SELECT s.* FROM sources s WHERE EXISTS (SELECT 1 FROM user_sources us WHERE us.source_id = s.id)').all();
    for (const s of all) await refreshSource(s);
    // Keep the table small: items older than 14 days are never shown.
    q('DELETE FROM source_items WHERE fetched_at < ?').run(ms() - 14 * DAY);
  }

  // ---------- auth plumbing ----------

  function sessionUser(req) {
    const tok = A.parseCookies(req.headers.cookie).finite_session;
    if (!tok) return null;
    const s = q('SELECT * FROM sessions WHERE token_hash = ?').get(A.sha256(tok));
    if (!s || s.expires_at < Date.now()) return null;
    return userById(s.user_id);
  }

  function deviceFromBearer(req, kinds) {
    const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/);
    if (!m) return null;
    const d = q('SELECT * FROM devices WHERE token_hash = ?').get(A.sha256(m[1].trim()));
    if (!d || !kinds.includes(d.kind)) return null;
    q('UPDATE devices SET last_seen = ? WHERE id = ?').run(ms(), d.id);
    return d;
  }

  function startSession(res, req, userId) {
    const tok = A.token();
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(A.sha256(tok), userId, Date.now() + SESSION_DAYS * DAY);
    const secure = isHttps(req) ? '; Secure' : '';
    res.setHeader('Set-Cookie', `finite_session=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
  }

  const isHttps = (req) => req.socket.encrypted || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  const origin = (req) => `${isHttps(req) ? 'https' : 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const ip = (req) => String(req.headers['fly-client-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  function rate(req, key, max, windowMs) {
    if (!limiter.allow(`${key}:${ip(req)}`, max, windowMs)) throw new HttpError(429, 'Too many tries. Take a breath and try again in a few minutes.');
  }

  // ---------- bodies ----------

  async function readBody(req, max) {
    const chunks = []; let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > max) throw new HttpError(413, 'That is too large.');
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  }
  async function json(req) {
    const b = await readBody(req, 256 * 1024);
    if (!b.length) return {};
    try { const v = JSON.parse(b.toString('utf8')); return v && typeof v === 'object' ? v : {}; }
    catch { throw bad('Malformed request.'); }
  }
  const str = (v, max, name) => {
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string') throw bad(`${name} must be text.`);
    const t = v.trim();
    if (t.length > max) throw bad(`${name} is too long (max ${max}).`);
    return t;
  };

  // ---------- account ----------

  const USERNAME = /^[a-z0-9_.]{2,24}$/i;

  function validInvite(code) {
    const inv = q('SELECT * FROM invites WHERE code = ?').get(String(code || '').toUpperCase());
    if (!inv || inv.used_by || inv.expires_at < ms()) return null;
    return inv;
  }

  function createPhotoFromUpload(ownerId, buf) {
    const { clean, width, height } = inspectJpeg(buf);
    const id = A.token(18);
    fs.writeFileSync(path.join(photoDir, `${id}.jpg`), clean);
    q('INSERT INTO photos (id, owner_id, width, height, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, ownerId, width, height, clean.length, ms());
    return { id, width, height };
  }

  function attachPhotos(u, postId, list) {
    if (!Array.isArray(list) || list.length < 1) throw bad('Add at least one photo.');
    if (list.length > MAX_PHOTOS) throw bad(`Up to ${MAX_PHOTOS} photos per post.`);
    list.forEach((ph, i) => {
      const row = q('SELECT * FROM photos WHERE id = ? AND owner_id = ? AND post_id IS NULL').get(String(ph.uploadId || ''), u.id);
      if (!row) throw bad('A photo upload expired. Please add it again.');
      q('UPDATE photos SET post_id = ?, idx = ?, alt = ? WHERE id = ?').run(postId, i, str(ph.alt, 300, 'Alt text'), row.id);
    });
  }

  // ---------- routes ----------

  const routes = [];
  const route = (method, pattern, opts, fn) => {
    if (typeof opts === 'function') { fn = opts; opts = {}; }
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, fn, auth: opts.auth ?? 'session' });
  };


  // ---------- friend requests (open sign-up) ----------

  /** Put two people in each other's circle. Only called from in-person codes and confirmed personal invites. */
  function befriend(a, b) {
    if (a === b) throw bad('That’s you.');
    if (blockedEither(a, b)) throw new HttpError(404, 'Not found.');
    if (isFriend(a, b)) return;
    if (circleSize(a) >= CIRCLE_MAX || circleSize(b) >= CIRCLE_MAX) throw new HttpError(409, 'That circle is full. 150 is a lot of people who know you.');
    q('INSERT OR IGNORE INTO friendships VALUES (?, ?, ?)').run(a, b, ms());
    q('INSERT OR IGNORE INTO friendships VALUES (?, ?, ?)').run(b, a, ms());
    q('DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').run(a, b, b, a);
    q('DELETE FROM circle_requests WHERE (inviter_id = ? AND joiner_id = ?) OR (inviter_id = ? AND joiner_id = ?)').run(a, b, b, a);
  }

  // ---------- Instead: things to do besides scrolling ----------

  const MAX_MINE = 8;
  const MAX_SHUFFLES = 3;
  const doneDTO = (d) => ({ id: d.id, ideaId: d.idea_id, text: d.text, kind: d.kind, minutes: d.minutes, at: d.created_at, hasPhoto: !!d.post_id });

  function weekDays(u) {
    const out = [];
    for (let i = 6; i >= 0; i--) out.push(R.today(new Date(ms() - i * DAY), u.tz));
    return out;
  }

  function insteadStats(u) {
    const days = weekDays(u);
    const done = q('SELECT local_day AS day, COUNT(*) AS n, SUM(minutes) AS m FROM instead_done WHERE user_id = ? AND local_day >= ? GROUP BY local_day').all(u.id, days[0]);
    const mac = q('SELECT date, reaches, interval_sec AS intervalSec FROM mac_days WHERE user_id = ? AND date >= ?').all(u.id, days[0]);
    const macLinked = !!q("SELECT 1 FROM devices WHERE user_id = ? AND kind = 'mac'").get(u.id);
    const by = (rows, k) => Object.fromEntries(rows.map((r) => [r[k], r]));
    const d = by(done, 'day'), m = by(mac, 'date');
    const week = days.map((day) => ({ day, done: d[day]?.n || 0, minutes: d[day]?.m || 0, reaches: m[day]?.reaches ?? null, intervalSec: m[day]?.intervalSec ?? null }));
    const t = week.at(-1);
    return {
      macLinked,
      today: { done: t.done, minutes: t.minutes, reaches: t.reaches, intervalSec: t.intervalSec },
      week,
      totals: { done: week.reduce((a, x) => a + x.done, 0), minutes: week.reduce((a, x) => a + x.minutes, 0), reaches: macLinked ? week.reduce((a, x) => a + (x.reaches || 0), 0) : null },
      allTime: q('SELECT COUNT(*) AS n, COALESCE(SUM(minutes), 0) AS m FROM instead_done WHERE user_id = ?').get(u.id),
    };
  }

  /** Your week, for your eyes only: time here, deliveries read, things done instead, days you posted. */
  function weekFor(u) {
    const days = weekDays(u);
    const by = (rows) => Object.fromEntries(rows.map((r) => [r.day, r]));
    const app = by(q("SELECT day, seconds FROM presence WHERE user_id = ? AND area = 'app' AND day >= ?").all(u.id, days[0]));
    const done = by(q('SELECT local_day AS day, COUNT(*) AS n FROM instead_done WHERE user_id = ? AND local_day >= ? GROUP BY local_day').all(u.id, days[0]));
    const posted = by(q('SELECT local_day AS day, COUNT(*) AS n FROM posts WHERE user_id = ? AND imported = 0 AND album_circle_id IS NULL AND local_day >= ? GROUP BY local_day').all(u.id, days[0]));
    const sessions = {};
    for (const r of q('SELECT delivery_at FROM feed_sessions WHERE user_id = ? AND delivery_at >= ?').all(u.id, ms() - 8 * DAY)) {
      const d = R.today(new Date(r.delivery_at), u.tz); sessions[d] = (sessions[d] || 0) + 1;
    }
    const week = days.map((day) => ({ day, minutes: Math.round((app[day]?.seconds || 0) / 60), deliveries: sessions[day] || 0, done: done[day]?.n || 0, posted: !!posted[day] }));
    const sum = (k) => week.reduce((a, x) => a + (typeof x[k] === 'boolean' ? (x[k] ? 1 : 0) : x[k]), 0);
    return { week, totals: { minutes: sum('minutes'), deliveries: sum('deliveries'), done: sum('done'), postedDays: sum('posted') },
      avgPerDay: Math.round(sum('minutes') / 7) };
  }

  function plansFor(u) {
    const since = ms() - 3 * 3600_000;
    const rows = q(`SELECT p.* FROM plans p WHERE p.starts_at >= ? AND (p.user_id = ? OR EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = ? AND f.friend_id = p.user_id))
                    ORDER BY p.starts_at LIMIT 20`).all(since, u.id, u.id);
    return rows.map((p) => {
      const joins = q('SELECT u.* FROM plan_joins j JOIN users u ON u.id = j.user_id WHERE j.plan_id = ? ORDER BY j.created_at').all(p.id);
      return {
        id: p.id, text: p.text, place: p.place, startsAt: p.starts_at, author: userDTO(userById(p.user_id), u.id), mine: p.user_id === u.id,
        going: joins.map((x) => userDTO(x, u.id)), imIn: joins.some((x) => x.id === u.id),
      };
    });
  }

  const appPrefs = (u) => Object.fromEntries(q('SELECT role, app_id FROM app_prefs WHERE user_id = ?').all(u.id).map((r) => [r.role, r.app_id]));
  const isApple = (req) => /iPhone|iPad|iPod|Macintosh/.test(req?.headers?.['user-agent'] || '');

  function suggestions(u, shuffle, ctx = {}, req = null) {
    const day = today(u);
    const prefs = appPrefs(u), apple = isApple(req);
    const doneToday = q('SELECT idea_id FROM instead_done WHERE user_id = ? AND local_day = ? AND idea_id IS NOT NULL').all(u.id, day).map((r) => r.idea_id);
    return I.pick({ userId: u.id, day, hour: R.local(now(), u.tz).hh, shuffle, doneToday, ctx }).map((i) => {
      const link = Apps.ideaLink(i.id, prefs, { apple });
      const role = !link && Apps.ideaRole(i.id);
      const pick = role && !prefs[role] ? { role, roleName: Apps.ROLES.find((r) => r.id === role).name, apps: Apps.topForRole(role, { apple }) } : null;
      return { ...i, kindName: I.KINDS[i.kind], link, pick };
    });
  }

  // ---------- Today: weather, sun, calendar, headlines ----------

  const todayCache = new Map(); // key → { at, value }
  async function cached(key, ttl, fn) {
    const hit = todayCache.get(key);
    if (hit && ms() - hit.at < ttl) return hit.value;
    const value = await fn();
    todayCache.set(key, { at: ms(), value });
    if (todayCache.size > 2000) todayCache.delete(todayCache.keys().next().value);
    return value;
  }
  const getJSON = async (url) => JSON.parse((await fetcher(url, { timeoutMs: 5000, maxBytes: 1024 * 1024 })).body);
  const todayPrefs = (u) => q('SELECT * FROM today_prefs WHERE user_id = ?').get(u.id) || { unit: 'c', headlines: 1, show: 1 };

  async function weatherFor(p) {
    if (p.lat == null) return null;
    const key = `w|${p.lat.toFixed(2)}|${p.lon.toFixed(2)}|${p.unit}`;
    try { return T.summarizeWeather(await cached(key, 30 * 60_000, () => getJSON(T.forecastURL(weatherBase, p.lat, p.lon, p.unit))), ms(), p.unit); }
    catch (e) { log(`weather: ${e.message}`); return null; }
  }

  const MAX_CALENDARS = 3;
  const calendarsOf = (u) => q('SELECT idx, url FROM today_calendars WHERE user_id = ? ORDER BY idx').all(u.id);
  const hostOf = (link) => { try { return new URL(link).hostname; } catch { return ''; } };
  const readICS = (u, link) => cached(`ics|${u.id}|${link}`, 15 * 60_000, async () => T.parseICS((await fetcher(link, { timeoutMs: 6000, maxBytes: 5 * 1024 * 1024 })).body));

  async function calendarFor(u, maps) {
    const day = today(u);
    const items = [];
    const reminders = [];
    const failed = [];
    const cals = calendarsOf(u);
    const parsed = await Promise.all(cals.map((c) => readICS(u, c.url).catch((e) => { log(`ics: ${e.message}`); failed.push(hostOf(c.url)); return null; })));
    for (const evs of parsed) {
      if (!evs) continue;
      for (const e of T.eventsOn(evs, day, u.tz, maps)) if (!items.some((x) => x.title === e.title && x.start === e.start)) items.push(e);
      for (const t of T.todosOn(evs, day, u.tz)) if (!reminders.includes(t)) reminders.push(t);
    }
    const pushed = q('SELECT * FROM today_pushed WHERE user_id = ? AND local_day = ?').get(u.id, day);
    if (pushed) {
      for (const ev of JSON.parse(pushed.events)) {
        const start = ev.minutes == null ? null : R.zoned(day, ev.minutes, u.tz).getTime();
        if (!items.some((x) => x.title === ev.title && x.start === start)) {
          items.push({ title: ev.title, allDay: start == null, start, end: start, ...T.eventLinks({ location: ev.location }, maps) });
        }
      }
      for (const r of JSON.parse(pushed.reminders)) if (!reminders.includes(r)) reminders.push(r);
    }
    items.sort((a, b) => (a.allDay === b.allDay ? (a.start ?? 0) - (b.start ?? 0) : a.allDay ? -1 : 1));
    const error = failed.length ? `Couldn’t read ${failed.length === cals.length && cals.length === 1 ? 'your calendar link' : failed.join(', ')} just now.` : null;
    return { items, reminders: reminders.slice(0, 8), connected: !!(cals.length || pushed), error, firstLink: cals[0]?.url ?? null, pushed: !!pushed };
  }

  function headlinesFor(u) {
    const { settings: s } = settingsOf(u);
    const ld = RD.lastDelivery(now(), u.tz, s.deliveries).getTime();
    const rows = q(`SELECT i.title, i.link, s.title AS source FROM source_items i
      JOIN user_sources us ON us.source_id = i.source_id AND us.user_id = ?
      JOIN sources s ON s.id = i.source_id
      WHERE i.fetched_at < ? AND COALESCE(i.published_at, i.fetched_at) >= ?
      ORDER BY COALESCE(i.published_at, i.fetched_at) DESC LIMIT 30`).all(u.id, ld, ms() - DAY);
    // Newest first, one per source before any source gets a second.
    const first = rows.filter((x, i) => rows.findIndex((y) => y.source === x.source) === i);
    return [...first, ...rows.filter((x) => !first.includes(x))].slice(0, 3).map((x) => ({ title: x.title, source: x.source, url: T.safeLink(x.link) }));
  }

  const linksOf = (u) => q('SELECT label, url FROM today_links WHERE user_id = ? ORDER BY idx').all(u.id);

  /** Everything the card shows, plus the context that shapes Instead ideas. */
  async function todayCard(u, req = null) {
    const p = todayPrefs(u);
    const n = now().getTime();
    const day = today(u);
    const prefs = appPrefs(u);
    const [weather, cal] = await Promise.all([weatherFor(p), calendarFor(u, prefs.maps)]);
    const sun = p.lat != null ? T.sunTimes(day, p.lat, p.lon) : null;
    const upcoming = cal.items.filter((e) => e.allDay || (e.end ?? e.start) > n);
    const nextTimed = upcoming.find((e) => !e.allDay && e.start > n);
    const hour = R.local(now(), u.tz).hh;
    const eveningStart = R.zoned(day, 17 * 60, u.tz).getTime();
    const ctx = {
      rainAt: weather?.rainAt && weather.rainAt - n <= 3 * 3600_000 ? weather.rainAt : null,
      wetNow: !!weather?.wetNow, tooCold: !!weather?.tooCold, tooHot: !!weather?.tooHot,
      sunset: sun?.sunset && sun.sunset > n && sun.sunset - n <= 3 * 3600_000 && weather && !weather.wetNow && (weather.code ?? 9) <= 2 ? sun.sunset : null,
      nextEvent: nextTimed && nextTimed.start - n <= 45 * 60_000 ? { title: nextTimed.title, at: nextTimed.start } : null,
      freeEvening: !!(cal.connected && hour >= 11 && hour < 17 && !cal.items.some((e) => !e.allDay && (e.end ?? e.start) > eveningStart)),
    };
    return {
      show: !!p.show,
      place: p.place_name || null,
      weather, sun: sun && { sunrise: sun.sunrise, sunset: sun.sunset, polar: sun.polar || null },
      events: upcoming.slice(0, 3), moreEvents: Math.max(0, upcoming.length - 3),
      reminders: cal.reminders.slice(0, 3),
      calendar: { connected: cal.connected, error: cal.error },
      headlines: p.headlines ? headlinesFor(u) : [],
      links: linksOf(u),
      quickLinks: linksOf(u).length ? [] : Apps.quickLinks({ apple: isApple(req) }),
      weatherUrl: p.lat != null ? T.weatherLink(p.place_name, p.lat, p.lon) : null,
      calendarUrl: T.calendarHome(cal.firstLink, cal.pushed, prefs.calendar),
      setUp: !!(p.place_name || cal.connected || linksOf(u).length),
      ctx,
    };
  }

  route('GET', '/api/today', async ({ req, u }) => todayCard(u, req));

  route('GET', '/api/today/settings', ({ u }) => {
    const p = todayPrefs(u);
    const pushed = q('SELECT updated_at FROM today_pushed WHERE user_id = ?').get(u.id);
    const calendars = calendarsOf(u).map((c) => ({ id: c.idx, host: hostOf(c.url) })); // hosts only: the links stay secret
    return { place: p.place_name ? { name: p.place_name, lat: p.lat, lon: p.lon } : null, unit: p.unit, headlines: !!p.headlines, show: !!p.show,
      calendarLink: calendars[0]?.host ?? null, calendars, maxCalendars: MAX_CALENDARS,
      shortcutLastSent: pushed?.updated_at ?? null, links: linksOf(u), catalog: Apps.catalog() };
  });

  route('GET', '/api/today/places', async ({ u, url }) => {
    if (!limiter.allow(`geo:${u.id}`, 60, 3600_000)) throw new HttpError(429, 'Too many searches. Try again in a bit.');
    const name = String(url.searchParams.get('q') || '').trim().slice(0, 80);
    if (name.length < 2) return { places: [] };
    try { return { places: T.places(await getJSON(T.geocodeURL(geoBase, name))) }; }
    catch { throw new HttpError(502, 'Couldn’t look that up right now.'); }
  });

  route('PUT', '/api/today/settings', async ({ req, u }) => {
    const b = await json(req);
    q('INSERT OR IGNORE INTO today_prefs (user_id) VALUES (?)').run(u.id);
    if ('place' in b) {
      if (b.place === null) q('UPDATE today_prefs SET place_name = NULL, lat = NULL, lon = NULL WHERE user_id = ?').run(u.id);
      else {
        const lat = Number(b.place?.lat), lon = Number(b.place?.lon);
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw bad('Pick a place from the list.');
        q('UPDATE today_prefs SET place_name = ?, lat = ?, lon = ? WHERE user_id = ?').run(str(b.place.name, 80, 'Place') || 'Here', lat, lon, u.id);
      }
    }
    if ('unit' in b) q('UPDATE today_prefs SET unit = ? WHERE user_id = ?').run(b.unit === 'f' ? 'f' : 'c', u.id);
    if ('headlines' in b) q('UPDATE today_prefs SET headlines = ? WHERE user_id = ?').run(b.headlines ? 1 : 0, u.id);
    if ('show' in b) q('UPDATE today_prefs SET show = ? WHERE user_id = ?').run(b.show ? 1 : 0, u.id);
    if ('removeCalendar' in b) {
      q('DELETE FROM today_calendars WHERE user_id = ? AND idx = ?').run(u.id, Number(b.removeCalendar));
      for (const k of todayCache.keys()) if (k.startsWith(`ics|${u.id}|`)) todayCache.delete(k);
    }
    if ('calendarLink' in b) {
      if (!b.calendarLink) q('DELETE FROM today_calendars WHERE user_id = ?').run(u.id);
      else {
        let link = String(b.calendarLink).trim().replace(/^webcals?:\/\//i, 'https://');
        try { link = new URL(link).href; } catch { throw bad('That doesn’t look like a link.'); }
        const have = calendarsOf(u);
        if (have.some((c) => c.url === link)) throw bad('That calendar is already connected.');
        if (have.length >= MAX_CALENDARS) throw bad(`Up to ${MAX_CALENDARS} calendars. Remove one first.`);
        let body;
        try { body = (await fetcher(link, { timeoutMs: 8000, maxBytes: 5 * 1024 * 1024 })).body; }
        catch (e) { throw bad(e instanceof F.FetchError ? e.message : 'Couldn’t open that link.'); }
        if (!/BEGIN:VCALENDAR/.test(body)) throw bad('That link isn’t a calendar. Look for the “secret address in iCal format” or an “.ics” link.');
        const events = T.parseICS(body);
        const idx = have.length ? Math.max(...have.map((c) => c.idx)) + 1 : 0;
        q('INSERT INTO today_calendars (user_id, idx, url) VALUES (?, ?, ?)').run(u.id, idx, link);
        for (const k of todayCache.keys()) if (k.startsWith(`ics|${u.id}|`)) todayCache.delete(k);
        return { ok: true, eventsToday: T.eventsOn(events, today(u), u.tz).length, todosToday: T.todosOn(events, today(u), u.tz).length };
      }
    }
    return { ok: true };
  });

  // Your links: up to 8 apps or sites, shown on the Today card. Never endless feeds.
  route('PUT', '/api/today/links', async ({ req, u }) => {
    const b = await json(req);
    if (!Array.isArray(b.items) || b.items.length > 8) throw bad('Up to 8 links.');
    const items = b.items.map((x, i) => {
      let url;
      try { url = T.checkLink(x?.url); } catch (e) { throw bad(e instanceof T.LinkError ? `${x?.label || `Link ${i + 1}`}: ${e.message}` : 'That link isn’t valid.'); }
      const label = str(x?.label, 40, 'Name') || url.replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0];
      return { label, url };
    });
    tx(db, () => {
      q('DELETE FROM today_links WHERE user_id = ?').run(u.id);
      items.forEach((x, i) => q('INSERT INTO today_links (user_id, idx, label, url) VALUES (?, ?, ?, ?)').run(u.id, i, x.label, x.url));
    });
    return { links: linksOf(u) };
  });

  // Your apps: which one you use for maps, music, books… Ideas and links open them.
  route('GET', '/api/apps', ({ req, u }) => ({
    presets: Apps.PRESETS.filter((p) => !p.apple || isApple(req)).map(({ id, name, picks }) => ({ id, name, apps: [...new Set(Object.values(picks))].map((a) => Apps.APP[a].name) })),
    roles: Apps.ROLES.map((r) => ({ ...r, apps: Apps.forRole(r.id).map(({ id, name, apple }) => ({ id, name, ...(apple ? { apple } : {}) })) })),
    chosen: appPrefs(u),
  }));
  route('POST', '/api/apps/preset', async ({ req, u }) => {
    const b = await json(req);
    const p = Apps.PRESETS.find((x) => x.id === b.preset);
    if (!p) throw bad('Unknown setup.');
    const set = q('INSERT INTO app_prefs (user_id, role, app_id) VALUES (?, ?, ?) ON CONFLICT (user_id, role) DO UPDATE SET app_id = excluded.app_id');
    tx(db, () => { for (const [role, app] of Object.entries(p.picks)) set.run(u.id, role, app); });
    return { chosen: appPrefs(u) };
  });

  route('PUT', '/api/apps', async ({ req, u }) => {
    const b = await json(req);
    const role = String(b.role || '');
    if (!Apps.ROLES.some((r) => r.id === role)) throw bad('Unknown kind of app.');
    if (!b.app) q('DELETE FROM app_prefs WHERE user_id = ? AND role = ?').run(u.id, role);
    else {
      if (!Apps.fits(role, String(b.app))) throw bad('That app doesn’t do that.');
      q('INSERT INTO app_prefs (user_id, role, app_id) VALUES (?, ?, ?) ON CONFLICT (user_id, role) DO UPDATE SET app_id = excluded.app_id').run(u.id, role, String(b.app));
    }
    return { chosen: appPrefs(u) };
  });

  // The iPhone Shortcut sends today's events and reminders. They're only shown today.
  route('POST', '/api/today/push', { auth: 'share-or-session' }, async ({ req, u }) => {
    if (!limiter.allow(`push:${u.id}`, 60, 3600_000)) throw new HttpError(429, 'Too many updates. Try again in a bit.');
    const b = await json(req);
    const events = T.parseLines(b.events ?? '', 30, u.tz);
    const reminders = T.parseLines(b.reminders ?? '', 20, u.tz).map((r) => r.title);
    q(`INSERT INTO today_pushed (user_id, local_day, events, reminders, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET local_day = excluded.local_day, events = excluded.events, reminders = excluded.reminders, updated_at = excluded.updated_at`)
      .run(u.id, today(u), JSON.stringify(events), JSON.stringify(reminders), ms());
    return { ok: true, events: events.length, reminders: reminders.length };
  });

  const sharesInstead = (uid) => (q('SELECT share FROM instead_prefs WHERE user_id = ?').get(uid)?.share ?? 1) === 1;

  /** What friends did instead of scrolling, today and yesterday (text only; photos come with deliveries). */
  function friendsActivity(u) {
    const since = ms() - 36 * 3600_000;
    return q(`SELECT d.* FROM instead_done d
              WHERE d.created_at >= ? AND d.user_id != ?
                AND EXISTS (SELECT 1 FROM friendships f WHERE f.user_id = ? AND f.friend_id = d.user_id)
                AND COALESCE((SELECT share FROM instead_prefs p WHERE p.user_id = d.user_id), 1) = 1
              ORDER BY d.created_at DESC LIMIT 10`).all(since, u.id, u.id)
      .map((d) => ({ ...doneDTO(d), user: userDTO(userById(d.user_id), u.id) }));
  }

  route('PUT', '/api/instead/share', async ({ req, u }) => {
    const b = await json(req);
    q('INSERT INTO instead_prefs (user_id, share) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET share = excluded.share').run(u.id, b.share ? 1 : 0);
    return { share: !!b.share };
  });

  route('GET', '/api/instead', async ({ req, u, url }) => {
    const shuffle = Math.max(0, Math.min(MAX_SHUFFLES, Number(url.searchParams.get('shuffle')) || 0));
    const card = await todayCard(u, req).catch(() => null);
    return {
      today: card,
      ideas: suggestions(u, shuffle, card?.ctx, req), note: I.contextNote(card?.ctx), shuffle, shufflesLeft: MAX_SHUFFLES - shuffle,
      mine: q('SELECT text FROM instead_mine WHERE user_id = ? ORDER BY idx').all(u.id).map((r) => r.text),
      done: q('SELECT * FROM instead_done WHERE user_id = ? AND local_day = ? ORDER BY created_at').all(u.id, today(u)).map(doneDTO),
      plans: plansFor(u),
      friends: friendsActivity(u),
      share: sharesInstead(u.id),
      stats: insteadStats(u),
      kinds: I.KINDS,
      appsChosen: q('SELECT COUNT(*) AS n FROM app_prefs WHERE user_id = ?').get(u.id).n > 0,
    };
  });

  route('POST', '/api/instead/done', async ({ req, u }) => {
    if (!limiter.allow(`done:${u.id}`, 60, DAY)) throw new HttpError(429, 'That’s plenty for one day.');
    const b = await json(req);
    let row;
    if (b.ideaId) {
      const idea = I.BY_ID[String(b.ideaId)];
      if (!idea) throw bad('Unknown idea.');
      row = { idea_id: idea.id, text: idea.text, kind: idea.kind, minutes: idea.minutes };
    } else {
      const text = str(b.text, 120, 'What you did');
      if (!text) throw bad('Say what you did.');
      const kind = I.KINDS[b.kind] ? b.kind : 'make';
      const minutes = Math.max(0, Math.min(600, Math.round(Number(b.minutes) || 0)));
      row = { idea_id: null, text, kind, minutes };
    }
    const r = q('INSERT INTO instead_done (user_id, idea_id, text, kind, minutes, local_day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(u.id, row.idea_id, row.text, row.kind, row.minutes, today(u), ms());
    return { done: doneDTO(q('SELECT * FROM instead_done WHERE id = ?').get(r.lastInsertRowid)), stats: insteadStats(u) };
  });

  route('DELETE', '/api/instead/done/:id', ({ u, params }) => {
    q('DELETE FROM instead_done WHERE id = ? AND user_id = ?').run(params.id, u.id);
    return { ok: true, stats: insteadStats(u) };
  });

  route('PUT', '/api/instead/mine', async ({ req, u }) => {
    const b = await json(req);
    if (!Array.isArray(b.items)) throw bad('Send a list.');
    const items = b.items.map((t, i) => str(t, 120, `Item ${i + 1}`)).filter(Boolean).slice(0, MAX_MINE);
    tx(db, () => {
      q('DELETE FROM instead_mine WHERE user_id = ?').run(u.id);
      items.forEach((t, i) => q('INSERT INTO instead_mine VALUES (?, ?, ?)').run(u.id, i, t));
    });
    return { mine: items };
  });

  route('POST', '/api/plans', async ({ req, u }) => {
    if (!limiter.allow(`plan:${u.id}`, 10, DAY)) throw new HttpError(429, 'That’s a lot of plans for one day.');
    const b = await json(req);
    const text = str(b.text, 140, 'Plan');
    if (!text) throw bad('Say what you’re planning.');
    const place = str(b.place, 80, 'Place');
    const startsAt = Date.parse(b.startsAt);
    if (!Number.isFinite(startsAt) || startsAt < ms() - 3600_000 || startsAt > ms() + 30 * DAY) throw bad('Pick a time in the next 30 days.');
    const r = q('INSERT INTO plans (user_id, text, place, starts_at, created_at) VALUES (?, ?, ?, ?, ?)').run(u.id, text, place, startsAt, ms());
    return { id: Number(r.lastInsertRowid) };
  });

  route('POST', '/api/plans/:id/join', async ({ req, u, params }) => {
    const p = q('SELECT * FROM plans WHERE id = ?').get(params.id);
    if (!p || !isFriend(u.id, p.user_id) || p.user_id === u.id) throw new HttpError(404, 'Plan not found.');
    const b = await json(req);
    if (b.in === false) q('DELETE FROM plan_joins WHERE plan_id = ? AND user_id = ?').run(p.id, u.id);
    else q('INSERT OR IGNORE INTO plan_joins VALUES (?, ?, ?)').run(p.id, u.id, ms());
    return { ok: true };
  });

  route('DELETE', '/api/plans/:id', ({ u, params }) => {
    q('DELETE FROM plans WHERE id = ? AND user_id = ?').run(params.id, u.id);
    return { ok: true };
  });

  route('GET', '/api/state', { auth: 'none' }, () => ({ setupNeeded: !q('SELECT 1 FROM users LIMIT 1').get(), openSignup }));

  route('GET', '/api/invite/:code', { auth: 'none' }, ({ params }) => {
    const inv = validInvite(params.code);
    if (!inv) return { valid: false };
    const u = userById(inv.inviter_id);
    return { valid: true, inviter: { displayName: u.display_name, username: u.username, avatar: !!u.avatar_photo } };
  });

  route('POST', '/api/signup', { auth: 'none' }, async ({ req, res }) => {
    rate(req, 'signup', 10, 3600_000);
    const b = await json(req);
    const username = str(b.username, 24, 'Username');
    const displayName = str(b.displayName, 40, 'Name') || username;
    const password = typeof b.password === 'string' ? b.password : '';
    const tz = R.validTz(b.tz) ? b.tz : 'UTC';
    if (!USERNAME.test(username)) throw bad('Usernames are 2–24 letters, numbers, dots or underscores.');
    if (password.length < 10) throw bad('Use a password of at least 10 characters.');
    const first = !q('SELECT 1 FROM users LIMIT 1').get();
    const inv = first || !b.invite ? null : validInvite(b.invite);
    if (b.invite && !inv) throw bad('That invite link has expired. Ask your friend for a fresh one, or sign up without it.');
    if (!first && !inv && !openSignup) throw bad('Finite is invite-only. Ask a friend for a fresh invite link.');
    if (q('SELECT 1 FROM users WHERE username = ?').get(username)) throw bad('That username is taken.');
    const recovery = A.recoveryCode();
    const id = tx(db, () => {
      const r = q('INSERT INTO users (username, display_name, pass_hash, recovery_hash, tz, is_admin, created_at, follow_mode) VALUES (?, ?, ?, ?, ?, ?, ?, \'open\')')
        .run(username, displayName, A.hashPassword(password), A.hashPassword(recovery), tz, first ? 1 : 0, ms());
      const uid = Number(r.lastInsertRowid);
      if (inv) {
        q('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?').run(uid, ms(), inv.code);
        // A personal invite asks the inviter "Is this really them?" before you're in their circle.
        q('INSERT OR IGNORE INTO circle_requests (inviter_id, joiner_id, created_at) VALUES (?, ?, ?)').run(inv.inviter_id, uid, ms());
      }
      const hold = b.hold ? takeHold(b.hold) : null;
      if (hold) befriend(hold.inviter_id, uid);
      return uid;
    });
    startSession(res, req, id);
    return { ok: true, recoveryCode: recovery };
  });

  route('POST', '/api/login', { auth: 'none' }, async ({ req, res }) => {
    const b = await json(req);
    rate(req, `login:${String(b.username).toLowerCase()}`, 10, 15 * 60_000);
    const u = q('SELECT * FROM users WHERE username = ?').get(String(b.username || ''));
    if (!u || !A.verifyPassword(String(b.password || ''), u.pass_hash)) throw new HttpError(401, "That username and password don't match.");
    if (R.validTz(b.tz) && b.tz !== u.tz) q('UPDATE users SET tz = ? WHERE id = ?').run(b.tz, u.id);
    startSession(res, req, u.id);
    return { ok: true };
  });

  route('POST', '/api/logout', { auth: 'none' }, ({ req, res }) => {
    const tok = A.parseCookies(req.headers.cookie).finite_session;
    if (tok) q('DELETE FROM sessions WHERE token_hash = ?').run(A.sha256(tok));
    res.setHeader('Set-Cookie', 'finite_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    return { ok: true };
  });

  route('POST', '/api/recover', { auth: 'none' }, async ({ req, res }) => {
    rate(req, 'recover', 8, 3600_000);
    const b = await json(req);
    const u = q('SELECT * FROM users WHERE username = ?').get(String(b.username || ''));
    const rc = String(b.recoveryCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(?=.)/g, '$1-');
    if (!u || !A.verifyPassword(rc, u.recovery_hash)) throw new HttpError(401, "That recovery code doesn't match.");
    if (String(b.newPassword || '').length < 10) throw bad('Use a password of at least 10 characters.');
    const fresh = A.recoveryCode();
    q('UPDATE users SET pass_hash = ?, recovery_hash = ? WHERE id = ?').run(A.hashPassword(b.newPassword), A.hashPassword(fresh), u.id);
    q('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    startSession(res, req, u.id);
    return { ok: true, recoveryCode: fresh };
  });

  route('POST', '/api/reset', { auth: 'none' }, async ({ req, res }) => {
    rate(req, 'reset', 10, 3600_000);
    const b = await json(req);
    const r = q('SELECT * FROM resets WHERE token_hash = ?').get(A.sha256(String(b.token || '')));
    if (!r || r.used || r.expires_at < ms()) throw bad('That reset link has expired. Ask for a new one.');
    if (String(b.newPassword || '').length < 10) throw bad('Use a password of at least 10 characters.');
    const fresh = A.recoveryCode();
    q('UPDATE users SET pass_hash = ?, recovery_hash = ? WHERE id = ?').run(A.hashPassword(b.newPassword), A.hashPassword(fresh), r.user_id);
    q('UPDATE resets SET used = 1 WHERE token_hash = ?').run(r.token_hash);
    q('DELETE FROM sessions WHERE user_id = ?').run(r.user_id);
    startSession(res, req, r.user_id);
    return { ok: true, recoveryCode: fresh };
  });

  route('POST', '/api/admin/reset-link', async ({ req, u }) => {
    if (!u.is_admin) throw new HttpError(403, 'Only the admin can do that.');
    const b = await json(req);
    const target = q('SELECT * FROM users WHERE username = ?').get(String(b.username || ''));
    if (!target) throw bad('No such user.');
    const tok = A.token();
    q('INSERT INTO resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(A.sha256(tok), target.id, ms() + DAY);
    return { url: `${origin(req)}/#/reset/${tok}`, expiresInHours: 24 };
  });

  route('GET', '/api/me', ({ u }) => {
    const { settings, pending } = settingsOf(u);
    const n = now();
    return {
      downUntil: isDown(u) ? new Date(u.down_until).toISOString() : null,
      tagsWaiting: q("SELECT COUNT(*) AS n FROM post_tags t JOIN posts p ON p.id = t.post_id WHERE t.user_id = ? AND t.status = 'pending' AND p.archived_at IS NULL").get(u.id).n,
      user: { ...userDTO(u, u.id), tz: u.tz, isAdmin: !!u.is_admin },
      settings, pending,
      today: { views: viewsToday(u), limit: settings.dailyLimit, appSec: presence(u, 'app'), outsideSec: presence(u, 'outside') },
      ...(() => { const n = q('SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND local_day = ? AND imported = 0 AND album_circle_id IS NULL AND instead_text IS NULL').get(u.id, today(u)).n;
        return { postsToday: n, postsPerDay: R.POSTS_PER_DAY, postedToday: n >= R.POSTS_PER_DAY }; })(),
      followMode: u.follow_mode, searchable: !!u.searchable, circleSize: circleSize(u.id), circleMax: CIRCLE_MAX,
      toConfirm: q('SELECT COUNT(*) AS n FROM circle_requests WHERE inviter_id = ?').get(u.id).n,
      followRequests: q("SELECT COUNT(*) AS n FROM follows WHERE followee_id = ? AND status = 'pending'").get(u.id).n,
      nextDelivery: RD.nextDelivery(n, u.tz, settings.deliveries)?.toISOString(),
    };
  });

  route('PATCH', '/api/me', async ({ req, u }) => {
    const b = await json(req);
    const set = [];
    const vals = [];
    if ('displayName' in b) { const v = str(b.displayName, 40, 'Name'); if (!v) throw bad('Name can’t be empty.'); set.push('display_name = ?'); vals.push(v); }
    if ('bio' in b) { set.push('bio = ?'); vals.push(str(b.bio, 160, 'Bio')); }
    if ('birthday' in b) {
      const v = b.birthday === null || b.birthday === '' ? null : String(b.birthday);
      if (v !== null && !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)) throw bad('Birthday should look like 07-14.');
      set.push('birthday = ?'); vals.push(v);
    }
    if ('tz' in b) { if (!R.validTz(b.tz)) throw bad('Unknown time zone.'); set.push('tz = ?'); vals.push(b.tz); }
    if ('followMode' in b) { set.push('follow_mode = ?'); vals.push(b.followMode === 'open' ? 'open' : 'approve'); }
    if ('searchable' in b) { set.push('searchable = ?'); vals.push(b.searchable ? 1 : 0); }
    if ('avatarUploadId' in b) {
      const ph = q('SELECT * FROM photos WHERE id = ? AND owner_id = ? AND post_id IS NULL').get(String(b.avatarUploadId), u.id);
      if (!ph) throw bad('Upload the photo again.');
      set.push('avatar_photo = ?'); vals.push(ph.id);
    }
    if (set.length) q(`UPDATE users SET ${set.join(', ')} WHERE id = ?`).run(...vals, u.id);
    return { ok: true };
  });

  route('POST', '/api/settings', async ({ req, u }) => {
    const b = await json(req);
    const { key, value } = b;
    if (key === 'deliveries') throw bad('Deliveries come every hour, on the hour. There’s nothing to set.');
    if (!R.validateSetting(key, value)) throw bad('That setting value isn’t allowed.');
    const v = key === 'deliveries' ? [...value].sort((a, c) => a - c) : value;
    const { settings } = settingsOf(u);
    const stored = JSON.parse(u.settings);
    const pending = JSON.parse(u.pending);
    if (R.isTighter(key, settings[key], v)) {
      stored[key] = v; delete pending[key];
      q('UPDATE users SET settings = ?, pending = ? WHERE id = ?').run(JSON.stringify(stored), JSON.stringify(pending), u.id);
      return { applied: 'now' };
    }
    const from = R.addDays(today(u), 1);
    pending[key] = { value: v, from };
    q('UPDATE users SET pending = ? WHERE id = ?').run(JSON.stringify(pending), u.id);
    return { applied: 'tomorrow', from };
  });

  // Feed & views
  route('GET', '/api/feed', ({ u }) => (isDown(u) ? { state: 'down', downUntil: new Date(u.down_until).toISOString(), items: [] } : feed(u)));
  route('POST', '/api/feed/done', ({ u }) => ({ summary: endSession(u), nextDelivery: RD.nextDelivery(now(), u.tz, settingsOf(u).settings.deliveries)?.toISOString() }));

  route('POST', '/api/views', async ({ req, u }) => {
    const b = await json(req);
    const p = q('SELECT * FROM posts WHERE id = ?').get(Number(b.postId));
    if (!canSee(u.id, p)) throw new HttpError(404, 'Not found.');
    if (p.user_id === u.id) return { counted: false };
    return recordView(u, p.id);
  });

  route('GET', '/api/me/week', ({ u }) => weekFor(u));

  route('POST', '/api/cards/seen', async ({ req, u }) => {
    const b = await json(req);
    if (b.kind === 'ig') {
      q('INSERT OR IGNORE INTO ig_seen VALUES (?, ?, ?)').run(u.id, String(b.ref).slice(0, 60), ms());
      return { ok: true };
    }
    if (!['birthday', 'memory'].includes(b.kind)) throw bad('Unknown card.');
    q('INSERT OR IGNORE INTO cards_seen VALUES (?, ?, ?, ?)').run(u.id, b.kind, String(b.ref).slice(0, 40), today(u));
    return { ok: true };
  });

  route('POST', '/api/presence', async ({ req, u }) => {
    const b = await json(req);
    const area = b.area === 'outside' ? 'outside' : 'app';
    const t = ms();
    const day = today(u);
    const row = q('SELECT * FROM presence WHERE user_id = ? AND day = ? AND area = ?').get(u.id, day, area);
    const add = row && t - row.last_ping < 30_000 ? Math.min(20, Math.round((t - row.last_ping) / 1000)) : 0;
    q(`INSERT INTO presence (user_id, day, area, seconds, last_ping) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, day, area) DO UPDATE SET seconds = seconds + ?, last_ping = ?`).run(u.id, day, area, add, t, add, t);
    const seconds = (row?.seconds ?? 0) + add;
    if (area === 'app' && !instantDelivery) {
      const ld = RD.lastDelivery(now(), u.tz, settingsOf(u).settings.deliveries).getTime();
      q('UPDATE feed_sessions SET last_seen_at = ? WHERE user_id = ? AND delivery_at = ? AND ended_at IS NULL AND ? - last_seen_at <= ?').run(t, u.id, ld, t, R.SESSION_GRACE_MS);
    }
    if (area === 'outside') {
      const limit = settingsOf(u).settings.outsideMinutes * 60;
      return { seconds, remaining: Math.max(0, limit - seconds), timeUp: seconds >= limit };
    }
    return { seconds };
  });

  // Uploads & posts
  route('POST', '/api/uploads', async ({ req, u }) => {
    if (!limiter.allow(`upload:${u.id}`, 200, 3600_000)) throw new HttpError(429, 'Too many uploads for now.');
    const buf = await readBody(req, 3 * 1024 * 1024);
    return createPhotoFromUpload(u.id, buf);
  });

  route('POST', '/api/posts', async ({ req, u }) => {
    const b = await json(req);
    if (isDown(u)) throw new HttpError(423, 'Your phone is down. Finite opens again when the timer ends.');
    const kind = b.kind === 'ask' ? 'ask' : 'photo';
    const caption = str(b.caption, 280, 'Caption');
    if (kind === 'ask' && caption.trim().length < 3) throw bad('Write the question you want to ask your circle.');
    const location = str(b.location, 80, 'Location');
    let circleId = null, albumCircleId = null, insteadDone = null;
    if (b.insteadDoneId) {
      insteadDone = q('SELECT * FROM instead_done WHERE id = ? AND user_id = ?').get(Number(b.insteadDoneId), u.id);
      if (!insteadDone || insteadDone.local_day !== today(u)) throw bad('Share a photo of something you did today.');
      if (insteadDone.post_id) throw bad('You already shared a photo of that.');
      if (q('SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND local_day = ? AND instead_text IS NOT NULL').get(u.id, today(u)).n >= 3) {
        throw new HttpError(409, 'Three photos of real life today. That’s plenty; the rest can just be lived.');
      }
    }
    if (insteadDone) {
      // Photos of things done instead don't use your daily post.
    } else if (b.albumCircleId) {
      albumCircleId = Number(b.albumCircleId);
      const c = q('SELECT * FROM circles WHERE id = ?').get(albumCircleId);
      if (!c || !c.album_title || !inCircle(albumCircleId, u.id)) throw bad('You’re not part of that album.');
    } else {
      if (q('SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND local_day = ? AND imported = 0 AND album_circle_id IS NULL AND instead_text IS NULL').get(u.id, today(u)).n >= R.POSTS_PER_DAY) {
        throw new HttpError(409, `You've shared ${R.POSTS_PER_DAY} posts today. Tomorrow's are yours too.`);
      }
      if (b.circleId) {
        circleId = Number(b.circleId);
        if (!q('SELECT 1 FROM circles WHERE id = ? AND owner_id = ?').get(circleId, u.id)) throw bad('Unknown circle.');
      }
    }
    // Who sees it: everyone who follows you plus your circle (default), or just your circle.
    // Questions are for your circle only: they're answered in comments, which only your circle has.
    const audience = kind === 'ask' || circleId || albumCircleId || b.audience === 'circle' ? 'circle' : 'followers';
    const tagIds = [...new Set((Array.isArray(b.tags) ? b.tags : []).map(Number))].slice(0, 10);
    for (const t of tagIds) if (t === u.id || !isFriend(u.id, t)) throw bad('You can only tag people in your circle.');
    const id = tx(db, () => {
      const r = q('INSERT INTO posts (user_id, caption, location, circle_id, album_circle_id, local_day, created_at, instead_text, audience, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(u.id, caption, location, circleId, albumCircleId, today(u), ms(), insteadDone ? insteadDone.text : null, audience, kind);
      const pid = Number(r.lastInsertRowid);
      if (kind === 'ask' && !(b.photos || []).length) { /* a question can be words only */ } else attachPhotos(u, pid, b.photos);
      for (const t of tagIds) q("INSERT INTO post_tags (post_id, user_id, status, created_at) VALUES (?, ?, 'pending', ?)").run(pid, t, ms());
      if (insteadDone) q('UPDATE instead_done SET post_id = ? WHERE id = ?').run(pid, insteadDone.id);
      return pid;
    });
    const { settings } = settingsOf(u);
    return { id, deliversAt: RD.nextDelivery(now(), u.tz, settings.deliveries)?.toISOString() };
  });

  route('POST', '/api/import/post', async ({ req, u }) => {
    if (!limiter.allow(`import:${u.id}`, 2000, 3600_000)) throw new HttpError(429, 'Importing a lot at once. Try again in a bit.');
    const b = await json(req);
    const takenAt = Number(b.takenAt);
    if (!Number.isFinite(takenAt) || takenAt < Date.UTC(2004, 0, 1) || takenAt > ms()) throw bad('Imported posts need their original date.');
    const caption = str(String(b.caption || '').slice(0, 280), 280, 'Caption');
    const id = tx(db, () => {
      const r = q("INSERT INTO posts (user_id, caption, imported, taken_at, local_day, created_at, audience) VALUES (?, ?, 1, ?, ?, ?, ?)")
        .run(u.id, caption, takenAt, R.today(new Date(takenAt), u.tz), ms(), b.audience === 'circle' ? 'circle' : 'followers');
      const pid = Number(r.lastInsertRowid);
      attachPhotos(u, pid, b.photos);
      return pid;
    });
    return { id };
  });

  route('GET', '/api/posts/:id', ({ u, params }) => {
    const p = q('SELECT * FROM posts WHERE id = ?').get(Number(params.id));
    if (!canSee(u.id, p)) throw new HttpError(404, 'Not found.');
    if (p.user_id !== u.id) recordView(u, p.id);
    return postDTO(p, u.id);
  });

  route('DELETE', '/api/posts/:id', ({ u, params }) => {
    const p = q('SELECT * FROM posts WHERE id = ? AND user_id = ?').get(Number(params.id), u.id);
    if (!p) throw new HttpError(404, 'Not found.');
    const photos = q('SELECT id FROM photos WHERE post_id = ?').all(p.id);
    q('DELETE FROM posts WHERE id = ?').run(p.id);
    for (const ph of photos) fs.rmSync(path.join(photoDir, `${ph.id}.jpg`), { force: true });
    if (photos.length) q('DELETE FROM photos WHERE post_id IS NULL AND id IN (' + photos.map(() => '?').join(',') + ')').run(...photos.map((x) => x.id));
    return { ok: true };
  });

  // ---------- after posting: edit the caption and alt text, archive ----------
  const ownPost = (u, id) => { const p = q('SELECT * FROM posts WHERE id = ? AND user_id = ?').get(Number(id), u.id); if (!p) throw new HttpError(404, 'Not found.'); return p; };
  route('PATCH', '/api/posts/:id', async ({ req, u, params }) => {
    const p = ownPost(u, params.id);
    const b = await json(req);
    if (b.caption != null) {
      const c = str(b.caption, 280, 'Caption');
      if (p.kind === 'ask' && c.trim().length < 3) throw bad('A question needs a few words.');
      q('UPDATE posts SET caption = ? WHERE id = ?').run(c, p.id);
    }
    for (const a of Array.isArray(b.alts) ? b.alts : []) q('UPDATE photos SET alt = ? WHERE id = ? AND post_id = ?').run(str(a.alt, 300, 'Alt text'), String(a.photoId || ''), p.id);
    return postDTO(q('SELECT * FROM posts WHERE id = ?').get(p.id), u.id);
  });
  route('POST', '/api/posts/:id/archive', async ({ req, u, params }) => {
    const p = ownPost(u, params.id);
    const b = await json(req);
    q('UPDATE posts SET archived_at = ? WHERE id = ?').run(b.archived === false ? null : ms(), p.id);
    return { archived: b.archived !== false };
  });
  route('GET', '/api/me/archive', ({ u }) => ({
    posts: q('SELECT * FROM posts WHERE user_id = ? AND archived_at IS NOT NULL ORDER BY archived_at DESC LIMIT 300').all(u.id).map((p) => gridItem(p, u.id, true)),
  }));

  // ---------- tags: people from your circle, shown only after they say yes ----------
  route('GET', '/api/me/tags', ({ u }) => ({
    pending: q(`SELECT p.* FROM post_tags t JOIN posts p ON p.id = t.post_id WHERE t.user_id = ? AND t.status = 'pending' AND p.archived_at IS NULL ORDER BY t.created_at DESC`).all(u.id)
      .filter((p) => canSee(u.id, p)).map((p) => postDTO(p, u.id)),
  }));
  route('POST', '/api/tags/:postId', async ({ req, u, params }) => {
    const b = await json(req);
    const r = q('UPDATE post_tags SET status = ? WHERE post_id = ? AND user_id = ?').run(b.show ? 'shown' : 'hidden', Number(params.postId), u.id);
    if (!r.changes) throw new HttpError(404, 'Not found.');
    return { ok: true };
  });

  // ---------- Keep: save a post from your circle, privately ----------
  route('POST', '/api/keeps/:postId', ({ u, params }) => {
    const p = q('SELECT * FROM posts WHERE id = ?').get(Number(params.postId));
    if (!p || !canSee(u.id, p) || p.user_id === u.id || !isFriend(u.id, p.user_id)) throw new HttpError(404, 'You can keep posts from your circle.');
    q('INSERT OR IGNORE INTO keeps (user_id, post_id, created_at) VALUES (?, ?, ?)').run(u.id, p.id, ms());
    return { kept: true };
  });
  route('DELETE', '/api/keeps/:postId', ({ u, params }) => { q('DELETE FROM keeps WHERE user_id = ? AND post_id = ?').run(u.id, Number(params.postId)); return { kept: false }; });
  route('GET', '/api/me/keeps', ({ u }) => ({
    posts: q('SELECT p.* FROM keeps k JOIN posts p ON p.id = k.post_id WHERE k.user_id = ? ORDER BY k.created_at DESC LIMIT 300').all(u.id)
      .filter((p) => canSee(u.id, p)).map((p) => gridItem(p, u.id, true)),
  }));

  // ---------- free today: tell your circle when you're free, and see who's in ----------
  // One line, today only (it's gone at midnight, your time). Circle only. Nobody is notified: it shows on Home,
  // so the next time a friend opens Finite they can say "I'm in" and you go do the thing.
  const freeRow = (uid) => {
    const o = userById(uid);
    const r = o && q('SELECT * FROM free_today WHERE user_id = ?').get(uid);
    return r && r.local_day === today(o) ? r : null;
  };
  route('PUT', '/api/free', async ({ req, u }) => {
    const b = await json(req);
    const note = str(b.note, 80, 'Note').trim();
    if (note.length < 2) throw bad('Say when, or what you’re up for.');
    const prev = freeRow(u.id);
    q('INSERT INTO free_today (user_id, local_day, note, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET local_day = excluded.local_day, note = excluded.note, created_at = excluded.created_at')
      .run(u.id, today(u), note, prev ? prev.created_at : ms());
    if (!prev) q('DELETE FROM free_joins WHERE owner_id = ?').run(u.id); // a new day starts with nobody in yet
    return { ok: true };
  });
  route('DELETE', '/api/free', ({ u }) => {
    q('DELETE FROM free_today WHERE user_id = ?').run(u.id);
    q('DELETE FROM free_joins WHERE owner_id = ?').run(u.id);
    return { ok: true };
  });
  route('GET', '/api/free', ({ u }) => {
    const ins = (ownerId, day) => q('SELECT user_id FROM free_joins WHERE owner_id = ? AND local_day = ? ORDER BY created_at').all(ownerId, day)
      .filter((j) => isFriend(u.id, j.user_id) || j.user_id === u.id).map((j) => userDTO(userById(j.user_id), u.id));
    const mineRow = freeRow(u.id);
    const circle = q('SELECT friend_id FROM friendships WHERE user_id = ?').all(u.id)
      .filter((f) => !blockedEither(u.id, f.friend_id))
      .map((f) => ({ f, r: freeRow(f.friend_id) })).filter((x) => x.r)
      .sort((a, b) => b.r.created_at - a.r.created_at)
      .map(({ f, r }) => {
        const going = ins(f.friend_id, r.local_day);
        return { user: userDTO(userById(f.friend_id), u.id), note: r.note, at: r.created_at, imIn: going.some((g) => g.id === u.id), going };
      });
    return { mine: mineRow ? { note: mineRow.note, at: mineRow.created_at, going: ins(u.id, mineRow.local_day) } : null, circle };
  });
  route('POST', '/api/free/:userId/join', async ({ req, u, params }) => {
    const b = await json(req);
    const owner = Number(params.userId);
    const r = freeRow(owner);
    if (!r || owner === u.id || !isFriend(u.id, owner) || blockedEither(u.id, owner)) throw new HttpError(404, 'They’re not free today any more.');
    if (b.in === false) q('DELETE FROM free_joins WHERE owner_id = ? AND user_id = ?').run(owner, u.id);
    else q('INSERT OR IGNORE INTO free_joins (owner_id, user_id, local_day, created_at) VALUES (?, ?, ?, ?)').run(owner, u.id, r.local_day, ms());
    return { in: b.in !== false };
  });

  // ---------- phone down: Finite closes itself for a while ----------
  function isDown(u) { return u.down_until && u.down_until > ms(); }
  route('POST', '/api/me/phonedown', async ({ req, u }) => {
    const b = await json(req);
    const minutes = Math.round(Number(b.minutes));
    if (!(minutes >= 15 && minutes <= 240)) throw bad('Pick between 15 minutes and 4 hours.');
    q('UPDATE users SET down_until = ?, down_started = ? WHERE id = ?').run(ms() + minutes * 60_000, ms(), u.id);
    return { until: new Date(ms() + minutes * 60_000).toISOString() };
  });
  route('POST', '/api/me/phonedown/end', ({ u }) => {
    const started = u.down_started;
    q('UPDATE users SET down_until = NULL WHERE id = ?').run(u.id);
    // What you did while it was down, from the Instead list.
    const did = started ? q('SELECT text, kind, minutes FROM instead_done WHERE user_id = ? AND created_at >= ? ORDER BY created_at').all(u.id, started) : [];
    return { minutes: started ? Math.max(0, Math.round((ms() - started) / 60_000)) : 0, did };
  });

  // ---------- a year in photos: one you pick for each month ----------
  route('GET', '/api/users/:username/year', ({ u, params, url }) => {
    const t = q('SELECT * FROM users WHERE username = ?').get(decodeURIComponent(params.username));
    if (!t || blockedEither(u.id, t.id)) throw new HttpError(404, 'Not found.');
    const self = t.id === u.id;
    if (!self && !(t.year_public && isFriend(u.id, t.id))) throw new HttpError(404, 'Not shared.');
    const year = Number(url.searchParams.get('y')) || Number(R.today(now(), u.tz).slice(0, 4));
    const picks = q('SELECT y.month, p.* FROM year_picks y JOIN posts p ON p.id = y.post_id WHERE y.user_id = ? AND y.year = ? ORDER BY y.month').all(t.id, year)
      .filter((p) => canSee(u.id, p));
    return { year, isSelf: self, shared: !!t.year_public, months: picks.map((p) => ({ month: p.month, ...gridItem(p, u.id, true) })) };
  });
  route('PUT', '/api/me/year', async ({ req, u }) => {
    const b = await json(req);
    const year = Number(b.year), month = Number(b.month);
    if (b.shared != null) q('UPDATE users SET year_public = ? WHERE id = ?').run(b.shared ? 1 : 0, u.id);
    if (!month) return { ok: true };
    if (!(year >= 2004 && year <= 2100 && month >= 1 && month <= 12)) throw bad('Pick a month.');
    if (!b.postId) { q('DELETE FROM year_picks WHERE user_id = ? AND year = ? AND month = ?').run(u.id, year, month); return { ok: true }; }
    const p = q('SELECT * FROM posts WHERE id = ? AND user_id = ?').get(Number(b.postId), u.id);
    if (!p) throw bad('Pick one of your own posts.');
    q('INSERT OR REPLACE INTO year_picks (user_id, year, month, post_id) VALUES (?, ?, ?, ?)').run(u.id, year, month, p.id);
    return { ok: true };
  });
  route('GET', '/api/me/posts-by-month', ({ u, url }) => {
    const year = Number(url.searchParams.get('y')), month = Number(url.searchParams.get('m'));
    const from = R.zoned(`${year}-${String(month).padStart(2, '0')}-01`, 0, u.tz).getTime();
    const to = R.zoned(month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`, 0, u.tz).getTime();
    return { posts: q('SELECT * FROM posts WHERE user_id = ? AND COALESCE(taken_at, created_at) >= ? AND COALESCE(taken_at, created_at) < ? AND album_circle_id IS NULL ORDER BY COALESCE(taken_at, created_at)').all(u.id, from, to).map((p) => gridItem(p, u.id, true)) };
  });

  route('POST', '/api/posts/:id/like', async ({ req, u, params }) => {
    const b = await json(req);
    const p = q('SELECT * FROM posts WHERE id = ?').get(Number(params.id));
    if (!canSee(u.id, p) || p.user_id === u.id) throw new HttpError(404, 'Not found.');
    if (b.liked === false) q('DELETE FROM likes WHERE post_id = ? AND user_id = ?').run(p.id, u.id);
    else q('INSERT OR IGNORE INTO likes VALUES (?, ?, ?)').run(p.id, u.id, ms());
    return { liked: b.liked !== false };
  });

  // People
  function gridItem(p, viewerId, seen) {
    const cover = q('SELECT id FROM photos WHERE post_id = ? ORDER BY idx LIMIT 1').get(p.id);
    return {
      id: p.id, cover: cover ? `/photos/${cover.id}` : null, count: q('SELECT COUNT(*) AS n FROM photos WHERE post_id = ?').get(p.id).n,
      date: p.taken_at ?? p.created_at, imported: !!p.imported, kind: p.kind || 'photo', caption: p.kind === 'ask' ? p.caption : undefined,
      seen: seen || !!q('SELECT 1 FROM views WHERE user_id = ? AND post_id = ?').get(viewerId, p.id),
    };
  }

  route('GET', '/api/users/:username', ({ u, params }) => {
    const t = q('SELECT * FROM users WHERE username = ?').get(decodeURIComponent(params.username));
    if (!t || blockedEither(u.id, t.id)) throw new HttpError(404, 'Not found.');
    const rel = relation(u.id, t.id);
    const { settings } = settingsOf(u);
    const ld = RD.lastDelivery(now(), u.tz, settings.deliveries).getTime();
    // Your circle: everything, any time. People you follow: their posts for followers, once delivered.
    let posts = [];
    if (rel === 'self' || rel === 'circle') {
      posts = q(`SELECT p.* FROM posts p WHERE p.user_id = $owner AND p.album_circle_id IS NULL AND p.archived_at IS NULL
        AND ($owner = $me OR p.circle_id IS NULL OR EXISTS (SELECT 1 FROM circle_members cm WHERE cm.circle_id = p.circle_id AND cm.user_id = $me))
        ORDER BY COALESCE(p.taken_at, p.created_at) DESC LIMIT 600`).all({ owner: t.id, me: u.id });
    } else if (rel === 'following') {
      posts = q(`SELECT p.* FROM posts p WHERE p.user_id = ? AND p.album_circle_id IS NULL AND p.circle_id IS NULL AND p.audience = 'followers' AND p.archived_at IS NULL
        AND p.imported = 0 AND p.created_at < ? ORDER BY p.created_at DESC LIMIT 1`).all(t.id, ld); // outside your circle: just their latest post
    }
    return {
      user: userDTO(t, u.id), isSelf: rel === 'self', relation: rel,
      followsYou: followsActive(t.id, u.id),
      friendsSince: rel === 'circle' ? q('SELECT created_at FROM friendships WHERE user_id = ? AND friend_id = ?').get(u.id, t.id)?.created_at : null,
      followMode: t.follow_mode,
      posts: posts.map((p) => gridItem(p, u.id, rel === 'self')),
      // Posts they're tagged in and said yes to, that you can see. Circle and self only, like the full grid.
      tagged: rel === 'self' || rel === 'circle' ? q("SELECT p.* FROM post_tags t JOIN posts p ON p.id = t.post_id WHERE t.user_id = ? AND t.status = 'shown' ORDER BY p.created_at DESC LIMIT 60").all(t.id)
        .filter((p) => canSee(u.id, p)).map((p) => gridItem(p, u.id, true)) : [],
      hasYear: rel === 'self' || (rel === 'circle' && !!t.year_public),
    };
  });

  // ---------- following: anyone on Finite, by search; no suggestions ----------

  // ---------- search opens with a delivery ----------
  // Finding new people and accounts is only possible while a delivery is open, so search can't become
  // a second feed to scroll between deliveries. Your circle, invites and in-person codes always work.
  function searchState(u) {
    if (instantDelivery) return { open: true };
    const { settings: s } = settingsOf(u);
    const n = now();
    if (R.isBedtime(n, u.tz, s.bedtime)) return { open: false, reason: 'bedtime', opensAt: R.bedtimeEnds(n, u.tz, s.bedtime).toISOString() };
    const ld = RD.lastDelivery(n, u.tz, s.deliveries).getTime();
    const st = R.sessionState(q('SELECT * FROM feed_sessions WHERE user_id = ? AND delivery_at = ?').get(u.id, ld), ms());
    return st === 'ended' ? { open: false, reason: 'waiting', opensAt: RD.nextDelivery(n, u.tz, s.deliveries)?.toISOString() } : { open: true };
  }
  const requireSearch = (u) => {
    const st = searchState(u);
    if (!st.open) throw new HttpError(423, 'Search opens with your next delivery.', { opensAt: st.opensAt, reason: st.reason });
  };
  route('GET', '/api/search/status', ({ u }) => searchState(u));

  // ---------- public Instagram accounts (no Instagram login for the follower) ----------

  const igName = (raw) => { const n = normalizeKey(raw); if (!n) throw bad('That isn’t an account Finite can follow.'); return n; };
  const igCall = async (fn) => { try { return await fn(); } catch (e) { if (e instanceof IgError) throw new HttpError(e.status, e.message); throw e; } };
  const followCount = (uid) => q('SELECT COUNT(*) AS n FROM ig_follows WHERE user_id = ?').get(uid).n + q("SELECT COUNT(*) AS n FROM follows WHERE follower_id = ? AND status = 'active'").get(uid).n;
  const igFollowing = (uid) => new Set(q('SELECT username FROM ig_follows WHERE user_id = ?').all(uid).map((r) => r.username));

  /** What someone typed in search, as the accounts it could be on other platforms. Nothing is fetched yet. */
  route('GET', '/api/ig/resolve', ({ u, url }) => {
    requireSearch(u);
    const raw = String(url.searchParams.get('q') || '').trim().slice(0, 300);
    const out = [];
    const h = parseHandle(raw);
    if (h?.unsupported) return { candidates: [], unsupported: h.unsupported };
    if (h?.key) out.push({ key: h.key, platform: h.platform, platformName: platformName(h.key), label: h.platform === 'rss' ? h.id.replace(/^https?:\/\//, '') : h.id });
    const igu = normalizeUsername(raw);
    if (igu && ig.enabled && !/^https?:/i.test(raw)) out.push({ key: igu, platform: 'ig', platformName: 'Instagram', label: `@${igu}` });
    return { candidates: out };
  });

  // One search, every platform: a link or handle goes to its platform; a plain name is tried on each.
  const missCache = new Map(); // key -> when it wasn't found, so typing doesn't re-ask for 15 minutes
  route('GET', '/api/ig/search', async ({ u, url }) => {
    requireSearch(u);
    const raw = String(url.searchParams.get('q') || '').trim().slice(0, 300);
    if (raw.length < 2) return { results: [] };
    const hd = parseHandle(raw);
    if (hd?.unsupported) return { results: [], unsupported: hd.unsupported };
    let keys = [], exact = false;
    if (hd?.key) { keys = [hd.key]; exact = true; }
    else {
      const igu = normalizeUsername(raw);
      if (igu && ig.enabled) keys.push(igu);
      keys.push(...await ig.guesses(raw));
    }
    keys = [...new Set(keys)].slice(0, 8);
    const t = ms();
    const found = await Promise.all(keys.map(async (k) => {
      if (!exact && t - (missCache.get(k) || 0) < 15 * 60_000) return null;
      try {
        const account = await Promise.race([ig.lookup(k), new Promise((_, rej) => setTimeout(() => rej(new IgError(504, 'Too slow')), 9000))]);
        return { account, recent: ig.recent(k, 3), following: igFollowing(u.id).has(k) };
      } catch (e) {
        if (!exact) missCache.set(k, t);
        return exact ? { error: e.message } : null;
      }
    }));
    if (missCache.size > 5000) missCache.clear();
    const err = found.find((f) => f?.error);
    return { results: found.filter((f) => f?.account), ...(err ? { error: err.error } : {}) };
  });

  route('GET', '/api/ig/lookup', async ({ u, url }) => {
    const name = igName(url.searchParams.get('username'));
    if (!ig.enabled && !name.includes(':')) throw new HttpError(503, 'Instagram search isn’t set up on this Finite yet.');
    requireSearch(u);
    const account = await igCall(() => ig.lookup(name));
    return { account, recent: ig.recent(name, 3), following: igFollowing(u.id).has(name) };
  });
  route('GET', '/api/ig/follows', ({ u }) => ({
    enabled: ig.enabled,
    following: q('SELECT username, created_at FROM ig_follows WHERE user_id = ? ORDER BY created_at DESC').all(u.id)
      .map((r) => ig.account(r.username) || { username: r.username, name: r.username, picture: null }),
  }));
  route('POST', '/api/ig/follows', async ({ req, u }) => {
    const name = igName((await json(req)).username);
    if (!limiter.allow(`igfollow:${u.id}`, 60, DAY)) throw new HttpError(429, 'That’s a lot of new follows for one day.');
    if (followCount(u.id) >= R.FOLLOW_SOFT_CAP) throw bad(`You follow ${R.FOLLOW_SOFT_CAP} accounts already. Unfollow someone first: following more never makes Finite better.`);
    const account = await igCall(() => ig.lookup(name));
    q('INSERT OR IGNORE INTO ig_follows VALUES (?, ?, ?)').run(u.id, name, ms());
    return { account, following: true };
  });
  route('DELETE', '/api/ig/follows/:username', ({ u, params }) => {
    q('DELETE FROM ig_follows WHERE user_id = ? AND username = ?').run(u.id, igName(decodeURIComponent(params.username)));
    return { following: false };
  });
  route('GET', '/api/ig/u/:username', ({ u, params }) => {
    const name = igName(decodeURIComponent(params.username));
    const account = ig.account(name);
    if (!account) throw new HttpError(404, 'Not found.');
    return { account, following: igFollowing(u.id).has(name), posts: ig.recent(name, 1) }; // just their latest post
  });

  route('GET', '/api/search', ({ u, url }) => {
    requireSearch(u);
    if (!limiter.allow(`search:${u.id}`, 120, 3600_000)) throw new HttpError(429, 'Lots of searching. Try again in a bit.');
    const term = String(url.searchParams.get('q') || '').trim().replace(/^@/, '').slice(0, 40);
    if (term.length < 2) return { results: [] };
    const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const rows = q(`SELECT u.* FROM users u
      WHERE u.id != $me
        AND (u.username = $exact COLLATE NOCASE OR (u.searchable = 1 AND (u.username LIKE $like ESCAPE '\\' OR u.display_name LIKE $like ESCAPE '\\')))
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $me AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $me))
      ORDER BY (u.username = $exact COLLATE NOCASE) DESC, u.display_name COLLATE NOCASE LIMIT 20`).all({ me: u.id, exact: term, like });
    return { results: rows.map((r) => ({ ...userDTO(r, u.id), relation: relation(u.id, r.id) })) };
  });

  route('POST', '/api/follows', async ({ req, u }) => {
    if (!limiter.allow(`follow:${u.id}`, 200, DAY)) throw new HttpError(429, 'That’s a lot of following for one day.');
    const b = await json(req);
    const t = b.userId ? userById(Number(b.userId)) : q('SELECT * FROM users WHERE username = ?').get(String(b.username || '').replace(/^@/, ''));
    if (!t || t.id === u.id || blockedEither(u.id, t.id)) throw new HttpError(404, 'No one by that name.');
    if (!q('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(u.id, t.id) && followCount(u.id) >= R.FOLLOW_SOFT_CAP) {
      throw bad(`You follow ${R.FOLLOW_SOFT_CAP} accounts already. Unfollow someone first: following more never makes Finite better.`);
    }
    const status = t.follow_mode === 'open' ? 'active' : 'pending';
    q('INSERT INTO follows (follower_id, followee_id, status, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').run(u.id, t.id, status, ms());
    return { relation: relation(u.id, t.id) };
  });

  route('DELETE', '/api/follows/:id', ({ u, params }) => {
    q('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(u.id, Number(params.id));
    return { ok: true };
  });

  route('GET', '/api/follows', ({ u }) => {
    const list = (sql) => q(sql).all(u.id).map((r) => ({ ...userDTO(r, u.id), relation: relation(u.id, r.id) }));
    return {
      following: list(`SELECT u.* FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? AND f.status = 'active' ORDER BY u.display_name COLLATE NOCASE`),
      requested: list(`SELECT u.* FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC`),
      followers: list(`SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND f.status = 'active' ORDER BY u.display_name COLLATE NOCASE`),
      requests: list(`SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC`),
    };
  });

  route('POST', '/api/follows/requests/:id/accept', ({ u, params }) => {
    const r = q("UPDATE follows SET status = 'active' WHERE follower_id = ? AND followee_id = ? AND status = 'pending'").run(Number(params.id), u.id);
    if (!r.changes) throw bad('That request is gone.');
    return { ok: true };
  });
  route('DELETE', '/api/follows/requests/:id', ({ u, params }) => {
    q("DELETE FROM follows WHERE follower_id = ? AND followee_id = ? AND status = 'pending'").run(Number(params.id), u.id);
    return { ok: true };
  });
  route('DELETE', '/api/followers/:id', ({ u, params }) => {
    q('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(Number(params.id), u.id);
    return { ok: true };
  });

  // ---------- your circle: in person, or a personal invite you confirm ----------

  const SLOT_MS = 30_000;
  const sign = (uid, slot) => crypto.createHmac('sha256', secret).update(`circle|${uid}|${slot}`).digest('base64url').slice(0, 22);
  /** The in-person code: changes every 30 seconds, so you have to be together to use it. */
  function circleCode(uid) {
    const slot = Math.floor(ms() / SLOT_MS);
    return { token: `${uid}.${slot}.${sign(uid, slot)}`, expiresAt: (slot + 1) * SLOT_MS };
  }
  function checkCircleCode(token) {
    const m = String(token || '').match(/^(\d+)\.(\d+)\.([\w-]{22})$/);
    if (!m) return null;
    const [, uid, slot, sig] = m;
    const cur = Math.floor(ms() / SLOT_MS);
    if (!(+slot === cur || +slot === cur - 1)) return null; // this slot or the one just before
    const want = sign(+uid, +slot);
    if (!crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
    return userById(+uid) || null;
  }
  function takeHold(code) {
    const h = q('SELECT * FROM circle_holds WHERE code = ?').get(String(code || ''));
    if (!h || h.expires_at < ms()) return null;
    q('DELETE FROM circle_holds WHERE code = ?').run(h.code);
    return h;
  }

  route('GET', '/api/circle/code', ({ req, u }) => {
    const c = circleCode(u.id);
    return { ...c, url: `${origin(req)}/c/${c.token}`, slotMs: SLOT_MS };
  });

  // Scanning a code (signed in or not) turns it into a 15-minute hold, so someone new can sign up first.
  route('POST', '/api/circle/hold', { auth: 'none' }, async ({ req }) => {
    rate(req, 'circlehold', 60, 3600_000);
    const b = await json(req);
    const inviter = checkCircleCode(b.token);
    if (!inviter) throw bad('That code has changed. Ask them to show it again; it refreshes every 30 seconds.');
    const code = A.token(16);
    q('INSERT INTO circle_holds (code, inviter_id, expires_at) VALUES (?, ?, ?)').run(code, inviter.id, ms() + 15 * 60_000);
    return { hold: code, inviter: { displayName: inviter.display_name, username: inviter.username } };
  });

  route('POST', '/api/circle/join', async ({ req, u }) => {
    const b = await json(req);
    const h = takeHold(b.hold);
    if (!h) throw bad('That code has expired. Scan it again.');
    tx(db, () => befriend(h.inviter_id, u.id));
    return { user: userDTO(userById(h.inviter_id), u.id) };
  });

  route('GET', '/api/circle/requests', ({ u }) => ({
    toConfirm: q('SELECT u.* FROM circle_requests r JOIN users u ON u.id = r.joiner_id WHERE r.inviter_id = ? ORDER BY r.created_at DESC').all(u.id).map((x) => userDTO(x, u.id)),
    waiting: q('SELECT u.* FROM circle_requests r JOIN users u ON u.id = r.inviter_id WHERE r.joiner_id = ? ORDER BY r.created_at DESC').all(u.id).map((x) => userDTO(x, u.id)),
  }));
  route('POST', '/api/circle/requests/:id/confirm', ({ u, params }) => {
    const j = Number(params.id);
    if (!q('SELECT 1 FROM circle_requests WHERE inviter_id = ? AND joiner_id = ?').get(u.id, j)) throw bad('That request is gone.');
    tx(db, () => befriend(u.id, j));
    return { ok: true };
  });
  route('DELETE', '/api/circle/requests/:id', ({ u, params }) => {
    const o = Number(params.id);
    q('DELETE FROM circle_requests WHERE (inviter_id = ? AND joiner_id = ?) OR (inviter_id = ? AND joiner_id = ?)').run(u.id, o, o, u.id);
    return { ok: true };
  });
  // Already on Finite and got a personal invite: same "is this them?" step for the inviter.
  route('POST', '/api/invite/:code/accept', ({ u, params }) => {
    const inv = validInvite(params.code);
    if (!inv) throw bad('That invite has expired. Ask for a fresh one.');
    if (inv.inviter_id === u.id) throw bad('That’s your own invite. Send it to someone you know.');
    if (blockedEither(inv.inviter_id, u.id)) throw new HttpError(404, 'Not found.');
    tx(db, () => {
      q('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ?').run(u.id, ms(), inv.code);
      if (!isFriend(inv.inviter_id, u.id)) q('INSERT OR IGNORE INTO circle_requests (inviter_id, joiner_id, created_at) VALUES (?, ?, ?)').run(inv.inviter_id, u.id, ms());
    });
    return { inviter: userDTO(userById(inv.inviter_id), u.id), waitingForConfirm: !isFriend(inv.inviter_id, u.id) };
  });

  // ---------- comments: circles only, no counts, no likes ----------

  route('GET', '/api/posts/:id/comments', ({ u, params }) => {
    const p = q('SELECT * FROM posts WHERE id = ?').get(Number(params.id));
    if (!p || !canComment(u.id, p)) throw new HttpError(404, 'Not found.');
    const rows = q(`SELECT c.*, u.username, u.display_name, u.avatar_photo, u.bio, u.birthday, u.id AS uid FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.post_id = ? AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = c.user_id) OR (b.blocker_id = c.user_id AND b.blocked_id = ?))
      ORDER BY c.created_at`).all(p.id, u.id, u.id);
    return { comments: rows.map((c) => ({ id: c.id, text: c.text, at: c.created_at, user: userDTO(userById(c.user_id), u.id), mine: c.user_id === u.id, canDelete: c.user_id === u.id || p.user_id === u.id })) };
  });
  route('POST', '/api/posts/:id/comments', async ({ req, u, params }) => {
    if (!limiter.allow(`comment:${u.id}`, 100, DAY)) throw new HttpError(429, 'That’s a lot of comments today. Maybe call them?');
    const p = q('SELECT * FROM posts WHERE id = ?').get(Number(params.id));
    if (!p || !canComment(u.id, p)) throw new HttpError(403, 'Only people in their circle can comment.');
    const b = await json(req);
    const text = str(b.text, 500, 'Comment');
    if (!text) throw bad('Write something first.');
    const id = Number(q('INSERT INTO comments (post_id, user_id, text, created_at) VALUES (?, ?, ?, ?)').run(p.id, u.id, text, ms()).lastInsertRowid);
    return { id };
  });
  route('DELETE', '/api/comments/:id', ({ u, params }) => {
    const c = q('SELECT c.*, p.user_id AS owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?').get(Number(params.id));
    if (!c || (c.user_id !== u.id && c.owner !== u.id)) throw new HttpError(404, 'Not found.');
    q('DELETE FROM comments WHERE id = ?').run(c.id);
    return { ok: true };
  });

  // ---------- safety: block, report, delete your account ----------

  route('POST', '/api/blocks', async ({ req, u }) => {
    const b = await json(req);
    const t = b.userId ? userById(Number(b.userId)) : q('SELECT * FROM users WHERE username = ?').get(String(b.username || ''));
    if (!t || t.id === u.id) throw new HttpError(404, 'Not found.');
    tx(db, () => {
      q('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').run(u.id, t.id, ms());
      q('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(u.id, t.id, t.id, u.id);
      q('DELETE FROM follows WHERE (follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?)').run(u.id, t.id, t.id, u.id);
      q('DELETE FROM circle_requests WHERE (inviter_id = ? AND joiner_id = ?) OR (inviter_id = ? AND joiner_id = ?)').run(u.id, t.id, t.id, u.id);
      q('DELETE FROM circle_members WHERE user_id = ? AND circle_id IN (SELECT id FROM circles WHERE owner_id = ?)').run(t.id, u.id);
      q('DELETE FROM circle_members WHERE user_id = ? AND circle_id IN (SELECT id FROM circles WHERE owner_id = ?)').run(u.id, t.id);
    });
    return { ok: true };
  });
  route('GET', '/api/blocks', ({ u }) => q('SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC').all(u.id)
    .map((r) => ({ id: r.id, username: r.username, displayName: r.display_name })));
  route('DELETE', '/api/blocks/:id', ({ u, params }) => {
    q('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(u.id, Number(params.id));
    return { ok: true };
  });

  route('POST', '/api/reports', async ({ req, u }) => {
    if (!limiter.allow(`report:${u.id}`, 50, DAY)) throw new HttpError(429, 'Thanks. That’s plenty of reports for today.');
    const b = await json(req);
    if (!['post', 'comment', 'user'].includes(b.kind)) throw bad('Report a post, a comment or a person.');
    const ref = Number(b.id);
    const exists = b.kind === 'post' ? canSee(u.id, q('SELECT * FROM posts WHERE id = ?').get(ref))
      : b.kind === 'comment' ? !!q('SELECT 1 FROM comments WHERE id = ?').get(ref) : !!userById(ref);
    if (!exists) throw new HttpError(404, 'Not found.');
    q('INSERT INTO reports (reporter_id, kind, ref, reason, created_at) VALUES (?, ?, ?, ?, ?)').run(u.id, b.kind, ref, str(b.reason, 300, 'Reason') || '', ms());
    return { ok: true };
  });

  const adminOnly = (u) => { if (!u.is_admin) throw new HttpError(404, 'Not found.'); };
  route('GET', '/api/admin/reports', ({ u }) => {
    adminOnly(u);
    return q('SELECT * FROM reports WHERE resolved_at IS NULL ORDER BY created_at DESC LIMIT 200').all().map((r) => {
      let what = null;
      if (r.kind === 'post') { const p = q('SELECT * FROM posts WHERE id = ?').get(r.ref); what = p && { caption: p.caption, author: userById(p.user_id)?.username, photo: q('SELECT id FROM photos WHERE post_id = ? ORDER BY idx LIMIT 1').get(p.id)?.id }; }
      if (r.kind === 'comment') { const c = q('SELECT * FROM comments WHERE id = ?').get(r.ref); what = c && { text: c.text, author: userById(c.user_id)?.username }; }
      if (r.kind === 'user') { const x = userById(r.ref); what = x && { username: x.username, displayName: x.display_name, bio: x.bio }; }
      return { id: r.id, kind: r.kind, ref: r.ref, reason: r.reason, at: r.created_at, reporter: userById(r.reporter_id)?.username ?? null, what };
    });
  });
  route('POST', '/api/admin/reports/:id', async ({ req, u, params }) => {
    adminOnly(u);
    const b = await json(req);
    const r = q('SELECT * FROM reports WHERE id = ?').get(Number(params.id));
    if (!r) throw new HttpError(404, 'Not found.');
    if (b.action === 'remove') {
      if (r.kind === 'post') removePost(r.ref);
      else if (r.kind === 'comment') q('DELETE FROM comments WHERE id = ?').run(r.ref);
      else if (r.kind === 'user' && r.ref !== u.id) deleteUser(r.ref);
    }
    q('UPDATE reports SET resolved_at = ? WHERE id = ? OR (kind = ? AND ref = ? AND resolved_at IS NULL)').run(ms(), r.id, r.kind, r.ref);
    return { ok: true };
  });

  function removePost(id) {
    const photos = q('SELECT id FROM photos WHERE post_id = ?').all(id);
    q('DELETE FROM posts WHERE id = ?').run(id);
    for (const ph of photos) fs.rmSync(path.join(photoDir, `${ph.id}.jpg`), { force: true });
    if (photos.length) q('DELETE FROM photos WHERE post_id IS NULL AND id IN (' + photos.map(() => '?').join(',') + ')').run(...photos.map((x) => x.id));
  }
  function deleteUser(id) {
    const photos = q('SELECT id FROM photos WHERE owner_id = ?').all(id);
    tx(db, () => {
      q('DELETE FROM photos WHERE owner_id = ?').run(id);
      q('DELETE FROM users WHERE id = ?').run(id); // everything else goes with it (ON DELETE CASCADE)
    });
    for (const ph of photos) fs.rmSync(path.join(photoDir, `${ph.id}.jpg`), { force: true });
  }

  // Deleting your account removes your posts, photos, comments, likes, follows, circle and devices.
  route('DELETE', '/api/me', async ({ req, res, u }) => {
    const b = await json(req);
    if (!A.verifyPassword(String(b.password || ''), u.pass_hash)) throw new HttpError(401, 'That password isn’t right.');
    deleteUser(u.id);
    res.setHeader('Set-Cookie', 'finite_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    return { ok: true };
  });

  route('GET', '/api/friends', ({ u }) => q(`SELECT u.*, f.created_at AS since FROM friendships f JOIN users u ON u.id = f.friend_id
    WHERE f.user_id = ? ORDER BY u.display_name COLLATE NOCASE`).all(u.id).map((r) => ({ ...userDTO(r, u.id), since: r.since })));

  route('DELETE', '/api/friends/:id', ({ u, params }) => {
    const fid = Number(params.id);
    tx(db, () => {
      q('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(u.id, fid, fid, u.id);
      q('DELETE FROM circle_members WHERE user_id = ? AND circle_id IN (SELECT id FROM circles WHERE owner_id = ?)').run(fid, u.id);
      q('DELETE FROM circle_members WHERE user_id = ? AND circle_id IN (SELECT id FROM circles WHERE owner_id = ?)').run(u.id, fid);
    });
    return { ok: true };
  });

  route('POST', '/api/invites', ({ req, u }) => {
    if (!limiter.allow(`invite:${u.id}`, 30, DAY)) throw new HttpError(429, 'That’s a lot of invites for one day.');
    const code = A.code(8);
    q('INSERT INTO invites (code, inviter_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(code, u.id, ms(), ms() + DAY);
    return { code, url: `${origin(req)}/i/${code}`, expiresInHours: 24 };
  });

  route('GET', '/api/invites', ({ u }) => q('SELECT code, created_at AS createdAt, expires_at AS expiresAt FROM invites WHERE inviter_id = ? AND used_by IS NULL AND expires_at > ? ORDER BY created_at DESC').all(u.id, ms()));

  // Circles & shared albums
  function circleDTO(c, uid) {
    const members = q('SELECT u.* FROM circle_members m JOIN users u ON u.id = m.user_id WHERE m.circle_id = ?').all(c.id).map((m) => userDTO(m, uid));
    return { id: c.id, name: c.name, albumTitle: c.album_title, members };
  }
  route('GET', '/api/circles', ({ u }) => ({
    mine: q('SELECT * FROM circles WHERE owner_id = ? ORDER BY name').all(u.id).map((c) => circleDTO(c, u.id)),
    // Albums you belong to. Members see the album title, never the owner's private circle name.
    albums: q(`SELECT c.*, o.display_name AS owner_name FROM circles c JOIN circle_members m ON m.circle_id = c.id JOIN users o ON o.id = c.owner_id
      WHERE m.user_id = ? AND c.album_title IS NOT NULL`).all(u.id).map((c) => ({ id: c.id, albumTitle: c.album_title, ownerName: c.owner_name })),
  }));

  async function saveCircle(u, b, id) {
    const name = str(b.name, 40, 'Circle name');
    if (!name) throw bad('Give the circle a name only you will see.');
    const albumTitle = b.albumTitle ? str(b.albumTitle, 60, 'Album title') : null;
    const members = Array.isArray(b.memberIds) ? [...new Set(b.memberIds.map(Number))] : [];
    for (const m of members) if (!isFriend(u.id, m) || m === u.id) throw bad('Circles can only include your friends.');
    return tx(db, () => {
      let cid = id;
      if (cid) q('UPDATE circles SET name = ?, album_title = ? WHERE id = ? AND owner_id = ?').run(name, albumTitle, cid, u.id);
      else cid = Number(q('INSERT INTO circles (owner_id, name, album_title, created_at) VALUES (?, ?, ?, ?)').run(u.id, name, albumTitle, ms()).lastInsertRowid);
      q('DELETE FROM circle_members WHERE circle_id = ?').run(cid);
      for (const m of members) q('INSERT INTO circle_members VALUES (?, ?)').run(cid, m);
      return circleDTO(q('SELECT * FROM circles WHERE id = ?').get(cid), u.id);
    });
  }
  route('POST', '/api/circles', async ({ req, u }) => saveCircle(u, await json(req), null));
  route('PUT', '/api/circles/:id', async ({ req, u, params }) => {
    if (!q('SELECT 1 FROM circles WHERE id = ? AND owner_id = ?').get(Number(params.id), u.id)) throw new HttpError(404, 'Not found.');
    return saveCircle(u, await json(req), Number(params.id));
  });
  route('DELETE', '/api/circles/:id', ({ u, params }) => {
    q('DELETE FROM circles WHERE id = ? AND owner_id = ?').run(Number(params.id), u.id);
    return { ok: true };
  });
  route('GET', '/api/albums/:id', ({ u, params }) => {
    const c = q('SELECT * FROM circles WHERE id = ?').get(Number(params.id));
    if (!c || !c.album_title || !inCircle(c.id, u.id)) throw new HttpError(404, 'Not found.');
    const { settings } = settingsOf(u);
    const ld = RD.lastDelivery(now(), u.tz, settings.deliveries).getTime();
    const items = q('SELECT * FROM posts WHERE album_circle_id = ? ORDER BY created_at DESC').all(c.id)
      .filter((p) => p.user_id === u.id || p.created_at < ld)
      .map((p) => ({ id: p.id, cover: `/photos/${q('SELECT id FROM photos WHERE post_id = ? ORDER BY idx LIMIT 1').get(p.id)?.id}`, by: userById(p.user_id).display_name,
        seen: p.user_id === u.id || !!q('SELECT 1 FROM views WHERE user_id = ? AND post_id = ?').get(u.id, p.id) }));
    return { id: c.id, title: c.album_title, owner: userById(c.owner_id).display_name, items };
  });

  // ---------- devices: Longform on the Mac, and the phone share shortcut ----------

  route('POST', '/api/device/pair-code', ({ u }) => {
    if (!limiter.allow(`pair:${u.id}`, 20, 3600_000)) throw new HttpError(429, 'Too many codes. Try again later.');
    const c = A.code(6);
    q('INSERT INTO pair_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)').run(A.sha256(c), u.id, ms() + 10 * 60_000);
    return { code: c, expiresAt: new Date(ms() + 10 * 60_000).toISOString() };
  });

  route('POST', '/api/device/link', { auth: 'none' }, async ({ req }) => {
    rate(req, 'link', 10, 15 * 60_000);
    const b = await json(req);
    const ch = A.sha256(String(b.code || '').toUpperCase().trim());
    const pc = q('SELECT * FROM pair_codes WHERE code_hash = ?').get(ch);
    if (!pc || pc.used || pc.expires_at < ms()) throw bad('That code has expired or was already used. Make a new one in Finite.');
    q('UPDATE pair_codes SET used = 1 WHERE code_hash = ?').run(ch);
    const tok = A.token();
    const id = A.token(9);
    q('INSERT INTO devices (id, user_id, name, kind, token_hash, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, pc.user_id, str(String(b.name || 'Mac').slice(0, 60), 60, 'Name') || 'Mac', 'mac', A.sha256(tok), ms(), ms());
    return { token: tok, deviceId: id, host: new URL(origin(req)).hostname };
  });

  route('POST', '/api/device/heartbeat', { auth: 'mac' }, async ({ req, device }) => {
    const b = await json(req);
    const health = { version: str(String(b.version || ''), 20, 'v'), blocked: Number(b.blocked) || 0, hostsOK: !!b.hostsOK, pfOK: !!b.pfOK };
    q('UPDATE devices SET health = ? WHERE id = ?').run(JSON.stringify(health), device.id);
    return { ok: true };
  });

  route('POST', '/api/device/summary', { auth: 'mac' }, async ({ req, device }) => {
    const b = await json(req);
    if (!Array.isArray(b.days) || b.days.length > 31) throw bad('Bad summary.');
    for (const d of b.days) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date)) || !Number.isInteger(d.reaches) || d.reaches < 0 || d.reaches > 100000) continue;
      const interval = Number.isInteger(d.intervalSec) && d.intervalSec >= 0 ? d.intervalSec : null;
      q(`INSERT INTO mac_days (user_id, date, reaches, interval_sec, top_target, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, date) DO UPDATE SET reaches = excluded.reaches, interval_sec = excluded.interval_sec, top_target = excluded.top_target, updated_at = excluded.updated_at`)
        .run(device.user_id, d.date, d.reaches, interval, d.topTarget ? String(d.topTarget).slice(0, 60) : null, ms());
    }
    return { ok: true };
  });

  route('GET', '/api/device/summary', { auth: 'mac' }, ({ device }) => {
    const u = userById(device.user_id);
    const { settings: s } = settingsOf(u);
    const n = now();
    const unseen = viewsToday(u) < s.dailyLimit ? unseenDelivered(u, s, 200) : [];
    return {
      unseen: unseen.length, friendsPosted: new Set(unseen.map((p) => p.user_id)).size, caughtUp: unseen.length === 0,
      nextDelivery: RD.nextDelivery(n, u.tz, s.deliveries)?.toISOString(), bedtime: R.isBedtime(n, u.tz, s.bedtime),
      idea: suggestions(u, 0)[0]?.text ?? null,
      doneToday: q('SELECT COUNT(*) AS n FROM instead_done WHERE user_id = ? AND local_day = ?').get(u.id, today(u)).n,
      plansToday: plansFor(u).filter((p) => !p.mine && R.today(new Date(p.startsAt), u.tz) === today(u)).length,
    };
  });

  route('DELETE', '/api/device/self', { auth: 'device' }, ({ device }) => {
    q('DELETE FROM devices WHERE id = ?').run(device.id);
    return { ok: true };
  });

  route('GET', '/api/devices', ({ u }) => q('SELECT id, name, kind, created_at AS createdAt, last_seen AS lastSeen, health FROM devices WHERE user_id = ? ORDER BY created_at').all(u.id)
    .map((d) => ({ ...d, health: d.health ? JSON.parse(d.health) : null })));
  route('DELETE', '/api/devices/:id', ({ u, params }) => {
    q('DELETE FROM devices WHERE id = ? AND user_id = ?').run(params.id, u.id);
    return { ok: true };
  });

  route('GET', '/api/mac', ({ u }) => {
    const mac = q("SELECT * FROM devices WHERE user_id = ? AND kind = 'mac' ORDER BY last_seen DESC").all(u.id);
    return {
      linked: mac.length > 0,
      devices: mac.map((d) => ({ id: d.id, name: d.name, lastSeen: d.last_seen, health: d.health ? JSON.parse(d.health) : null })),
      days: q('SELECT date, reaches, interval_sec AS intervalSec, top_target AS topTarget FROM mac_days WHERE user_id = ? ORDER BY date DESC LIMIT 14').all(u.id),
    };
  });

  route('POST', '/api/share-token', async ({ req, u }) => {
    const b = await json(req);
    const tok = A.token();
    const id = A.token(9);
    q('INSERT INTO devices (id, user_id, name, kind, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, u.id, str(String(b.name || 'Phone share shortcut').slice(0, 60), 60, 'Name'), 'share', A.sha256(tok), ms());
    return { token: tok, deviceId: id, endpoint: `${origin(req)}/api/outside/save`, todayEndpoint: `${origin(req)}/api/today/push` };
  });

  // ---------- Outside ----------

  route('GET', '/api/outside', ({ u }) => outside(u));

  route('POST', '/api/outside/seen', async ({ req, u }) => {
    const b = await json(req);
    const o = outside(u);
    if (o.state === 'timeup' || o.state === 'bedtime') throw new HttpError(429, 'Outside time is up for today.', { state: o.state });
    q('INSERT OR IGNORE INTO item_seen VALUES (?, ?)').run(u.id, Number(b.itemId));
    return { ok: true };
  });

  route('GET', '/api/sources', ({ u }) => q(`SELECT s.id, s.title, s.feed_url AS feedUrl, s.site_url AS siteUrl, s.last_error AS lastError, s.last_fetch AS lastFetch
    FROM user_sources us JOIN sources s ON s.id = us.source_id WHERE us.user_id = ? ORDER BY s.title`).all(u.id));
  route('GET', '/api/sources/suggested', () => F.SUGGESTED);

  route('POST', '/api/sources', async ({ req, u }) => {
    if (!limiter.allow(`source:${u.id}`, 30, 3600_000)) throw new HttpError(429, 'Too many tries. Try again later.');
    const b = await json(req);
    const count = q('SELECT COUNT(*) AS n FROM user_sources WHERE user_id = ?').get(u.id).n;
    if (count >= MAX_SOURCES) throw bad(`Up to ${MAX_SOURCES} sources. Fewer, better sources is the point.`);
    let found;
    try { found = await F.discover(String(b.url || ''), fetcher); }
    catch (e) { throw bad(e instanceof F.FetchError ? e.message : 'Couldn’t read that feed.'); }
    let src = q('SELECT * FROM sources WHERE feed_url = ?').get(found.feedUrl);
    if (!src) {
      const id = Number(q('INSERT INTO sources (feed_url, title, site_url, last_fetch) VALUES (?, ?, ?, ?)').run(found.feedUrl, found.feed.title, found.feed.siteUrl, ms()).lastInsertRowid);
      src = q('SELECT * FROM sources WHERE id = ?').get(id);
      const ins = q('INSERT OR IGNORE INTO source_items (source_id, guid, title, link, summary, published_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const it of found.feed.items) ins.run(src.id, it.guid, it.title, it.link, it.summary, it.published, ms());
    }
    q('INSERT OR IGNORE INTO user_sources VALUES (?, ?, ?)').run(u.id, src.id, ms());
    const { settings } = settingsOf(u);
    return { id: src.id, title: src.title, firstDelivery: RD.nextDelivery(now(), u.tz, settings.deliveries)?.toISOString() };
  });

  route('DELETE', '/api/sources/:id', ({ u, params }) => {
    q('DELETE FROM user_sources WHERE user_id = ? AND source_id = ?').run(u.id, Number(params.id));
    return { ok: true };
  });

  // Saving a link from any app on the phone: share-shortcut token or a session.
  route('POST', '/api/outside/save', { auth: 'share-or-session' }, async ({ req, u }) => {
    if (!limiter.allow(`save:${u.id}`, 60, 3600_000)) throw new HttpError(429, 'That’s a lot of saving. Try again later.');
    const b = await json(req);
    let url = String(b.url || '').trim();
    if (!url) url = (String(b.text || '').match(/https?:\/\/\S+/) || [''])[0];
    let parsed;
    try { parsed = new URL(url); } catch { throw bad('Share a link (http or https).'); }
    if (!/^https?:$/.test(parsed.protocol)) throw bad('Share a link (http or https).');
    if (q('SELECT COUNT(*) AS n FROM saved_links WHERE user_id = ? AND read_at IS NULL').get(u.id).n >= 200) throw bad('Your Saved list is full. Read or clear some first.');
    let title = str(String(b.title || '').slice(0, 200), 200, 'Title');
    if (!title) title = await F.pageTitle(parsed.href, fetcher);
    const id = Number(q('INSERT INTO saved_links (user_id, url, title, note, saved_at) VALUES (?, ?, ?, ?, ?)')
      .run(u.id, parsed.href, title, str(String(b.note || '').slice(0, 200), 200, 'Note'), ms()).lastInsertRowid);
    return { id, title, message: 'Saved to Finite. It’ll be in Outside, inside your daily time.' };
  });

  route('POST', '/api/outside/saved/:id/read', ({ u, params }) => {
    q('UPDATE saved_links SET read_at = ? WHERE id = ? AND user_id = ?').run(ms(), Number(params.id), u.id);
    return { ok: true };
  });
  route('DELETE', '/api/outside/saved/:id', ({ u, params }) => {
    q('DELETE FROM saved_links WHERE id = ? AND user_id = ?').run(Number(params.id), u.id);
    return { ok: true };
  });

  // ---------- HTTP plumbing ----------

  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

  function securityHeaders(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  }

  function sendJSON(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
  }

  function serveStatic(req, res, pathname) {
    let rel = decodeURIComponent(pathname);
    if (rel === '/' || !path.extname(rel)) rel = '/index.html';
    const file = path.normalize(path.join(publicDir, rel));
    if (!file.startsWith(publicDir + path.sep)) { res.writeHead(404); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      const ext = path.extname(file);
      res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || rel === '/sw.js' ? 'no-cache' : 'public, max-age=3600' });
      res.end(data);
    });
  }

  function serveFile(res, file, type, attachment) {
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not available yet.'); }
      const h = { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-cache' };
      if (attachment) h['Content-Disposition'] = `attachment; filename="${attachment}"`;
      res.writeHead(200, h);
      fs.createReadStream(file).pipe(res);
    });
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** Invite links get a real preview card in iMessage/WhatsApp/Messenger. */
  function serveInvite(req, res, code) {
    const inv = validInvite(code);
    const inviter = inv ? userById(inv.inviter_id) : null;
    const title = inviter ? `${inviter.display_name} invited you to Finite` : 'Finite';
    const desc = 'Photos from friends, delivered twice a day. No comments, no counts, no endless feed.';
    const img = `${origin(req)}/og/${encodeURIComponent(code)}`;
    const meta = `<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${esc(img)}"><meta property="og:type" content="website"><meta name="twitter:card" content="summary">`;
    const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8').replace('<!--og-->', meta).replace('<title>Finite</title>', `<title>${esc(title)}</title>`);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  }

  function serveOg(req, res, code) {
    const inv = validInvite(code);
    const inviter = inv ? userById(inv.inviter_id) : null;
    if (inviter?.avatar_photo) {
      const f = path.join(photoDir, `${inviter.avatar_photo}.jpg`);
      if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=600' }); return fs.createReadStream(f).pipe(res); }
    }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
    fs.createReadStream(path.join(publicDir, 'icons', 'icon-512.png')).pipe(res);
  }

  /** Instagram pictures, fetched by the server so your browser never talks to Meta. Cached on disk for a week. */
  async function serveIgImage(req, res, kind, a, b) {
    const u = sessionUser(req);
    let id; try { id = fromImgId(a); } catch { id = ''; }
    const src = u && id ? ig.imageSource(kind, id, b) : null;
    if (!src) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    fs.mkdirSync(igCache, { recursive: true });
    const file = path.join(igCache, crypto.createHash('sha256').update(src.split('?')[0]).digest('hex').slice(0, 32));
    const send = (buf) => { res.writeHead(200, { 'Content-Type': buf.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : buf[0] === 0x89 ? 'image/png' : buf.subarray(0, 3).toString() === 'GIF' ? 'image/gif' : 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }); res.end(buf); };
    if (fs.existsSync(file)) return send(fs.readFileSync(file));
    try {
      // SSRF-safe: other platforms' images can live on any server.
      const r = await F.safeFetch(src, { binary: true, maxBytes: 12 * 1024 * 1024, allowPrivate: allowPrivateFetch || !!instagram?.allowAnyImageHost });
      if (!/^image\//.test(r.contentType)) throw new Error('bad image');
      const buf = r.body;
      fs.writeFileSync(file, buf);
      return send(buf);
    } catch {
      res.writeHead(502, { 'Content-Type': 'text/plain' }); return res.end('Image unavailable');
    }
  }

  function servePhoto(req, res, id, u) {
    const ph = q('SELECT * FROM photos WHERE id = ?').get(id);
    let ok = false;
    if (ph && u) {
      if (ph.owner_id === u.id) ok = true;
      else if (ph.post_id) ok = canSee(u.id, q('SELECT * FROM posts WHERE id = ?').get(ph.post_id));
      else ok = !!q('SELECT 1 FROM users WHERE avatar_photo = ?').get(ph.id) && !blockedEither(u.id, ph.owner_id);
    }
    if (!ok) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(path.join(photoDir, `${ph.id}.jpg`)).on('error', () => res.end()).pipe(res);
  }

  async function handle(req, res) {
    securityHeaders(res);
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    try {
      if (p.startsWith('/api/')) {
        for (const r of routes) {
          if (r.method !== req.method) continue;
          const m = p.match(r.re);
          if (!m) continue;
          const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
          const ctx = { req, res, params, url };
          const isMutation = req.method !== 'GET';
          if (r.auth === 'session' || r.auth === 'share-or-session') {
            const dev = r.auth === 'share-or-session' ? deviceFromBearer(req, ['share']) : null;
            ctx.u = dev ? userById(dev.user_id) : sessionUser(req);
            if (!ctx.u) throw new HttpError(401, 'Please log in.');
            // CSRF: cookie-authenticated writes need our custom header (cross-site forms can't set it).
            if (!dev && isMutation && req.headers['x-finite'] !== '1') throw new HttpError(403, 'Missing request header.');
          } else if (r.auth === 'mac' || r.auth === 'device') {
            ctx.device = deviceFromBearer(req, r.auth === 'mac' ? ['mac'] : ['mac', 'share']);
            if (!ctx.device) throw new HttpError(401, 'This device is no longer linked.');
          } else if (isMutation && req.headers['x-finite'] !== '1' && !String(req.headers['x-finite-client'] || '').length) {
            throw new HttpError(403, 'Missing request header.');
          }
          const out = await r.fn(ctx);
          return sendJSON(res, 200, out ?? { ok: true });
        }
        throw new HttpError(404, 'Not found.');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
      let m;
      if ((m = p.match(/^\/photos\/([\w-]+)$/))) return servePhoto(req, res, m[1], sessionUser(req));
      if ((m = p.match(/^\/igimg\/(a|m)\/([^/]+)(?:\/(\d+))?$/))) return serveIgImage(req, res, m[1], m[2], m[3]);
      if ((m = p.match(/^\/i\/([A-Za-z0-9]+)$/))) return serveInvite(req, res, m[1]);
      // In-person circle codes: the phone camera opens this link; the app takes it from there.
      if ((m = p.match(/^\/c\/([\w.-]+)$/))) { res.writeHead(302, { Location: `/#/c/${m[1]}` }); return res.end(); }
      if ((m = p.match(/^\/og\/([A-Za-z0-9]+)$/))) return serveOg(req, res, m[1]);
      if (p === '/healthz') return sendJSON(res, 200, { ok: true });
      if (p === '/site' || p === '/site/') {
        // The marketing page is static (no user data), so it alone may use inline CSS/JS and its web font.
        res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'");
        return serveFile(res, path.join(publicDir, 'site', 'index.html'), 'text/html; charset=utf-8');
      }
      if (p === '/download/Longform.zip') {
        if (downloadURL) { res.writeHead(302, { Location: downloadURL }); return res.end(); }
        return serveFile(res, path.join(dataDir, 'downloads', 'Longform.zip'), 'application/zip', 'Longform.zip');
      }
      return serveStatic(req, res, p);
    } catch (e) {
      if (e instanceof HttpError) return sendJSON(res, e.status, { error: e.message, ...e.extra });
      log('error', req.method, p, e);
      return sendJSON(res, 500, { error: 'Something went wrong on our side.' });
    }
  }

  function cleanup() {
    const old = ms() - DAY;
    for (const ph of q('SELECT id FROM photos WHERE post_id IS NULL AND created_at < ? AND id NOT IN (SELECT avatar_photo FROM users WHERE avatar_photo IS NOT NULL)').all(old)) {
      fs.rmSync(path.join(photoDir, `${ph.id}.jpg`), { force: true });
      q('DELETE FROM photos WHERE id = ?').run(ph.id);
    }
    q('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    q('DELETE FROM pair_codes WHERE expires_at < ?').run(ms() - DAY);
  }

  return { handle, db, fetchAllSources, syncInstagram: () => ig.syncAll(), cleanup, close: () => db.close() };
}
