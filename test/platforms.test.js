// Following accounts on other platforms with no API account: handle parsing and each reader, against canned answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHandle, parseFeedMedia, fetchAccount, handleOf, guessKeys, searchBluesky, npubToHex, platformName } from '../src/platforms.js';
import { normalizeKey } from '../src/instagram.js';
import { FetchError } from '../src/feeds.js';

const fake = (routes) => async (url) => {
  for (const [re, body] of routes) if (re.test(url)) return { url, contentType: 'x', body: typeof body === 'string' ? body : JSON.stringify(body) };
  throw new FetchError('The site answered 404.');
};

test('handles: whatever people paste becomes the right platform', () => {
  assert.equal(parseHandle('@alice.bsky.social').key, 'bsky:alice.bsky.social');
  assert.equal(parseHandle('https://bsky.app/profile/alice.bsky.social').key, 'bsky:alice.bsky.social');
  assert.equal(parseHandle('@Ann@Mastodon.Social').key, 'fedi:ann@mastodon.social');
  assert.equal(parseHandle('https://mastodon.social/@ann').key, 'fedi:ann@mastodon.social');
  assert.equal(parseHandle('quietband.tumblr.com').key, 'tumblr:quietband');
  assert.equal(parseHandle('u/spez').unsupported, 'Reddit'); // Reddit blocks logged-out readers now
  assert.equal(parseHandle('https://www.flickr.com/photos/12345678@N00').key, 'flickr:12345678@N00');
  assert.equal(parseHandle('https://example.com/blog').key, 'rss:https://example.com/blog');
  assert.deepEqual(parseHandle('https://x.com/someone'), { unsupported: 'x.com' });
  assert.ok(parseHandle('https://www.tiktok.com/@someone').unsupported);
  assert.equal(parseHandle('just words'), null);
  assert.equal(handleOf('fedi:ann@mastodon.social'), '@ann@mastodon.social');
  assert.equal(normalizeKey('bsky:Alice.bsky.social'), 'bsky:alice.bsky.social');
  assert.equal(normalizeKey('rss:javascript:alert(1)'), null);
  assert.equal(normalizeKey('bsky:../../etc'), null);
  assert.equal(normalizeKey('nasa'), 'nasa');
});

test('Bluesky: own posts with their photos, no reposts', async () => {
  const fetcher = fake([
    [/getProfile/, { did: 'did:plc:abc', handle: 'alice.bsky.social', displayName: 'Alice', description: 'Hi', avatar: 'https://cdn.bsky.app/a.jpg' }],
    [/getAuthorFeed/, { feed: [
      { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k1', record: { text: 'Morning light', createdAt: '2026-12-20T10:00:00Z' },
        embed: { $type: 'app.bsky.embed.images#view', images: [{ fullsize: 'https://cdn.bsky.app/p1.jpg' }] } } },
      { post: { uri: 'at://did:plc:x/app.bsky.feed.post/9', record: { text: 'Someone else', createdAt: '2026-12-20T09:00:00Z' } }, reason: { $type: 'repost' } },
      { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k0', record: { text: 'Just words', createdAt: '2026-12-19T10:00:00Z' } } },
    ] }],
  ]);
  const a = await fetchAccount('bsky:alice.bsky.social', { fetcher });
  assert.equal(a.name, 'Alice');
  assert.equal(a.media.length, 2);
  assert.deepEqual(a.media[0].photos, ['https://cdn.bsky.app/p1.jpg']);
  assert.equal(a.media[0].permalink, 'https://bsky.app/profile/alice.bsky.social/post/3k1');
  assert.equal(a.media[1].photos.length, 0);
});

test('Mastodon: public API, and RSS when a server keeps its API closed', async () => {
  const api = fake([
    [/accounts\/lookup/, { id: '42', username: 'ann', display_name: 'Ann', note: '<p>Potter</p>', avatar_static: 'https://m.social/a.png' }],
    [/accounts\/42\/statuses/, [{ uri: 'https://m.social/u/ann/1', url: 'https://m.social/@ann/1', content: '<p>New <b>bowl</b></p>', created_at: '2026-12-20T10:00:00Z',
      media_attachments: [{ type: 'image', url: 'https://files.m.social/1.jpg' }, { type: 'video', url: 'https://files.m.social/v.mp4' }] }]],
  ]);
  const a = await fetchAccount('fedi:ann@m.social', { fetcher: api });
  assert.equal(a.bio, 'Potter');
  assert.equal(a.media[0].caption, 'New bowl');
  assert.deepEqual(a.media[0].photos, ['https://files.m.social/1.jpg']);

  const rss = fake([[/@ann\.rss$/, `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Ann</title>
    <item><guid>https://p.social/1</guid><link>https://p.social/@ann/1</link><pubDate>Sat, 20 Dec 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Glaze day&lt;/p&gt;</description>
    <media:content url="https://p.social/1.jpg" type="image/jpeg" medium="image"/></item></channel></rss>`]]);
  const b = await fetchAccount('fedi:ann@p.social', { fetcher: rss });
  assert.equal(b.media[0].caption, 'Glaze day');
  assert.deepEqual(b.media[0].photos, ['https://p.social/1.jpg']);
});

