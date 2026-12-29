# Finite

Photos from friends, delivered every hour on the hour. Likes only, no comments, no counts, and the feed ends.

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
- **Deliveries.** Friends' new posts arrive every hour, on the hour. If nothing new has arrived since you last looked, Finite doesn't open its feed at all: it shows one quote and a Leave button (with small links to Post and Instead).
- **Caught up is the end.** Only unseen posts from the last 3 days, one per screen, then "You're all caught up."
- **Daily limit.** 40 posts a day by default, counted on the server (60% visible for 1 s).
- **One post a day** per person. Shared-album additions don't count.
- **Bedtime.** Closed 23:00–06:00 by default.
- **The ratchet.** Stricter settings apply now; looser ones apply tomorrow.

**Outside**: a small, timed window onto the rest of the internet. Add RSS/Atom sources (news, blogs, Substack, YouTube channels, Bluesky, Mastodon) or save links from any phone app. It opens only once you're caught up on friends, items arrive with deliveries, text first, inside a daily time limit (15 min by default).

**Longform link**: pair the Longform Mac blocker with a 6-character code (Settings → Link your Mac). When you reach for a blocked feed on your Mac, Longform points you here instead, and your private Reach Interval appears on your profile.

## iPhone and iPad app

`ios/` holds a native SwiftUI app for iPhone and iPad that uses this same server: Home and deliveries, posts and
comments, the composer with crop, Circle with the rotating QR code and a camera scanner, Free today, Instead, Phone down,
Settings and Screen Time blocking. See [ios/README.md](ios/README.md) to build and test it with Xcode.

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

## Instead (the other half of Finite)

Finite has two equal halves: **friends' photos** (delivered hourly, then the feed ends) and **Instead**, what to do with the time you got back.

- **Right now, you could…** three ideas picked for the time of day (move, make, read, people, outside, rest, learn), with 3 shuffles.
- **What friends are doing instead**: when a friend ticks something off, you see it (text only; turn it off in the Instead tab). Tap “Me too”.
- **A photo of real life**: after “I did this”, you can add a photo. It arrives with the next delivery and doesn't use your one daily post (max 3 a day).
- **Your own list**, a quick log, and **plans** friends can say “I'm in” to.
- With Longform linked, your Mac's reaches sit next to what you did instead, and each Urge Moment suggests one idea from here.

## Open signup, friend requests

Anyone can create an account (set `FINITE_INVITE_ONLY=1` to require invites). Add friends by username; they accept or ignore. Invite links still work and make you friends right away.

## Website and download

`/site` serves the typewriter landing page. Its button downloads `/download/Longform.zip`, which redirects to `FINITE_DOWNLOAD_URL` if set, or serves `$DATA_DIR/downloads/Longform.zip`. Build that zip with `~/Longform/scripts/package.sh`.

## Deploy

`render.yaml` deploys the Dockerfile on Render with a 1 GB persistent disk at `/data` (disks need a paid instance). Any host that runs a Docker image with a persistent volume at `/data` works the same way.

## Today card

One small card at the top of each delivery (and on Instead): weather for your town (Open-Meteo, never GPS), sunrise/sunset, your next few things today, reminders, and three headlines from your Outside sources. It also bends the Instead ideas toward the actual day: rain or extreme temperatures → indoor ideas; something on your calendar within 45 minutes → short ones; a clear sunset coming → watch it; a free evening → make a plan.

Calendar comes in two ways: a private iCalendar link (Google "secret address in iCal format", Outlook publish, iCloud public link), stored server-side and never sent back to the browser; or an iPhone Shortcut that posts just today's events and reminders to `/api/today/push` with a share key. Pushed items are shown only on the day they were sent.

Weather data: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). Its free API is for non-commercial use; a commercial Finite needs their paid plan.

## Posting

Pick up to 10 photos, crop (4:5, 1:1 or original; drag to position, pinch or slide to zoom), write a caption, share. No filters, no adjustments. Re-encoding in the browser strips EXIF, including GPS.

## Test run on GitHub Codespaces

`scripts/codespace-up.sh` (on your computer, with `gh auth refresh -h github.com -s codespace` done once) wakes or creates the Codespace, starts Finite, makes port 8787 public and prints an `https://…app.github.dev` address that works on every device. A Codespace sleeps after its idle timeout (30 minutes by default, up to 4 hours in your GitHub Codespaces settings) and visits to Finite don't count as activity, so run the script again when the address stops answering. Data lives in `/workspaces/finite-data` and survives sleeps. For something that stays up, deploy with `render.yaml` instead.

