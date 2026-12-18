// The apps Finite can send you to: a catalog grouped by what they're for, the app you use for each
// role (maps, music, books…), and the link each Instead idea gets from those choices.
// Web links are the apps' own "universal links", so on a phone with the app installed they open the app.
// Entries marked `apple` are app links that only work on iPhone, iPad or Mac.
// Endless-feed apps are not here on purpose (and checkLink refuses them anyway).

export const ROLES = [
  { id: 'maps', name: 'Maps', hint: 'For places on your calendar and “find one nearby” ideas' },
  { id: 'music', name: 'Music', hint: 'For “put on a song” and “listen to an album”' },
  { id: 'podcasts', name: 'Podcasts', hint: 'For a podcast on a walk' },
  { id: 'books', name: 'Books', hint: 'For “read a chapter”' },
  { id: 'articles', name: 'Long reads', hint: 'For “read one long article”' },
  { id: 'language', name: 'Languages', hint: 'For “learn five words”' },
  { id: 'calls', name: 'Calls & messages', hint: 'For “call someone” and “text someone you miss”' },
  { id: 'fitness', name: 'Moving', hint: 'For runs, rides and yoga' },
  { id: 'calm', name: 'Calm', hint: 'For a guided meditation' },
  { id: 'recipes', name: 'Recipes', hint: 'For cooking and baking ideas' },
  { id: 'games', name: 'Puzzles', hint: 'For chess and crosswords' },
  { id: 'calendar', name: 'Calendar', hint: 'For “open your calendar” on the Today card' },
];

export const GROUPS = {
  maps: 'Maps', music: 'Music', podcasts: 'Podcasts & audio', books: 'Books', articles: 'Long reads & learning',
  language: 'Languages', calls: 'Calls & messages', notes: 'Notes & journaling', fitness: 'Moving & outdoors',
  calm: 'Calm', recipes: 'Cooking', games: 'Puzzles & games', calendar: 'Calendar & to-dos', making: 'Making things',
};