test('feeds: photos from media tags and from images in the post, https only', () => {
  const xml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>A blog</title>
    <entry><id>e1</id><link rel="alternate" href="https://blog.example/1"/><published>2026-12-20T10:00:00Z</published><title>Walk</title>
    <content type="html">&lt;p&gt;Hello&lt;/p&gt;&lt;img src="https://blog.example/w.jpg"&gt;&lt;img src="http://blog.example/insecure.jpg"&gt;</content></entry></feed>`;
  const a = parseFeedMedia(xml, 'https://blog.example/feed');
  assert.equal(a.name, 'A blog');
  assert.deepEqual(a.media[0].photos, ['https://blog.example/w.jpg']);
  assert.equal(a.media[0].permalink, 'https://blog.example/1');
});

test('unknown accounts say so plainly', async () => {
  await assert.rejects(fetchAccount('bsky:nobody.example', { fetcher: fake([]) }), (e) => e.status === 404);
});

test('a plain name is tried on every platform, plus Bluesky name search', async () => {
  assert.deepEqual(guessKeys('@NASA'), ['bsky:nasa.bsky.social', 'fedi:nasa@mastodon.social', 'tumblr:nasa', 'yt:@nasa', 'pin:nasa', 'letterboxd:nasa', 'glass:nasa', 'mb:nasa', 'vimeo:nasa']);
  assert.deepEqual(guessKeys('a'), []);
  assert.deepEqual(guessKeys('has space'), []);
  const f = fake([[/searchActorsTypeahead\?q=nasa/, { actors: [{ handle: 'nasa.gov' }, { handle: 'handle.invalid' }, { handle: 'NasaFan.bsky.social' }] }]]);
  assert.deepEqual(await searchBluesky('nasa', { fetcher: f }), ['bsky:nasa.gov', 'bsky:nasafan.bsky.social']);
  assert.deepEqual(await searchBluesky('zzz', { fetcher: f }), []); // a failed search just finds nothing
});

test('more platforms: links and handles map to the right reader', () => {
  const k = (s) => parseHandle(s)?.key;
  assert.equal(k('https://www.threads.net/@Zuck'), 'fedi:zuck@threads.net');
  assert.equal(platformName('fedi:zuck@threads.net'), 'Threads');
  assert.equal(platformName('fedi:dansup@pixelfed.social'), 'Pixelfed');
  assert.equal(k('https://www.youtube.com/@NASA'), 'yt:@nasa');
  assert.equal(k('https://youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ'), 'yt:UCLA_DiR1FfKNvjuUpBHmylQ');
  assert.equal(k('https://www.pinterest.com/nasa/'), 'pin:nasa');
  assert.equal(k('https://pinterest.com/nasa/space-board/'), 'pin:nasa/space-board');
  assert.equal(k('https://vimeo.com/staff'), 'vimeo:staff');
  assert.equal(k('https://vimeo.com/1241393908'), 'rss:https://vimeo.com/1241393908'); // a single video isn't an account
  assert.equal(k('https://letterboxd.com/davidehrlich/'), 'letterboxd:davidehrlich');
  assert.equal(k('https://glass.photo/tom'), 'glass:tom');
  assert.equal(k('https://manton.micro.blog/'), 'mb:manton');
  const npub = 'npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';
  assert.equal(k(npub), `nostr:${npub}`);
  assert.equal(k(`https://primal.net/p/${npub}`), `nostr:${npub}`);
  assert.equal(npubToHex(npub), '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d');
  assert.equal(normalizeKey('yt:@NASA'), 'yt:@nasa');
  assert.equal(normalizeKey('nostr:npub1short'), null);
  assert.equal(parseHandle('https://x.com/nasa').unsupported, 'x.com');
});

