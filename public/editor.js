// Photo editing that runs entirely in the browser. Re-encoding through a canvas
// strips EXIF (including GPS) before anything is uploaded.

export const FILTERS = [
  { name: 'Original', p: {} },
  { name: 'Linen', p: { brightness: 1.05, contrast: 0.95, saturate: 0.9, sepia: 0.12 } },
  { name: 'Harbor', p: { contrast: 1.1, saturate: 0.78, brightness: 1.02 } },
  { name: 'Ember', p: { brightness: 1.04, contrast: 1.1, saturate: 1.2, sepia: 0.2 } },
  { name: 'Moss', p: { brightness: 0.98, contrast: 1.05, saturate: 0.75, sepia: 0.08 } },
  { name: 'Slate', p: { grayscale: 1, contrast: 1.15 } },
  { name: 'Dusk', p: { brightness: 0.95, contrast: 1.15, saturate: 1.1, sepia: 0.3 } },
  { name: 'Bloom', p: { brightness: 1.1, contrast: 0.9, saturate: 1.1 } },
];

export const ASPECTS = { '4:5': 4 / 5, '1:1': 1, Original: null };

/** Combined parameters for a filter plus the user's slider adjustments. */
export function params(filter, adj = {}) {
  const p = { brightness: 1, contrast: 1, saturate: 1, sepia: 0, grayscale: 0, ...filter.p };
  p.brightness *= adj.brightness ?? 1;
  p.contrast *= adj.contrast ?? 1;
  p.sepia = Math.min(1, p.sepia + (adj.warmth ?? 0));
  return p;
}

/** CSS filter string for fast live previews (same math as the pixel pipeline). */
export function cssFilter(p) {
  return `brightness(${p.brightness}) contrast(${p.contrast}) saturate(${p.saturate}) sepia(${p.sepia}) grayscale(${p.grayscale})`;
}

// Filter Effects spec matrices, applied in the same order as cssFilter().
function saturateM(s) {
  return [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
          0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
          0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
}
function sepiaM(a) {
  const k = 1 - a;
  return [0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k,
          0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k,
          0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k];
}
function grayM(a) {
  const k = 1 - a;
  return [0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k,
          0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k,
          0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k];
}

function applyPixels(data, p) {
  const ms = [saturateM(p.saturate), sepiaM(p.sepia), grayM(p.grayscale)].filter((m, i) => [p.saturate !== 1, p.sepia > 0, p.grayscale > 0][i]);
  const b = p.brightness, c = p.contrast, ci = 0.5 - 0.5 * c;
  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i] / 255, g = data[i + 1] / 255, bl = data[i + 2] / 255;
    r = clamp(r * b); g = clamp(g * b); bl = clamp(bl * b);
    r = clamp(r * c + ci); g = clamp(g * c + ci); bl = clamp(bl * c + ci);
    for (const m of ms) {
      const nr = m[0] * r + m[1] * g + m[2] * bl, ng = m[3] * r + m[4] * g + m[5] * bl, nb = m[6] * r + m[7] * g + m[8] * bl;
      r = clamp(nr); g = clamp(ng); bl = clamp(nb);
    }
    data[i] = r * 255; data[i + 1] = g * 255; data[i + 2] = bl * 255;
  }
}

export async function loadBitmap(blob) {
  // Honors EXIF orientation, then forgets every other EXIF field.
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
}

export function cropRect(w, h, aspect) {
  if (!aspect) return { sx: 0, sy: 0, sw: w, sh: h };
  if (w / h > aspect) { const sw = Math.round(h * aspect); return { sx: Math.round((w - sw) / 2), sy: 0, sw, sh: h }; }
  const sh = Math.round(w / aspect);
  return { sx: 0, sy: Math.round((h - sh) / 2), sw: w, sh };
}

/** Draw a cropped, resized preview (no pixel filters; CSS handles preview filters). */
export function drawPreview(canvas, bmp, aspect, maxEdge = 1080) {
  const w = bmp.width, h = bmp.height;
  const { sx, sy, sw, sh } = cropRect(w, h, aspect);
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
  canvas.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}

/** Final render: crop, resize to ≤1440 px on the long edge, apply filters, encode JPEG. */
export async function render(bmp, { aspect = 4 / 5, p = params(FILTERS[0]), maxEdge = 1440, quality = 0.86 } = {}) {
  const { sx, sy, sw, sh } = cropRect(bmp.width, bmp.height, aspect);
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  const neutral = p.brightness === 1 && p.contrast === 1 && p.saturate === 1 && !p.sepia && !p.grayscale;
  if (!neutral) {
    const img = ctx.getImageData(0, 0, w, h);
    applyPixels(img.data, p);
    ctx.putImageData(img, 0, 0);
  }
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('This browser could not encode the photo.');
  return { blob, width: w, height: h };
}