// search: a link template with {q}, for apps that can open straight to a search.
export const APPS = [
  { id: 'google-maps', name: 'Google Maps', group: 'maps', roles: ['maps'], url: 'https://www.google.com/maps', search: 'https://www.google.com/maps/search/?api=1&query={q}' },
  { id: 'apple-maps', name: 'Apple Maps', group: 'maps', roles: ['maps'], url: 'https://maps.apple.com/', search: 'https://maps.apple.com/?q={q}' },
  { id: 'waze', name: 'Waze', group: 'maps', roles: ['maps'], url: 'https://www.waze.com/live-map', search: 'https://waze.com/ul?q={q}' },
  { id: 'osm', name: 'OpenStreetMap', group: 'maps', roles: ['maps'], url: 'https://www.openstreetmap.org/', search: 'https://www.openstreetmap.org/search?query={q}' },
  { id: 'citymapper', name: 'Citymapper', group: 'maps', roles: [], url: 'https://citymapper.com/' },

  { id: 'spotify', name: 'Spotify', group: 'music', roles: ['music', 'podcasts'], url: 'https://open.spotify.com/', search: 'https://open.spotify.com/search/{q}' },
  { id: 'apple-music', name: 'Apple Music', group: 'music', roles: ['music'], url: 'https://music.apple.com/', search: 'https://music.apple.com/search?term={q}' },
  { id: 'youtube-music', name: 'YouTube Music', group: 'music', roles: ['music'], url: 'https://music.youtube.com/', search: 'https://music.youtube.com/search?q={q}' },
  { id: 'tidal', name: 'Tidal', group: 'music', roles: ['music'], url: 'https://listen.tidal.com/' },
  { id: 'amazon-music', name: 'Amazon Music', group: 'music', roles: ['music'], url: 'https://music.amazon.com/' },
  { id: 'deezer', name: 'Deezer', group: 'music', roles: ['music'], url: 'https://www.deezer.com/' },
  { id: 'bandcamp', name: 'Bandcamp', group: 'music', roles: ['music'], url: 'https://bandcamp.com/', search: 'https://bandcamp.com/search?q={q}' },

  { id: 'apple-podcasts', name: 'Apple Podcasts', group: 'podcasts', roles: ['podcasts'], url: 'https://podcasts.apple.com/' },
  { id: 'pocket-casts', name: 'Pocket Casts', group: 'podcasts', roles: ['podcasts'], url: 'https://play.pocketcasts.com/' },
  { id: 'overcast', name: 'Overcast', group: 'podcasts', roles: ['podcasts'], url: 'https://overcast.fm/' },
  { id: 'bbc-sounds', name: 'BBC Sounds', group: 'podcasts', roles: ['podcasts'], url: 'https://www.bbc.co.uk/sounds' },
  { id: 'audible', name: 'Audible', group: 'podcasts', roles: ['books'], url: 'https://www.audible.com/' },

  { id: 'libby', name: 'Libby', group: 'books', roles: ['books'], url: 'https://libbyapp.com/' },
  { id: 'kindle', name: 'Kindle', group: 'books', roles: ['books'], url: 'https://read.amazon.com/' },
  { id: 'apple-books', name: 'Apple Books', group: 'books', roles: ['books'], url: 'ibooks://', apple: true },
  { id: 'kobo', name: 'Kobo', group: 'books', roles: ['books'], url: 'https://www.kobo.com/' },
  { id: 'hoopla', name: 'Hoopla', group: 'books', roles: ['books'], url: 'https://www.hoopladigital.com/' },
  { id: 'storygraph', name: 'StoryGraph', group: 'books', roles: [], url: 'https://app.thestorygraph.com/' },
  { id: 'goodreads', name: 'Goodreads', group: 'books', roles: [], url: 'https://www.goodreads.com/' },
  { id: 'gutenberg', name: 'Project Gutenberg', group: 'books', roles: ['books'], url: 'https://www.gutenberg.org/' },

  { id: 'instapaper', name: 'Instapaper', group: 'articles', roles: ['articles'], url: 'https://www.instapaper.com/u' },
  { id: 'readwise', name: 'Readwise Reader', group: 'articles', roles: ['articles'], url: 'https://read.readwise.io/' },
  { id: 'longreads', name: 'Longreads', group: 'articles', roles: ['articles'], url: 'https://longreads.com/' },
  { id: 'wikipedia', name: 'Wikipedia (random)', group: 'articles', roles: ['articles'], url: 'https://en.wikipedia.org/wiki/Special:Random' },
  { id: 'poem-a-day', name: 'Poem-a-Day', group: 'articles', roles: [], url: 'https://poets.org/poem-a-day' },
  { id: 'khan', name: 'Khan Academy', group: 'articles', roles: [], url: 'https://www.khanacademy.org/' },
  { id: 'brilliant', name: 'Brilliant', group: 'articles', roles: [], url: 'https://brilliant.org/' },

  { id: 'duolingo', name: 'Duolingo', group: 'language', roles: ['language'], url: 'https://www.duolingo.com/' },
  { id: 'babbel', name: 'Babbel', group: 'language', roles: ['language'], url: 'https://my.babbel.com/' },
  { id: 'busuu', name: 'Busuu', group: 'language', roles: ['language'], url: 'https://www.busuu.com/' },
  { id: 'memrise', name: 'Memrise', group: 'language', roles: ['language'], url: 'https://app.memrise.com/' },
  { id: 'anki', name: 'AnkiWeb', group: 'language', roles: ['language'], url: 'https://ankiweb.net/' },

  { id: 'messages', name: 'Messages', group: 'calls', roles: ['calls'], url: 'sms:' },
  { id: 'phone', name: 'Phone', group: 'calls', roles: ['calls'], url: 'tel:' },
  { id: 'whatsapp', name: 'WhatsApp', group: 'calls', roles: ['calls'], url: 'whatsapp://' },
  { id: 'telegram', name: 'Telegram', group: 'calls', roles: ['calls'], url: 'tg://' },
  { id: 'facetime', name: 'FaceTime', group: 'calls', roles: ['calls'], url: 'facetime://', apple: true },

  { id: 'apple-notes', name: 'Notes', group: 'notes', roles: [], url: 'mobilenotes://', apple: true },
  { id: 'google-keep', name: 'Google Keep', group: 'notes', roles: [], url: 'https://keep.google.com/' },
  { id: 'notion', name: 'Notion', group: 'notes', roles: [], url: 'https://www.notion.so/' },
  { id: 'obsidian', name: 'Obsidian', group: 'notes', roles: [], url: 'obsidian://' },
  { id: 'day-one', name: 'Day One', group: 'notes', roles: [], url: 'dayone://' },
  { id: 'bear', name: 'Bear', group: 'notes', roles: [], url: 'bear://', apple: true },

  { id: 'strava', name: 'Strava', group: 'fitness', roles: ['fitness'], url: 'https://www.strava.com/dashboard' },
  { id: 'alltrails', name: 'AllTrails', group: 'fitness', roles: ['fitness'], url: 'https://www.alltrails.com/' },
  { id: 'komoot', name: 'Komoot', group: 'fitness', roles: ['fitness'], url: 'https://www.komoot.com/' },
  { id: 'down-dog', name: 'Down Dog', group: 'fitness', roles: ['fitness'], url: 'https://www.downdogapp.com/' },
  { id: 'peloton', name: 'Peloton', group: 'fitness', roles: ['fitness'], url: 'https://members.onepeloton.com/' },

  { id: 'headspace', name: 'Headspace', group: 'calm', roles: ['calm'], url: 'https://www.headspace.com/' },
  { id: 'calm-app', name: 'Calm', group: 'calm', roles: ['calm'], url: 'https://www.calm.com/' },
  { id: 'insight-timer', name: 'Insight Timer', group: 'calm', roles: ['calm'], url: 'https://insighttimer.com/' },

  { id: 'nyt-cooking', name: 'NYT Cooking', group: 'recipes', roles: ['recipes'], url: 'https://cooking.nytimes.com/', search: 'https://cooking.nytimes.com/search?q={q}' },
  { id: 'bbc-good-food', name: 'BBC Good Food', group: 'recipes', roles: ['recipes'], url: 'https://www.bbcgoodfood.com/', search: 'https://www.bbcgoodfood.com/search?q={q}' },
  { id: 'allrecipes', name: 'Allrecipes', group: 'recipes', roles: ['recipes'], url: 'https://www.allrecipes.com/', search: 'https://www.allrecipes.com/search?q={q}' },
  { id: 'serious-eats', name: 'Serious Eats', group: 'recipes', roles: ['recipes'], url: 'https://www.seriouseats.com/' },

  { id: 'lichess', name: 'Lichess', group: 'games', roles: ['games'], url: 'https://lichess.org/' },
  { id: 'chess-com', name: 'Chess.com', group: 'games', roles: ['games'], url: 'https://www.chess.com/play' },
  { id: 'nyt-games', name: 'NYT Games', group: 'games', roles: ['games'], url: 'https://www.nytimes.com/crosswords' },

  { id: 'google-calendar', name: 'Google Calendar', group: 'calendar', roles: ['calendar'], url: 'https://calendar.google.com/calendar/r/day' },
  { id: 'outlook', name: 'Outlook Calendar', group: 'calendar', roles: ['calendar'], url: 'https://outlook.live.com/calendar/' },
  { id: 'apple-calendar', name: 'Calendar', group: 'calendar', roles: ['calendar'], url: 'calshow:', apple: true },
  { id: 'proton-calendar', name: 'Proton Calendar', group: 'calendar', roles: ['calendar'], url: 'https://calendar.proton.me/' },
  { id: 'fastmail', name: 'Fastmail Calendar', group: 'calendar', roles: ['calendar'], url: 'https://app.fastmail.com/calendar/' },
  { id: 'todoist', name: 'Todoist', group: 'calendar', roles: [], url: 'https://app.todoist.com/' },
  { id: 'ticktick', name: 'TickTick', group: 'calendar', roles: [], url: 'https://ticktick.com/webapp' },
  { id: 'ms-todo', name: 'Microsoft To Do', group: 'calendar', roles: [], url: 'https://to-do.live.com/' },
  { id: 'reminders', name: 'Reminders', group: 'calendar', roles: [], url: 'x-apple-reminderkit://', apple: true },
  { id: 'things', name: 'Things', group: 'calendar', roles: [], url: 'things:///', apple: true },

  { id: 'ultimate-guitar', name: 'Ultimate Guitar', group: 'making', roles: [], url: 'https://www.ultimate-guitar.com/' },
  { id: 'meetup', name: 'Meetup', group: 'making', roles: [], url: 'https://www.meetup.com/' },
];

