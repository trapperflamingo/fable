// Reference images for character, location and research notes.
//
// An image is resized in the browser and stored on its note as a data URL, so it travels
// with the project into every save, backup, .fable file and export with nothing extra to
// keep in step. Resizing keeps that affordable: the longest side is capped at 1600px and
// photos are stored as JPEG, which brings a typical 4–8MB phone photo to roughly 200–400KB.
// PNG is kept only where the image has transparency.
//
// SVG is refused: it can carry script, and a reference picture never needs to be vector.

export const IMAGE_MAX_SIDE = 1600;
export const IMAGE_MAX_BYTES = 1_500_000;   // after encoding, per image
export const IMAGE_MAX_INPUT = 25_000_000;  // before decoding
export const IMAGES_PER_NOTE = 24;
export const IMAGE_DATA_URL = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

// Which notes can hold images. Manuscript scenes can't: they're the book, and export
// should never have to decide what to do with a picture.
export const canHoldImages = (doc) => !!doc && doc.type !== 'folder' && doc.category !== 'manuscript';

export const dataUrlBytes = (src) => Math.floor(((src.length - src.indexOf(',') - 1) * 3) / 4);

export function fmtImageBytes(n) {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file); } catch (_) { /* fall back to <img> below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// True if any pixel is less than opaque. Checked on a small copy: exact enough to tell a
// logo with a clear background from a photo, without reading every pixel of a big image.
function hasAlpha(source, w, h) {
  const s = Math.min(1, 96 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  const ctx = c.getContext('2d');
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) return true;
  return false;
}

function encode(source, w, h, type) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return c.toDataURL(type, 0.82);
}

// File -> { src, w, h, bytes, name } or throws an Error with a message fit to show.
export async function prepareImage(file) {
  if (!file || !/^image\//.test(file.type || '') && !/\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(file.name || '')) {
    throw new Error(`“${file?.name || 'That file'}” isn't an image.`);
  }
  if (/svg/i.test(file.type) || /\.svg$/i.test(file.name || '')) throw new Error('SVG images aren’t supported. Save it as PNG or JPEG first.');
  if (file.size > IMAGE_MAX_INPUT) throw new Error(`“${file.name}” is larger than 25 MB.`);
  let bmp;
  try { bmp = await decode(file); } catch (_) {
    throw new Error(`This browser can't read “${file.name}”. Try saving it as JPEG or PNG.`);
  }
  const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight;
  if (!w0 || !h0) throw new Error(`“${file.name}” has no picture in it.`);
  let scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(w0, h0));
  const alpha = /png|webp|gif|avif/i.test(file.type) && hasAlpha(bmp, w0, h0);
  const type = alpha ? 'image/png' : 'image/jpeg';
  let w = Math.round(w0 * scale), h = Math.round(h0 * scale), src = encode(bmp, w, h, type);
  // A busy transparent PNG can still be large; shrink until it fits.
  while (dataUrlBytes(src) > IMAGE_MAX_BYTES && Math.max(w, h) > 400) {
    scale *= 0.75; w = Math.round(w0 * scale); h = Math.round(h0 * scale);
    src = encode(bmp, w, h, type);
  }
  bmp.close?.();
  if (!IMAGE_DATA_URL.test(src)) throw new Error(`“${file.name}” couldn't be converted.`);
  return { src, w, h, bytes: dataUrlBytes(src), name: (file.name || 'image').replace(/\.[^.]+$/, '').slice(0, 80) };
}
