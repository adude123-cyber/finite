// Photo prep in the browser: crop (aspect, position, zoom), resize, re-encode.
// Re-encoding drops every EXIF field, including GPS. No filters, on purpose.

export const ASPECTS = { '4:5': 4 / 5, '1:1': 1, Original: null };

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

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The source rectangle for a crop. `zoom` ≥ 1 narrows it; `cx`/`cy` (0–1) place its center.
 * The rectangle always stays inside the photo.
 */
export function cropRect(w, h, aspect, { zoom = 1, cx = 0.5, cy = 0.5 } = {}) {
  const a = aspect || w / h;
  let sw = w, sh = h;
  if (w / h > a) sw = h * a; else sh = w / a;
  sw /= Math.max(1, zoom); sh /= Math.max(1, zoom);
  const sx = clamp(cx * w - sw / 2, 0, w - sw);
  const sy = clamp(cy * h - sh / 2, 0, h - sh);
  return { sx: Math.round(sx), sy: Math.round(sy), sw: Math.round(sw), sh: Math.round(sh) };
}

/** Keep a crop's center where the rectangle can actually be (so dragging never feels stuck). */
export function clampCrop(w, h, aspect, crop) {
  const r = cropRect(w, h, aspect, crop);
  return { ...crop, cx: (r.sx + r.sw / 2) / w, cy: (r.sy + r.sh / 2) / h };
}

export function drawPreview(canvas, bmp, aspect, crop, maxEdge = 1080) {
  const { sx, sy, sw, sh } = cropRect(bmp.width, bmp.height, aspect, crop);
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  canvas.width = Math.max(1, Math.round(sw * scale)); canvas.height = Math.max(1, Math.round(sh * scale));
  canvas.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}

/** Final render: crop, resize to ≤1440 px on the long edge, encode JPEG. */
export async function render(bmp, { aspect = 4 / 5, crop, maxEdge = 1440, quality = 0.86 } = {}) {
  const { sx, sy, sw, sh } = cropRect(bmp.width, bmp.height, aspect, crop);
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('This browser could not encode the photo.');
  return { blob, width: w, height: h };
}