export const APP = Object.fromEntries(APPS.map((a) => [a.id, a]));

/** Apps that can fill a role, in catalog order. */
export const forRole = (role) => APPS.filter((a) => a.roles.includes(role));

/** Is this app a valid choice for this role? */
export const fits = (role, appId) => !!APP[appId]?.roles.includes(role);

/** Where a search for `query` goes in this maps app (or Google Maps when none is chosen). */
export function mapsSearch(appId, query) {
  const a = APP[appId]?.search && APP[appId].roles.includes('maps') ? APP[appId] : APP['google-maps'];
  return a.search.replace('{q}', encodeURIComponent(query));
}

// What each Instead idea can open. role: open your app for it (searching `q` if the app can).
// near: search your maps app for one nearby. url: a fixed page.
const IDEA_LINKS = {
  dance: { role: 'music' },
  album: { role: 'music' },
  'podcast-walk': { role: 'podcasts' },
  chapter: { role: 'books' },
  reread: { role: 'books' },
  library: { near: 'library' },
  longread: { role: 'articles' },
  poem: { url: 'https://poets.org/poem-a-day', label: 'Today’s poem' },
  words: { role: 'language' },
  'how-works': { url: 'https://en.wikipedia.org/wiki/Special:Random', label: 'Wikipedia' },
  map: { role: 'maps' },
  call: { role: 'calls' },
  'text-miss': { role: 'calls' },
  run: { role: 'fitness' },
  bike: { role: 'fitness' },
  yoga: { role: 'fitness' },
  meditate: { role: 'calm' },
  'cook-new': { role: 'recipes', q: 'new recipe' },
  'cook-for': { role: 'recipes' },
  bake: { role: 'recipes', q: 'easy bake' },
  chess: { role: 'games' },
  puzzle: { role: 'games' },
  park: { near: 'park' },
  museum: { near: 'museum' },
  'coffee-out': { near: 'café' },
};

