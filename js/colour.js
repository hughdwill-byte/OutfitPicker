// Colour maths (§3.5, §7.6): sRGB ↔ CIELAB/LCh, ΔE2000, k-means extraction, swatch snapping.

export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);

export function rgbToLab([r, g, b]) {
  const R = lin(r), G = lin(g), B = lin(b);
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToLch([L, a, b]) {
  let h = Math.atan2(b, a) * 180 / Math.PI;
  if (h < 0) h += 360;
  return [L, Math.hypot(a, b), h];
}

export function labToRgb([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  const x = inv(fx) * 0.95047, y = inv(fy), z = inv(fz) * 1.08883;
  const R = x * 3.2406 - y * 1.5372 - z * 0.4986;
  const G = -x * 0.9689 + y * 1.8758 + z * 0.0415;
  const B = x * 0.0557 - y * 0.204 + z * 1.057;
  const g = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  return [g(R), g(G), g(B)];
}

export function deltaE2000(l1, l2) {
  const [L1, a1, b1] = l1, [L2, a2, b2] = l2;
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = a1 * (1 + G), a2p = a2 * (1 + G);
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const hp = (b, a) => { if (!a && !b) return 0; const h = Math.atan2(b, a) / rad; return h < 0 ? h + 360 : h; };
  const h1p = hp(b1, a1p), h2p = hp(b2, a2p);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * rad / 2);
  const Lbp = (L1 + L2) / 2, Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p) { hbp = Math.abs(h1p - h2p) > 180 ? (h1p + h2p + (h1p + h2p < 360 ? 360 : -360)) / 2 : (h1p + h2p) / 2; }
  const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad) + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.2 * Math.cos((4 * hbp - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + 0.015 * (Lbp - 50) ** 2 / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp, Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

export const hueDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// Warm = reds/oranges/yellows, cool = greens-blues-purples; low chroma = neutral.
export function warmth(C, h) {
  if (C < 10) return 'neutral';
  return (h < 100 || h >= 330) ? 'warm' : 'cool';
}

let swatchCache = null;
function swatchLabs(swatches) {
  if (swatchCache?.src === swatches) return swatchCache.list;
  const list = Object.entries(swatches).map(([name, hex]) => ({ name, hex, lab: rgbToLab(hexToRgb(hex)) }));
  swatchCache = { src: swatches, list };
  return list;
}

export function nearestSwatch(lab, swatches) {
  let best = null, bestD = Infinity;
  for (const s of swatchLabs(swatches)) { const d = deltaE2000(lab, s.lab); if (d < bestD) { bestD = d; best = s; } }
  return best;
}

// A stored colour: the measured hex plus the snapped swatch name and its LCh.
export function describeColour(hexOrLab, swatches, name) {
  const lab = typeof hexOrLab === 'string' ? rgbToLab(hexToRgb(hexOrLab)) : hexOrLab;
  const hex = typeof hexOrLab === 'string' ? hexOrLab : rgbToHex(labToRgb(lab));
  const sw = name ? { name } : nearestSwatch(lab, swatches);
  const [L, C, h] = labToLch(lab);
  return { hex, name: sw.name, L: Math.round(L), C: Math.round(C), h: Math.round(h), warm: warmth(C, h) };
}

export const colourFromName = (name, swatches) => describeColour(swatches[name], swatches, name);

// k-means with k-means++ seeding on Lab points.
export function kmeans(points, k, iters = 8, rng = Math.random) {
  if (points.length <= k) return points.map((p) => ({ centre: p, count: 1 }));
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const centres = [points[Math.floor(rng() * points.length)]];
  while (centres.length < k) {
    const dists = points.map((p) => Math.min(...centres.map((c) => d2(p, c))));
    const sum = dists.reduce((a, b) => a + b, 0);
    let r = rng() * sum, i = 0;
    while (r > dists[i] && i < points.length - 1) r -= dists[i++];
    centres.push(points[i]);
  }
  let assign = new Array(points.length).fill(0);
  for (let it = 0; it < iters; it++) {
    assign = points.map((p) => { let bi = 0, bd = Infinity; centres.forEach((c, j) => { const d = d2(p, c); if (d < bd) { bd = d; bi = j; } }); return bi; });
    for (let j = 0; j < k; j++) {
      const mine = points.filter((_, i) => assign[i] === j);
      if (mine.length) centres[j] = [0, 1, 2].map((c) => mine.reduce((s, p) => s + p[c], 0) / mine.length);
    }
  }
  return centres.map((centre, j) => ({ centre, count: assign.filter((a) => a === j).length })).sort((a, b) => b.count - a.count);
}

// Von Kries-style white balance: scale channels so the tapped paper sample becomes neutral (§3.5 step 0).
export function calibrationFrom(rgb) {
  const target = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map((c) => (c > 0 ? target / c : 1));
}

// §3.5 steps 1–4 and 7. `data` is ImageData-like {data, width, height}.
export function extractColours({ data, width, height }, swatches, { calib, rng } = {}) {
  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) { hasAlpha = true; break; }
  const scale = calib || [1, 1, 1];
  const labAt = (x, y) => { const i = (y * width + x) * 4; return rgbToLab([0, 1, 2].map((c) => Math.min(255, data[i + c] * scale[c]))); };
  const bw = Math.max(1, Math.round(Math.min(width, height) * 0.05));
  const inBorder = (x, y) => x < bw || y < bw || x >= width - bw || y >= height - bw;
  // Background = the main colours of the outer 5% frame (a floor or bed can be 2–3 colours), in the same calibrated space.
  let bg = [];
  if (!hasAlpha) {
    const bpx = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (inBorder(x, y)) bpx.push(labAt(x, y));
    bg = kmeans(bpx, 3, 6, rng).filter((c) => c.count / bpx.length >= 0.15).map((c) => c.centre);
  }
  // The garment is usually centred: middle pixels count double.
  const mid = (x, y) => x > width * 0.25 && x < width * 0.75 && y > height * 0.25 && y < height * 0.75;
  const px = [];
  let edges = 0, n = 0, prevLab = null;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (hasAlpha ? data[(y * width + x) * 4 + 3] < 128 : inBorder(x, y)) continue;
    const lab = labAt(x, y);
    if (bg.some((b) => deltaE2000(lab, b) < 12)) continue;
    if (prevLab && deltaE2000(lab, prevLab) > 15) edges++;
    prevLab = lab; n++;
    px.push(lab);
    if (mid(x, y)) px.push(lab);
  }
  if (!px.length) return null;
  // Merge clusters that are just lighter/darker folds of the same colour, so "secondary" is a real second colour.
  const merged = [];
  for (const c of kmeans(px, Math.min(5, px.length), 8, rng)) {
    const m = merged.find((x) => deltaE2000(x.centre, c.centre) < 12);
    if (m) { const t = m.count + c.count; m.centre = m.centre.map((v, i) => (v * m.count + c.centre[i] * c.count) / t); m.count = t; }
    else merged.push({ ...c });
  }
  const clusters = merged.sort((a, b) => b.count - a.count).filter((c) => c.count / px.length >= 0.1);
  const primary = describeColour(clusters[0].centre, swatches);
  const out = { primary };
  if (clusters[1]) out.secondary = describeColour(clusters[1].centre, swatches);
  const acc = clusters.slice(2).find((c) => deltaE2000(c.centre, clusters[0].centre) > 20);
  if (acc) out.accent = describeColour(acc.centre, swatches);
  // Pattern hint (§3.5 step 7): lots of colour edges suggests a pattern for the user to confirm.
  out.patternHint = edges / n > 0.18;
  return out;
}
