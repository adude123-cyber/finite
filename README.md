# Finite

Photos from friends, delivered twice a day. Likes only, no comments, no counts, and the feed ends.

Finite is a small, self-hosted, phone-friendly web app (installable PWA) for you and the people you invite. No email, no ads, no tracking, no dependencies: Node 24 built-ins only.

## Try it in one minute (on a Mac)

```sh
npm run seed     # demo friends, posts, a Memory, a birthday, a shared album
npm start        # http://localhost:8787  → log in as  you / finite-demo-pass
```

Fresh start: `rm -rf data && npm start`, then open the site; the first account becomes the admin.

## What's in it

| Finite keeps | Finite leaves out on purpose |
|---|---|
| Friends' photos, carousels up to 10, double-tap likes | Comments, DMs, like counts, follower counts |
| Filters, crop, brightness / contrast / warmth, alt text | Video, Reels, Stories, autoplay |
| Circles (choose who sees a post), shared albums | Algorithm, explore page, ads, suggested friends |
| Memories ("on this day", one a day), birthday nudges | Push notifications, streaks |
| Import your old posts from Instagram and Facebook | Endless scrolling |

**The rules that make it finite**
- **Deliveries.** Friends' new posts arrive at 8:00 and 18:00 in your time zone (choose 1–3 times).
- **Caught up is the end.** Only unseen posts from the last 3 days, one per screen, then "You're all caught up."
- **Daily limit.** 40 posts a day by default, counted on the server (60% visible for 1 s).
- **One post a day** per person. Shared-album additions don't count.
- **Bedtime.** Closed 23:00–06:00 by default.
- **The ratchet.** Stricter settings apply now; looser ones apply tomorrow.

**Outside**: a small, timed window onto the rest of the internet. Add RSS/Atom sources (news, blogs, Substack, YouTube channels, Bluesky, Mastodon) or save links from any phone app. It opens only once you're caught up on friends, items arrive with deliveries, text first, inside a daily time limit (15 min by default).

**Longform link**: pair the Longform Mac blocker with a 6-character code (Settings → Link your Mac). When you reach for a blocked feed on your Mac, Longform points you here instead, and your private Reach Interval appears on your profile.

## Hosting

Everything lives in `DATA_DIR` (SQLite database + photos). Back up that folder.

**Docker / Fly.io / Render / any VPS**

```sh
docker build -t finite .
docker run -d -p 8787:8787 -v finite-data:/data --restart unless-stopped finite
```

Put it behind HTTPS (Caddy, Fly, Render, or a Cloudflare tunnel); cookies are `Secure` when the request arrives over HTTPS. Phones need HTTPS to install the app and use the share target.

**Environment**

| Variable | Default | |
|---|---|---|
| `PORT` | 8787 | |
| `DATA_DIR` | `./data` | database and photos |
| `FINITE_NOW` | — | testing only: pretend the clock is this ISO time |

## Accounts without email

Signing up needs an invite link, a username and a password. You get a recovery code once; save it. If someone loses theirs, the admin can make a one-time reset link (Settings → Admin).

## Development

```sh
npm test         # rules, feeds, importer and API flow tests (node --test)
```

Layout: `server.js` (HTTP), `src/rules.js` (deliveries, bedtime, ratchet), `src/api.js` (routes), `src/db.js` (schema), `src/feeds.js` (RSS/Atom + safe fetch), `public/` (vanilla JS PWA: `app.js`, `editor.js`, `import.js`).
