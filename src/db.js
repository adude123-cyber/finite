import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function open(dataDir) {
  fs.mkdirSync(path.join(dataDir, 'photos'), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'finite.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      pass_hash TEXT NOT NULL,
      recovery_hash TEXT NOT NULL,
      tz TEXT NOT NULL DEFAULT 'UTC',
      avatar_photo TEXT,
      birthday TEXT,               -- 'MM-DD' or NULL
      is_admin INTEGER NOT NULL DEFAULT 0,
      settings TEXT NOT NULL DEFAULT '{}',
      pending TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invites (
      code TEXT PRIMARY KEY,
      inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      used_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS friendships (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, friend_id)
    );
    CREATE TABLE IF NOT EXISTS circles (
      id INTEGER PRIMARY KEY,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      album_title TEXT,            -- non-NULL when the circle has a shared album
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS circle_members (
      circle_id INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (circle_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      caption TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      circle_id INTEGER REFERENCES circles(id) ON DELETE CASCADE,  -- NULL = all friends
      album_circle_id INTEGER REFERENCES circles(id) ON DELETE CASCADE, -- set for shared-album items
      imported INTEGER NOT NULL DEFAULT 0,
      taken_at INTEGER,            -- original date for imports
      local_day TEXT NOT NULL,     -- poster's local day, for one-post-a-day
      created_at INTEGER NOT NULL,
      instead_text TEXT            -- set when the post shows something done instead of scrolling
    );
    CREATE INDEX IF NOT EXISTS posts_user ON posts(user_id, created_at);
    CREATE INDEX IF NOT EXISTS posts_created ON posts(created_at);
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,         -- random, unguessable
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
      idx INTEGER NOT NULL DEFAULT 0,
      alt TEXT NOT NULL DEFAULT '',
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      bytes INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS photos_post ON photos(post_id, idx);
    CREATE TABLE IF NOT EXISTS likes (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS views (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, post_id)
    );
    CREATE INDEX IF NOT EXISTS views_day ON views(user_id, day);
    CREATE TABLE IF NOT EXISTS cards_seen (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      day TEXT NOT NULL,
      PRIMARY KEY (user_id, kind, ref, day)
    );
    CREATE TABLE IF NOT EXISTS presence (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      area TEXT NOT NULL,          -- 'app' | 'outside'
      seconds INTEGER NOT NULL DEFAULT 0,
      last_ping INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day, area)
    );
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,          -- 'mac' (Longform) | 'share' (phone share shortcut)
      token_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      last_seen INTEGER,
      health TEXT
    );
    CREATE TABLE IF NOT EXISTS pair_codes (
      code_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS mac_days (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      reaches INTEGER NOT NULL,
      interval_sec INTEGER,
      top_target TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, date)
    );
    CREATE TABLE IF NOT EXISTS resets (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sources (
      id INTEGER PRIMARY KEY,
      feed_url TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      site_url TEXT,
      last_fetch INTEGER,
      last_error TEXT
    );
    CREATE TABLE IF NOT EXISTS user_sources (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      added_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, source_id)
    );
    CREATE TABLE IF NOT EXISTS source_items (
      id INTEGER PRIMARY KEY,
      source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      guid TEXT NOT NULL,
      title TEXT NOT NULL,
      link TEXT,
      summary TEXT NOT NULL DEFAULT '',
      published_at INTEGER,
      fetched_at INTEGER NOT NULL,
      UNIQUE (source_id, guid)
    );
    CREATE INDEX IF NOT EXISTS items_fetched ON source_items(source_id, fetched_at);
    CREATE TABLE IF NOT EXISTS item_seen (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES source_items(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, item_id)
    );
    CREATE TABLE IF NOT EXISTS saved_links (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      saved_at INTEGER NOT NULL,
      read_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS instead_done (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      idea_id TEXT,
      text TEXT NOT NULL,
      kind TEXT NOT NULL,
      minutes INTEGER NOT NULL DEFAULT 0,
      local_day TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS instead_done_user ON instead_done (user_id, local_day);
    CREATE TABLE IF NOT EXISTS instead_mine (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      idx INTEGER NOT NULL,
      text TEXT NOT NULL,
      PRIMARY KEY (user_id, idx)
    );
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      place TEXT NOT NULL DEFAULT '',
      starts_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS plan_joins (
      plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (plan_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS today_prefs (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      place_name TEXT, lat REAL, lon REAL,
      unit TEXT NOT NULL DEFAULT 'c',
      ics_url TEXT,                -- private calendar link: never sent back to the browser
      headlines INTEGER NOT NULL DEFAULT 1,
      show INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS today_links (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      idx INTEGER NOT NULL,
      label TEXT NOT NULL,
      url TEXT NOT NULL,
      PRIMARY KEY (user_id, idx)
    );
    CREATE TABLE IF NOT EXISTS today_pushed (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      local_day TEXT NOT NULL,     -- only shown on this day, then ignored
      events TEXT NOT NULL DEFAULT '[]',
      reminders TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS today_calendars (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      idx INTEGER NOT NULL,
      url TEXT NOT NULL,           -- private calendar link: never sent back to the browser
      PRIMARY KEY (user_id, idx)
    );
    CREATE TABLE IF NOT EXISTS app_prefs (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,          -- maps, music, books… (src/apps.js ROLES)
      app_id TEXT NOT NULL,
      PRIMARY KEY (user_id, role)
    );
    CREATE TABLE IF NOT EXISTS instead_prefs (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      share INTEGER NOT NULL DEFAULT 1
    );
    -- Following: one-way, anyone on Finite. Circle (friendships) stays mutual and invite-only.
    CREATE TABLE IF NOT EXISTS follows (
      follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'active',   -- 'active' | 'pending' (waiting for approval)
      created_at INTEGER NOT NULL,
      PRIMARY KEY (follower_id, followee_id)
    );
    CREATE INDEX IF NOT EXISTS follows_followee ON follows (followee_id, status);
    -- Someone joined through your personal invite; they're in your circle once you say yes.
    CREATE TABLE IF NOT EXISTS circle_requests (
      inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joiner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (inviter_id, joiner_id)
    );
    -- A scanned in-person code, held for 15 minutes so a new person can sign up first.
    CREATE TABLE IF NOT EXISTS circle_holds (
      code TEXT PRIMARY KEY,
      inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS comments_post ON comments (post_id, created_at);
    -- One session per delivery: open the app, scroll as long as you like, leave, wait for the next one.
    CREATE TABLE IF NOT EXISTS feed_sessions (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      delivery_at INTEGER NOT NULL,
      started_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      ended_at INTEGER,
      PRIMARY KEY (user_id, delivery_at)
    );
    CREATE TABLE IF NOT EXISTS blocks (
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (blocker_id, blocked_id)
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY,
      reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      kind TEXT NOT NULL,          -- 'post' | 'comment' | 'user'
      ref INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      resolved_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    -- Public Instagram accounts followed from Finite (no Instagram login for the follower).
    CREATE TABLE IF NOT EXISTS ig_accounts (
      username TEXT PRIMARY KEY, ig_id TEXT, name TEXT, bio TEXT, picture_url TEXT, fetched_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ig_media (
      id TEXT PRIMARY KEY, username TEXT NOT NULL, caption TEXT, photos TEXT NOT NULL, permalink TEXT,
      posted_at INTEGER NOT NULL, fetched_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ig_media_user ON ig_media(username, posted_at);
    CREATE TABLE IF NOT EXISTS ig_follows (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, username TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, username)
    );
    CREATE TABLE IF NOT EXISTS ig_seen (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, media_id)
    );
    CREATE TABLE IF NOT EXISTS friend_requests (
      from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (from_id, to_id)
    );
  `);
  // Additive migrations for databases made by earlier versions.
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  if (!cols('posts').includes('instead_text')) db.exec('ALTER TABLE posts ADD COLUMN instead_text TEXT');
  if (!cols('users').includes('follow_mode')) db.exec("ALTER TABLE users ADD COLUMN follow_mode TEXT NOT NULL DEFAULT 'open'");
  // Following is open by default (follow a company, a creator, a stranger); approving followers is opt-in.
  // Databases from the first 2.0 build defaulted to 'approve' before anyone could choose: open them once.
  if (!db.prepare("SELECT 1 FROM kv WHERE k = 'follow_open_default'").get()) {
    db.exec("UPDATE users SET follow_mode = 'open'; INSERT INTO kv (k, v) VALUES ('follow_open_default', '1')");
    db.exec("UPDATE follows SET status = 'active' WHERE status = 'pending'");
  }
  if (!cols('users').includes('searchable')) db.exec('ALTER TABLE users ADD COLUMN searchable INTEGER NOT NULL DEFAULT 1');
  if (!cols('posts').includes('audience')) {
    // Posts made before following existed were for friends only: they stay circle-only.
    db.exec("ALTER TABLE posts ADD COLUMN audience TEXT NOT NULL DEFAULT 'circle'");
  }
  if (!cols('invites').includes('confirm')) db.exec('ALTER TABLE invites ADD COLUMN confirm INTEGER NOT NULL DEFAULT 1');
  if (!cols('instead_done').includes('post_id')) db.exec('ALTER TABLE instead_done ADD COLUMN post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL');
  // Finite 2.1: archive, question posts, tags, keeps, free today, phone down, a year in photos.
  if (!cols('posts').includes('archived_at')) db.exec('ALTER TABLE posts ADD COLUMN archived_at INTEGER');
  if (!cols('posts').includes('kind')) db.exec("ALTER TABLE posts ADD COLUMN kind TEXT NOT NULL DEFAULT 'photo'");
  if (!cols('users').includes('down_until')) db.exec('ALTER TABLE users ADD COLUMN down_until INTEGER');
  if (!cols('users').includes('down_started')) db.exec('ALTER TABLE users ADD COLUMN down_started INTEGER');
  if (!cols('users').includes('year_public')) db.exec('ALTER TABLE users ADD COLUMN year_public INTEGER NOT NULL DEFAULT 1');
  db.exec(`
    CREATE TABLE IF NOT EXISTS post_tags (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending',   -- pending | shown | hidden (only the tagged person decides)
      created_at INTEGER NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS keeps (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, post_id)
    );
    -- Free today: one line to your circle, for today only. Letters (2.1) were retired in favour of this.
    DROP TABLE IF EXISTS letters;
    CREATE TABLE IF NOT EXISTS free_today (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      local_day TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS free_joins (
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      local_day TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (owner_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS year_picks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      year INTEGER NOT NULL, month INTEGER NOT NULL,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, year, month)
    );
  `);
  // One calendar link became up to three.
  db.exec(`INSERT OR IGNORE INTO today_calendars (user_id, idx, url) SELECT user_id, 0, ics_url FROM today_prefs WHERE ics_url IS NOT NULL;
           UPDATE today_prefs SET ics_url = NULL WHERE ics_url IS NOT NULL;`);
  return db;
}

/** Run fn inside a transaction. */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
