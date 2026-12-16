import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readZip, findPosts, fixText } from '../public/import.js';

test('reads an Instagram + Facebook export ZIP in the browser-side importer', async () => {
  const buf = fs.readFileSync(new URL('./fixtures/export.zip', import.meta.url));
  const zip = await readZip(new Blob([buf]));
  const posts = await findPosts(zip);
  assert.equal(posts.length, 3, 'video-only post skipped');
  const [fb, two, snow] = posts; // newest first
  assert.equal(fb.source, 'Facebook');
  assert.equal(fb.caption, 'From Facebook');
  assert.equal(two.media.length, 1, 'videos dropped from carousels');
  assert.equal(snow.caption, 'Snow day été', 'Meta mojibake repaired');
  assert.equal(snow.date, 1576612800 * 1000);
  const deflated = await zip.blob(snow.media[0], 'image/jpeg');
  const stored = await zip.blob(fb.media[0], 'image/jpeg');
  const b1 = new Uint8Array(await deflated.arrayBuffer()), b2 = new Uint8Array(await stored.arrayBuffer());
  assert.equal(b1[0], 0xff); assert.equal(b1[1], 0xd8);
  assert.deepEqual(b1, b2, 'deflate and stored entries decode to the same bytes');
});

test('fixText leaves normal text alone', () => {
  assert.equal(fixText('plain ✓'), 'plain ✓');
});
