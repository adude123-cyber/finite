// Following accounts on other platforms with no API account: handle parsing and each reader, against canned answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHandle, parseFeedMedia, fetchAccount, handleOf, guessKeys, searchBluesky } from '../src/platforms.js';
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
  assert.deepEqual(guessKeys('@NASA'), ['bsky:nasa.bsky.social', 'fedi:nasa@mastodon.social', 'tumblr:nasa']);
  assert.deepEqual(guessKeys('a'), []);
  assert.deepEqual(guessKeys('has space'), []);
  const f = fake([[/searchActorsTypeahead\?q=nasa/, { actors: [{ handle: 'nasa.gov' }, { handle: 'handle.invalid' }, { handle: 'NasaFan.bsky.social' }] }]]);
  assert.deepEqual(await searchBluesky('nasa', { fetcher: f }), ['bsky:nasa.gov', 'bsky:nasafan.bsky.social']);
  assert.deepEqual(await searchBluesky('zzz', { fetcher: f }), []); // a failed search just finds nothing
});