/**
 * The link an idea shows, from the apps you chose: { label, url } or null.
 * `prefs` maps role → app id. `apple` says whether Apple-only app links can be used.
 */
export function ideaLink(ideaId, prefs = {}, { apple = true } = {}) {
  const spec = IDEA_LINKS[ideaId];
  if (!spec) return null;
  if (spec.url) return { label: spec.label, url: spec.url };
  if (spec.near) {
    const maps = prefs.maps && APP[prefs.maps] ? prefs.maps : 'google-maps';
    return { label: `Find a ${spec.near} nearby`, url: mapsSearch(maps, `${spec.near} near me`) };
  }
  const app = APP[prefs[spec.role]];
  if (!app || (app.apple && !apple)) return null;
  const url = spec.q && app.search ? app.search.replace('{q}', encodeURIComponent(spec.q)) : app.url;
  return { label: `Open ${app.name}`, url };
}

/** The catalog as the browser needs it: groups in order, each with its apps. */
export function catalog() {
  return Object.entries(GROUPS).map(([id, name]) => ({
    id, name, apps: APPS.filter((a) => a.group === id).map(({ id: aid, name: n, url, apple }) => ({ id: aid, name: n, url, ...(apple ? { apple } : {}) })),
  }));
}

/** Which role an idea's link comes from, if any (so the idea can ask you to pick an app right there). */
export const ideaRole = (ideaId) => IDEA_LINKS[ideaId]?.role ?? null;

/** A few apps to offer for a role, the most widely used first. */
export function topForRole(role, { apple = true, n = 4 } = {}) {
  return forRole(role).filter((a) => apple || !a.apple).slice(0, n).map(({ id, name }) => ({ id, name }));
}

/** One-tap setups: fill every role at once. */
export const PRESETS = [
  { id: 'apple', name: 'iPhone apps', apple: true, picks: { maps: 'apple-maps', music: 'apple-music', podcasts: 'apple-podcasts', books: 'apple-books', calls: 'messages', calendar: 'apple-calendar', articles: 'wikipedia', games: 'nyt-games' } },
  { id: 'google', name: 'Google apps', picks: { maps: 'google-maps', music: 'youtube-music', podcasts: 'spotify', books: 'kindle', calls: 'messages', calendar: 'google-calendar', articles: 'wikipedia', games: 'lichess' } },
  { id: 'popular', name: 'Popular picks', picks: { maps: 'google-maps', music: 'spotify', podcasts: 'spotify', books: 'libby', articles: 'wikipedia', language: 'duolingo', calls: 'whatsapp', fitness: 'strava', calm: 'headspace', recipes: 'nyt-cooking', games: 'nyt-games' } },
];

/** Popular apps the Today card offers to add as links, before you have any. */
const QUICK = ['spotify', 'apple-music', 'google-maps', 'apple-maps', 'libby', 'kindle', 'duolingo', 'headspace', 'nyt-cooking', 'lichess', 'apple-podcasts', 'notion'];
export const quickLinks = ({ apple = true, n = 8 } = {}) => QUICK.map((id) => APP[id]).filter((a) => !a.apple || apple)
  .filter((a) => apple || a.id !== 'apple-maps' && a.id !== 'apple-music' && a.id !== 'apple-podcasts').slice(0, n).map(({ id, name, url }) => ({ id, name, url }));
