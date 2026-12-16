// Reads an Instagram or Facebook "Download your information" ZIP entirely in the
// browser. Nothing leaves the device until you pick posts and press Import.

const sig = { eocd: 0x06054b50, z64loc: 0x07064b50, z64eocd: 0x06064b50, cd: 0x02014b50, local: 0x04034b50 };

async function bytes(blob, start, end) {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

export async function readZip(file) {
  const tailLen = Math.min(file.size, 66_000 + 22);
  const tail = await bytes(file, file.size - tailLen, file.size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === sig.eocd) { eocd = i; break; }
  if (eocd < 0) throw new Error("That file isn't a ZIP archive.");
  let count = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  // ZIP64 (big exports)
  if ((cdOffset === 0xffffffff || count === 0xffff) && eocd >= 20 && tail.getUint32(eocd - 20, true) === sig.z64loc) {
    const z64Off = Number(tail.getBigUint64(eocd - 20 + 8, true));
    const z = await bytes(file, z64Off, z64Off + 56);
    if (z.getUint32(0, true) === sig.z64eocd) {
      count = Number(z.getBigUint64(32, true));
      cdSize = Number(z.getBigUint64(40, true));
      cdOffset = Number(z.getBigUint64(48, true));
    }
  }
  const cd = await bytes(file, cdOffset, cdOffset + cdSize);
  const dec = new TextDecoder();
  const entries = new Map();
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== sig.cd) break;
    const method = cd.getUint16(p + 10, true);
    let compSize = cd.getUint32(p + 20, true);
    let size = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), commentLen = cd.getUint16(p + 32, true);
    let offset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = cd.getUint16(e, true), len = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = Number(cd.getBigUint64(q, true)); q += 8; }
        if (compSize === 0xffffffff) { compSize = Number(cd.getBigUint64(q, true)); q += 8; }
        if (offset === 0xffffffff) { offset = Number(cd.getBigUint64(q, true)); }
      }
      e += 4 + len;
    }
    if (!name.endsWith('/')) entries.set(name, { name, method, compSize, size, offset });
    p = extraEnd + commentLen;
  }
  return {
    entries,
    async blob(entry, type = '') {
      const h = await bytes(file, entry.offset, entry.offset + 30);
      if (h.getUint32(0, true) !== sig.local) throw new Error('Damaged ZIP entry');
      const start = entry.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const raw = file.slice(start, start + entry.compSize);
      if (entry.method === 0) return raw.slice(0, raw.size, type);
      if (entry.method !== 8) throw new Error('Unsupported compression');
      const stream = raw.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Blob([await new Response(stream).arrayBuffer()], { type });
    },
    async text(entry) { return (await this.blob(entry)).text(); },
  };
}

/** Meta exports encode UTF-8 as Latin-1 escapes ("Ã©"). Undo that. */
export function fixText(s) {
  if (typeof s !== 'string') return '';
  try { return decodeURIComponent(escape(s)); } catch { return s; }
}

const IMAGE = /\.(jpe?g|png|webp)$/i;
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

function resolver(entries) {
  const names = [...entries.keys()];
  return (uri) => {
    if (!uri || /^https?:/i.test(uri)) return null;
    const clean = uri.replace(/^\.?\//, '');
    if (entries.has(clean)) return entries.get(clean);
    const hit = names.find((n) => n.endsWith('/' + clean) || n.endsWith(clean));
    return hit ? entries.get(hit) : null;
  };
}

/** Find posts in an Instagram or Facebook export. Returns [{ date, caption, media: [entry], source }]. */
export async function findPosts(zip) {
  const resolve = resolver(zip.entries);
  const posts = [];
  for (const [name, entry] of zip.entries) {
    const base = name.split('/').pop();
    const isIG = /^posts_\d+\.json$/.test(base) && /(^|\/)(content|media|your_instagram_activity)\//.test(name);
    const isFB = /^your_posts(__check_ins__photos_and_videos)?_\d+\.json$/.test(base);
    if (!isIG && !isFB) continue;
    let data;
    try { data = JSON.parse(await zip.text(entry)); } catch { continue; }
    if (!Array.isArray(data)) continue;
    for (const item of data) {
      if (isIG) {
        const media = (item.media || []).map((m) => ({ m, e: resolve(m.uri) })).filter((x) => x.e && IMAGE.test(x.e.name));
        if (!media.length) continue;
        const ts = item.creation_timestamp || item.media?.[0]?.creation_timestamp;
        posts.push({ source: 'Instagram', date: ts ? ts * 1000 : null, caption: fixText(item.title || item.media?.[0]?.title || ''), media: media.map((x) => x.e) });
      } else {
        const media = [];
        for (const att of item.attachments || []) for (const d of att.data || []) {
          const e = d.media && resolve(d.media.uri);
          if (e && IMAGE.test(e.name)) media.push(e);
        }
        if (!media.length) continue;
        const text = (item.data || []).map((d) => d.post).find(Boolean) || '';
        posts.push({ source: 'Facebook', date: item.timestamp ? item.timestamp * 1000 : null, caption: fixText(text), media });
      }
    }
  }
  return posts.filter((p) => p.date).sort((a, b) => b.date - a.date);
}

export function mimeFor(entry) {
  return MIME[entry.name.split('.').pop().toLowerCase()] || 'image/jpeg';
}
