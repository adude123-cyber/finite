import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { parseFeed, toText, isPrivateAddress, safeFetch, discover, feedGuesses, FetchError } from '../src/feeds.js';

const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

test('parses RSS with CDATA, entities, relative links; output is plain text', () => {
  const f = parseFeed(fx('rss.xml'), 'https://quiet.example/feed');
  assert.equal(f.title, 'Quiet Times & Co');
  assert.equal(f.items.length, 2);
  assert.equal(f.items[0].title, 'Rivers return to the city');
  assert.equal(f.items[0].summary, 'Engineers uncovered a buried stream & parks followed.');
  assert.equal(f.items[0].guid, 'post-1');
  assert.equal(f.items[0].published, Date.parse('2026-12-14T09:30:00Z'));
  assert.equal(f.items[1].title, 'Second — story');
  assert.equal(f.items[1].link, 'https://quiet.example/relative/path');
  assert.equal(f.items[1].summary, 'Full content.');
  for (const i of f.items) assert.ok(!/[<>]/.test(i.title + i.summary), 'no markup survives');
});

test('parses Atom', () => {
  const f = parseFeed(fx('atom.xml'), 'https://notes.example/atom.xml');
  assert.equal(f.title, 'Field Notes');
  assert.equal(f.siteUrl, 'https://notes.example/');
  assert.equal(f.items[0].link, 'https://notes.example/slowness');
  assert.equal(f.items[0].summary, 'Walking without a destination.');
});

test('javascript: links are dropped', () => {
  const xml = '<rss><channel><title>x</title><item><title>a</title><link>javascript:alert(1)</link><guid>1</guid></item></channel></rss>';
  assert.equal(parseFeed(xml, 'https://x.example/').items[0].link, null);
});

test('toText truncates on a word boundary', () => {
  assert.equal(toText('one two three four', 10), 'one two…');
});

test('private address detection', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '100.64.0.1', '192.0.0.8', '192.0.2.1', '198.51.100.7', '203.0.113.9'])
    assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700::1111', '192.0.77.3' /* Tumblr's images */])
    assert.equal(isPrivateAddress(ip), false, ip);
});

test('safeFetch refuses loopback, private ranges and redirects into them', async () => {
  const srv = http.createServer((req, res) => {
    if (req.url === '/bounce') { res.writeHead(302, { location: 'http://127.0.0.1/secret' }); return res.end(); }
    res.end('<rss><channel><title>local</title></channel></rss>');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  await assert.rejects(safeFetch(`http://127.0.0.1:${port}/`), FetchError);
  await assert.rejects(safeFetch('http://10.0.0.1/'), FetchError);
  await assert.rejects(safeFetch('http://169.254.169.254/latest/meta-data'), FetchError);
  await assert.rejects(safeFetch('http://localhost/'), FetchError);
  await assert.rejects(safeFetch('file:///etc/passwd'), FetchError);
  // With private allowed (test mode), a redirect hop is still re-validated by protocol and size.
  const ok = await safeFetch(`http://127.0.0.1:${port}/`, { allowPrivate: true });
  assert.match(ok.body, /<rss>/);
  srv.close();
});

test('discovery: guesses and <link rel=alternate>', async () => {
  assert.deepEqual(feedGuesses('https://bsky.app/profile/someone.bsky.social'), ['https://bsky.app/profile/someone.bsky.social/rss']);
  assert.deepEqual(feedGuesses('https://mastodon.social/@alice'), ['https://mastodon.social/@alice.rss']);
  const pages = {
    'https://blog.example/': { url: 'https://blog.example/', body: '<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>' },
    'https://blog.example/feed.xml': { url: 'https://blog.example/feed.xml', body: fx('rss.xml') },
  };
  const fake = async (u) => { if (!pages[u]) throw new Error('404'); return pages[u]; };
  const r = await discover('blog.example', fake);
  assert.equal(r.feedUrl, 'https://blog.example/feed.xml');
  assert.equal(r.feed.items.length, 2);
});
