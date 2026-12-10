// Photo processing (§3.3): orient, downscale, re-encode (HEIC-safe), thumbnail, pixels for colour extraction.
// Orientation: modern Safari/Chrome apply EXIF orientation when an <img> is drawn to a canvas
// (CSS image-orientation: from-image is the default), so decoding through <img> handles it.

export async function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // Safe to revoke after decode: the bitmap stays attached to the element.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

// crop = {x, y, w, h} as fractions 0–1 of the image.
export function drawScaled(img, maxEdge, crop) {
  const sw = img.naturalWidth, sh = img.naturalHeight;
  const c = crop || { x: 0, y: 0, w: 1, h: 1 };
  const sx = c.x * sw, sy = c.y * sh, cw = c.w * sw, ch = c.h * sh;
  const k = Math.min(1, maxEdge / Math.max(cw, ch));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cw * k));
  canvas.height = Math.max(1, Math.round(ch * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, sx, sy, cw, ch, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export const canvasToBlob = (canvas, type = 'image/jpeg', q = 0.8) =>
  new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image'))), type, q));

// Always re-encode through canvas → JPEG: converts HEIC (Safari can decode it) and strips EXIF/GPS.
export async function processPhoto(file, crop) {
  const img = await loadImage(file);
  const full = await canvasToBlob(drawScaled(img, 1200, crop), 'image/jpeg', 0.8);
  const thumb = await canvasToBlob(drawScaled(img, 300, crop), 'image/jpeg', 0.75);
  return { full, thumb };
}

export async function pixelsOf(blob, size = 128) {
  const img = await loadImage(blob);
  const c = drawScaled(img, size);
  return c.getContext('2d').getImageData(0, 0, c.width, c.height);
}

// Average colour of a small square around (fx, fy) given as fractions — used for paper calibration and the eyedropper.
export async function sampleAt(blob, fx, fy, radius = 3) {
  const d = await pixelsOf(blob, 200);
  const cx = Math.round(fx * (d.width - 1)), cy = Math.round(fy * (d.height - 1));
  const acc = [0, 0, 0]; let n = 0;
  for (let y = Math.max(0, cy - radius); y <= Math.min(d.height - 1, cy + radius); y++)
    for (let x = Math.max(0, cx - radius); x <= Math.min(d.width - 1, cx + radius); x++) {
      const i = (y * d.width + x) * 4; acc[0] += d.data[i]; acc[1] += d.data[i + 1]; acc[2] += d.data[i + 2]; n++;
    }
  return acc.map((v) => v / n);
}