test('Threads and closed servers come through mastodon.social; Lemmy through its feed', async () => {
  const f = fake([
    [/threads\.net\/api\/v1\/accounts\/lookup/, '<html>nope'],
    [/mastodon\.social\/api\/v1\/accounts\/lookup\?acct=zuck%40threads\.net/, { id: '9', username: 'zuck', display_name: 'Mark', note: '<p>hi</p>', avatar_static: 'https://files.mastodon.social/a.jpg' }],
    [/mastodon\.social\/api\/v1\/accounts\/9\/statuses/, [{ uri: 'u1', url: 'https://www.threads.com/@zuck/post/1', content: '<p>Hello</p>', created_at: '2026-12-01T00:00:00Z', media_attachments: [{ type: 'image', url: 'https://files.mastodon.social/p.jpg' }] }]],
    [/lemmy\.ml\/feeds\/u\/nutomic\.xml/, '<?xml version="1.0"?><rss version="2.0"><channel><title>Nutomic</title><item><title>A post</title><guid>l1</guid><pubDate>Mon, 01 Dec 2026 00:00:00 GMT</pubDate></item></channel></rss>'],
  ]);
  const t = await fetchAccount('fedi:zuck@threads.net', { fetcher: f });
  assert.equal(t.name, 'Mark');
  assert.deepEqual(t.media[0].photos, ['https://files.mastodon.social/p.jpg']);
  const l = await fetchAccount('fedi:nutomic@lemmy.ml', { fetcher: f });
  assert.equal(l.media[0].caption, 'A post');
  await assert.rejects(fetchAccount('fedi:nobody@threads.net', { fetcher: f }), /doesn’t share to the fediverse/);
});

test('YouTube: a handle finds the channel feed; video stills become the photo', async () => {
  const f = fake([
    [/youtube\.com\/%40nasa$/, '<html><link rel="alternate" href="https://www.youtube.com/feeds/videos.xml?channel_id=UCLA_DiR1FfKNvjuUpBHmylQ"><meta property="og:image" content="https://yt3.ggpht.com/nasa.jpg"></html>'],
    [/feeds\/videos\.xml\?channel_id=UCLA_DiR1FfKNvjuUpBHmylQ/, '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><title>NASA</title><entry><id>yt:video:1</id><title>Launch</title><link rel="alternate" href="https://www.youtube.com/watch?v=1"/><published>2026-12-01T00:00:00Z</published><media:group><media:thumbnail url="https://i1.ytimg.com/vi/1/hqdefault.jpg" width="480" height="360"/></media:group></entry></feed>'],
  ]);
  const a = await fetchAccount('yt:@nasa', { fetcher: f });
  assert.equal(a.picture, 'https://yt3.ggpht.com/nasa.jpg');
  assert.equal(a.media[0].caption, 'Launch');
  assert.deepEqual(a.media[0].photos, ['https://i1.ytimg.com/vi/1/hqdefault.jpg']);
});

test('Letterboxd: an empty feed means nobody has that name; feed titles are cleaned', async () => {
  const empty = '<?xml version="1.0"?><rss version="2.0"><channel><title>Letterboxd - ghost</title></channel></rss>';
  const full = '<?xml version="1.0"?><rss version="2.0"><channel><title>Letterboxd - davide</title><item><title>Film, ★★★★</title><guid>f1</guid><description>&lt;img src="https://a.ltrbxd.com/p.jpg"/&gt;Loved it</description></item></channel></rss>';
  const f = fake([[/letterboxd\.com\/ghost/, empty], [/letterboxd\.com\/davide/, full]]);
  await assert.rejects(fetchAccount('letterboxd:ghost', { fetcher: f }), /no public account/);
  const a = await fetchAccount('letterboxd:davide', { fetcher: f });
  assert.equal(a.name, 'davide');
  assert.deepEqual(a.media[0].photos, ['https://a.ltrbxd.com/p.jpg']);
});

test('Nostr: profile and own notes from a public relay, replies skipped, images pulled out of the text', async () => {
  const hex = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
  class WS {
    constructor() { setTimeout(() => this.onopen(), 1); }
    send(raw) {
      const [, sub, filt] = JSON.parse(raw);
      const ev = filt.kinds[0] === 0
        ? [{ id: 'p', pubkey: hex, kind: 0, created_at: 1, content: JSON.stringify({ name: 'fiatjaf', picture: 'https://img.example/me.png' }) }]
        : [{ id: 'n1', pubkey: hex, kind: 1, created_at: 200, tags: [], content: 'Sunset https://img.example/sun.jpg' },
           { id: 'n2', pubkey: hex, kind: 1, created_at: 300, tags: [['e', 'x']], content: 'a reply' },
           { id: 'n3', pubkey: 'someoneelse', kind: 1, created_at: 400, tags: [], content: 'not theirs' }];
      for (const e of ev) setTimeout(() => this.onmessage({ data: JSON.stringify(['EVENT', sub, e]) }), 2);
      setTimeout(() => this.onmessage({ data: JSON.stringify(['EOSE', sub]) }), 5);
    }
    close() {}
  }
  const a = await fetchAccount('nostr:npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6', { nostrOpts: { relays: ['wss://fake'], WS } });
  assert.equal(a.name, 'fiatjaf');
  assert.equal(a.media.length, 1);
  assert.equal(a.media[0].caption, 'Sunset');
  assert.deepEqual(a.media[0].photos, ['https://img.example/sun.jpg']);
});