## Your apps and automations

- **Your apps** (Settings → Your apps): pick the app you use for maps, music, podcasts, books, long reads, languages, calls, moving, calm, recipes, puzzles and calendar. Instead ideas then link straight to them (“Read a chapter” → Libby, “Find a park nearby” → your maps), and places on your calendar open in your maps app. The catalog (about 70 apps, `src/apps.js`) uses each app's own web links, which open the installed app on a phone; Apple-only app links are shown only on Apple devices. Endless-feed apps are left out on purpose.
- **Calendars and to-dos**: up to three calendar links (Google, Outlook, iCloud, Proton, Fastmail, Yahoo, Todoist, TickTick, Nextcloud/CalDAV). To-dos (VTODO) due today or overdue by up to a week show as reminders.
- **Automations**: `POST /api/today/push` with a key from Today card → Create a key. Works from iPhone Shortcuts, Tasker, Zapier, IFTTT, Make or Home Assistant:

```json
{ "events": [{ "title": "Climbing", "start": "2026-12-17T18:30:00-05:00", "location": "The gym" }], "reminders": ["Return library book"] }
```

## Test mode: no deliveries

Set `FINITE_NO_DELIVERIES=1` and friends' posts (and Outside items) show up the moment they're posted instead of on the hour, and Home stays open when you're caught up instead of showing the quote page. Home shows a small “Test mode” label. In the Codespace: `scripts/codespace-up.sh test` turns it on and `scripts/codespace-up.sh normal` turns it off.

### Following public Instagram accounts

People can follow a public Instagram account (a shop, a band, a creator) from Finite's search by its exact username, without linking their own Instagram. Two ways Finite gets their latest photos:

- **Default, no setup:** Instagram's public profile embed page (`instagram.com/<username>/embed/`, the page websites use to show a profile). It lists an account's most recent posts (about six). Each account is fetched at most every 2 hours. It's unofficial to read, so Instagram can change or block it; `FINITE_IG_EMBED=0` turns it off.
- **Official, if you set it up:** Meta's Business Discovery API through one Instagram professional account owned by whoever runs this Finite. Set `FINITE_IG_TOKEN` and `FINITE_IG_USER_ID` (and optionally `FINITE_IG_GRAPH`, default `https://graph.facebook.com/v23.0`). Only public Creator and Business accounts.

Photos only (videos and Reels are skipped); private accounts can't be shown. Pictures are fetched by the server and cached in `DATA_DIR/igcache`, so people's phones never contact Instagram.

## Following accounts on other platforms

Search also accepts handles and links from other places. No developer account or login is needed for any of them; Finite reads only what each platform publishes for everyone:

- **Bluesky**: `name.bsky.social` or a `bsky.app/profile/…` link (public AppView API; name search too)
- **Mastodon, Pixelfed, Lemmy** and other fediverse servers: `@name@server` or a profile link (public API, then RSS or Lemmy feeds)
- **Threads**: `@name@threads.net` or a threads.net link, for accounts that turned on fediverse sharing (read through mastodon.social's public copy)
- **Tumblr**: `name.tumblr.com` (RSS)
- **YouTube**: a channel link or `@handle` (public video feed; Finite shows the still and title, never plays video)
- **Pinterest**: a profile or board link (RSS)
- **Vimeo, Letterboxd, Glass, Micro.blog**: a profile link (RSS)
- **Flickr**: a `flickr.com/photos/<id>@N00` link (public photo feed)
- **Nostr**: an `npub1…` key or a primal.net/njump.me profile link (public relays)
- **Any blog or website** with an RSS or Atom feed: paste its link

A plain name in search is tried on Instagram, Bluesky, Mastodon, Tumblr, YouTube, Pinterest, Letterboxd, Glass, Micro.blog and Vimeo at once.

X/Twitter, TikTok, Threads, Facebook, Snapchat and Reddit need an account or API key to read, so Finite says so instead.

Deliveries stay small however much you follow: your circle comes in full, everyone else only with their latest new post, at most 30 posts per delivery, and following is capped at 300 accounts. Profiles of people outside your circle show just their latest post.
