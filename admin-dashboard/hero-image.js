// Red Brush Admin — prepares a hero photo for upload, in the browser.
//
// Storage only accepts hero images that are real images under 8 MB (see
// storage.rules, articles/**). Phone photos and original-size stock downloads
// are often bigger than that, and iPhone HEIC files reach the browser with no
// image type at all, so both were refused as "storage/unauthorized".
//
// This shrinks any photo to web size (longest side ≤ 2400 px, JPEG), which also
// drops the camera metadata — including the GPS location of a customer's house
// that phone photos carry. Small PNG/WebP images that need no resizing are kept
// as they are (they may have transparency). Anything that cannot be turned into
// a usable image is refused here with a message that says what to do.

export const HERO_MAX_SIDE = 2400;
export const STORAGE_LIMIT = 8 * 1024 * 1024;   // storage.rules: request.resource.size < 8 MB
const KEEP_AS_IS_BYTES = 1.5 * 1024 * 1024;     // small PNG/WebP at size → upload untouched
const QUALITIES = [0.85, 0.75, 0.62];

export class HeroImageError extends Error {}

export function fmtBytes(n) {
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

function extOf(name) {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

/** Target size for a w×h image: longest side capped, never enlarged. */
export function fitWithin(w, h, max = HERO_MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)), scale };
}

/** Refuse what can never become a hero photo, before trying to decode it. */
export function checkFile(file) {
  if (!file) throw new HeroImageError('No file was chosen.');
  const type = (file.type || '').toLowerCase();
  const ext = extOf(file.name);
  if (type === 'image/heic' || type === 'image/heif' || ext === 'heic' || ext === 'heif') {
    throw new HeroImageError('This is an iPhone HEIC photo, which browsers can’t open. ' +
      'Save or export it as a JPG and upload that (on the iPhone: Settings › Camera › Formats › Most Compatible).');
  }
  if (type === 'image/svg+xml' || ext === 'svg') {
    throw new HeroImageError('SVG drawings can’t be used as a hero photo. Use a JPG, PNG or WebP image.');
  }
  if (type && !type.startsWith('image/')) {
    throw new HeroImageError('That file isn’t an image (' + type + '). Use a JPG, PNG or WebP photo.');
  }
  return { type, ext };
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { /* fall back */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch (_) {
    throw new HeroImageError('This browser can’t read that image file. Save it as a JPG or PNG and try again.');
  } finally {
    // The decoded image keeps its pixels; the URL is no longer needed.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Returns { file, resized, from: {w,h,bytes}, to: {w,h,bytes} } ready for upload,
 * or throws HeroImageError with a message meant for the editor.
 */
export async function prepareHeroImage(file) {
  const { type } = checkFile(file);

  // Animated GIFs would lose their animation on a canvas; keep them if they fit.
  if (type === 'image/gif') {
    if (file.size >= STORAGE_LIMIT) throw new HeroImageError('That GIF is ' + fmtBytes(file.size) + '; the limit is 8 MB. Use a JPG photo instead.');
    return { file, resized: false, from: { bytes: file.size }, to: { bytes: file.size } };
  }

  const img = await decode(file);
  const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
  if (!w0 || !h0) throw new HeroImageError('That image appears to be empty or damaged.');
  const fit = fitWithin(w0, h0);
  const from = { w: w0, h: h0, bytes: file.size };

  if (fit.scale === 1 && (type === 'image/png' || type === 'image/webp') && file.size <= KEEP_AS_IS_BYTES) {
    if (img.close) img.close();
    return { file, resized: false, from, to: { w: w0, h: h0, bytes: file.size } };
  }

  const canvas = document.createElement('canvas');
  canvas.width = fit.w;
  canvas.height = fit.h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';            // JPEG has no transparency: flatten onto white
  ctx.fillRect(0, 0, fit.w, fit.h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, fit.w, fit.h);
  if (img.close) img.close();

  let blob = null;
  for (const q of QUALITIES) {
    blob = await toBlob(canvas, 'image/jpeg', q);
    if (blob && blob.size < STORAGE_LIMIT) break;
  }
  if (!blob) throw new HeroImageError('Couldn’t prepare that image. Save it as a JPG and try again.');
  if (blob.size >= STORAGE_LIMIT) throw new HeroImageError('Even resized, that image is ' + fmtBytes(blob.size) + ' (limit 8 MB).');

  const base = (file.name || 'image').replace(/\.[^.]*$/, '') || 'image';
  const out = new File([blob], base + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
  return { file: out, resized: fit.scale < 1, reencoded: true, from, to: { w: fit.w, h: fit.h, bytes: out.size } };
}
