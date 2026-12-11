// Profile & colouring (§4): attributes, temperature offset, style sliders, undertone quiz,
// selfie drape test, palette editor, "About colour" caveats.
import * as DB from './db.js';
import { S, h, chips, toggle, toast, sheet, confirmSheet, label, filePicker, reloadState , put, swap } from './ui-common.js';
import { processPhoto, loadImage } from './images.js';
import { rgbToLab } from './colour.js';
import { go } from './app.js';
import { swatchPicker } from './ui-wardrobe.js';

const HAIR = ['black', 'dark-brown', 'medium-brown', 'light-brown', 'dark-blonde', 'blonde', 'red-auburn', 'grey'];
const EYES = ['dark-brown', 'medium-brown', 'hazel', 'green', 'grey', 'blue', 'light-blue'];
const SKIN = ['fair', 'light', 'light-medium', 'medium', 'medium-deep', 'deep', 'very-deep'];
const UNDERTONE = ['warm', 'cool', 'neutral', 'warm-olive', 'cool-olive', 'olive', 'unknown'];
// Approximate lightness for auto contrast (§4.1). ponytail: rough L* guesses; the user can override contrast.
const HAIR_L = { black: 15, 'dark-brown': 24, 'medium-brown': 32, 'light-brown': 42, 'dark-blonde': 52, blonde: 68, 'red-auburn': 40, grey: 62 };
const SKIN_L = { fair: 85, light: 78, 'light-medium': 70, medium: 62, 'medium-deep': 55, deep: 42, 'very-deep': 30 };

const save = async (patch) => { S.profile = await DB.saveProfile(patch); };

export function autoContrast(p, month = new Date().getMonth() + 1) {
  let si = SKIN.indexOf(p.skin);
  if (p.seasonalTan && [12, 1, 2, 3].includes(month)) si = Math.min(SKIN.length - 1, si + 1); // tan shifts depth one step Dec–Mar
  const d = Math.abs((HAIR_L[p.hair] ?? 30) - (SKIN_L[SKIN[si]] ?? 55));
  return d >= 40 ? 'high' : d >= 20 ? 'medium' : 'low';
}

export async function render(view) {
  const p = S.profile;
  const slider = (key, left, right) => {
    const out = h('output', String(p.sliders[key]));
    return h('div', h('div.row.between.small', h('span', left), out, h('span', right)),
      h('input', { type: 'range', min: 0, max: 100, value: p.sliders[key], 'aria-label': `${left} to ${right}`, oninput: (e) => (out.textContent = e.target.value), onchange: (e) => save({ sliders: { ...S.profile.sliders, [key]: +e.target.value } }) }));
  };
  const offOut = h('output', fmtOffset(p.tempOffsetC));
  const pal = p.palette;
  put(view, 
    h('h1', 'Profile & colouring'),
    h('section.card', h('h2', 'Clothes'),
      h('p.muted', 'Shows only the clothing types you wear, and uses the matching dress codes.'),
      chips([['men', 'Men’s'], ['women', 'Women’s']], p.wardrobe || 'men', async (v) => { if (v) { await save({ wardrobe: v }); go('profile'); } })),
    h('section.card', h('h2', 'My colouring'),
      h('label.field', 'Hair'), chips(HAIR, p.hair, (v) => v && save({ hair: v })),
      h('label.field', 'Eyes'), chips(EYES, p.eyes, (v) => v && save({ eyes: v })),
      h('label.field', 'Skin depth'), chips(SKIN, p.skin, (v) => v && save({ skin: v })),
      toggle('More tanned in summer (shifts depth one step Dec–Mar)', p.seasonalTan, (v) => save({ seasonalTan: v })),
      h('label.field', 'Undertone'), chips(UNDERTONE, p.undertone.value, (v) => v && save({ undertone: { ...p.undertone, value: v } })),
      h('p.muted', `Confidence: ${p.undertone.confidence}${p.undertone.provisional ? ' · provisional — take the quiz' : ''}`),
      h('label.field', 'Contrast'), chips(['low', 'medium', 'high'], p.contrast, (v) => v && save({ contrast: v })),
      h('button', { onclick: async () => { await save({ contrast: autoContrast(S.profile) }); go('profile'); } }, 'Estimate from hair & skin'),
      h('div.row', { style: { marginTop: '8px' } }, h('a.btn.primary', { href: '#quiz' }, 'Undertone quiz'), h('a.btn', { href: '#drape' }, 'Selfie drape test'))),
    h('section.card', h('h2', 'Temperature offset'),
      h('p.muted', 'I run hot (+) or cold (−). Added to feels-like before choosing layers. Each “too cold / too warm” rating nudges it by 0.5°C.'),
      h('div.row.between.small', h('span', '−5 (I run cold)'), offOut, h('span', '+5 (I run hot)')),
      h('input', { type: 'range', min: -5, max: 5, step: 0.5, value: p.tempOffsetC, 'aria-label': 'Temperature offset', oninput: (e) => (offOut.textContent = fmtOffset(+e.target.value)), onchange: (e) => save({ tempOffsetC: +e.target.value }) })),
    h('section.card', h('h2', 'Style'),
      slider('classicTrend', 'Classic', 'Trend'), slider('mutedBold', 'Muted', 'Bold'), slider('minimalLayered', 'Minimal', 'Layered'), slider('lightDark', 'Light', 'Dark'),
      h('p.muted', 'Light ↔ dark defaults to 35 (leaning lighter). It also sets how much the darker Melbourne baseline counts.')),
    h('section.card', h('h2', 'Palette'), h('p.muted', pal.label + (p.undertone.provisional ? ' — provisional, take the undertone quiz' : '')),
      h('div.chips', pal.best.slice(0, 12).map((n) => dotChip(n))),
      h('p.small', h('b', 'Love: '), pal.love.length ? pal.love.map(label).join(', ') : 'none', ' · ', h('b', 'Never: '), pal.never.length ? pal.never.map(label).join(', ') : 'none'),
      h('div.row', h('a.btn.primary', { href: '#palette' }, 'Edit palette'), h('a.btn', { href: '#about-colour' }, 'About colour'))),
  );
}
const fmtOffset = (v) => `${v > 0 ? '+' : ''}${v}°C`;
const dotChip = (n) => h('span.chip.swatch', h('span.dot', { style: { background: S.data.swatches.swatches[n] } }), label(n));

// ---------------- Undertone quiz (§4.2) ----------------
const QUIZ = [
  ['veins', 'Wrist / neck veins in daylight look…', [['cool', 'Blue / purple'], ['warm', 'Green'], ['neutral', 'A mix'], ['olive', 'Greenish / teal']]],
  ['metal', 'Gold vs silver near your face…', [['cool', 'Silver looks better'], ['warm', 'Yellow gold looks better'], ['neutral', 'Both look fine'], ['olive', 'Both “sort of”, gold slightly better']]],
  ['white', 'Pure white vs cream under your chin…', [['cool', 'Rosy; white looks good'], ['warm', 'Yellow; cream looks better'], ['neutral', 'Both fine'], ['olive', 'Grey / green / sallow against pure white']]],
  ['sun', 'In the sun you…', [['cool', 'Burn easily'], ['warm', 'Tan easily'], ['neutral', 'Burn, then tan'], ['olive', 'Tan easily, rarely burn']]],
  ['mirror', 'Your skin in the mirror looks…', [['cool', 'Pink / rosy'], ['warm', 'Golden / peachy'], ['neutral', 'Neither'], ['olive', 'Ashen / grey / green tinge']]],
];

export function scoreUndertone(answers, drape = {}) {
  const s = { cool: 0, warm: 0, neutral: 0, olive: 0 };
  for (const v of Object.values(answers)) if (s[v] !== undefined) s[v] += 1;
  for (const v of Object.values(drape)) if (v === 'warm' || v === 'cool') s[v] += 2; // drape answers count double
  const lean = s.warm - s.cool;
  let value;
  if (s.olive >= 2) value = lean > 1 ? 'warm-olive' : lean < -1 ? 'cool-olive' : 'olive';
  else value = Object.entries(s).filter(([k]) => k !== 'olive').sort((a, b) => b[1] - a[1])[0][0];
  const sorted = Object.values(s).sort((a, b) => b - a);
  const margin = sorted[0] - sorted[1] + Math.abs(lean) / 2;
  const confidence = margin >= 3 ? 'high' : margin >= 1.5 ? 'medium' : 'low';
  const paletteId = value.includes('warm') ? 'warm-olive' : value.includes('cool') ? 'cool-olive' : 'neutral-warm-olive';
  return { value, confidence, paletteId, scores: s, provisional: value === 'olive' || confidence === 'low' };
}

export async function renderQuiz(view) {
  const answers = { ...(S.profile.quiz || {}) };
  const result = h('div');
  const show = () => {
    const r = scoreUndertone(answers, S.profile.drape);
    swap(result, h('div.card', h('h2', 'Result: ' + label(r.value)), h('p', `Confidence: ${r.confidence}${Object.keys(S.profile.drape || {}).length ? ' (includes your drape test)' : ''}`),
      h('p.muted', `Scores — warm ${r.scores.warm} · cool ${r.scores.cool} · neutral ${r.scores.neutral} · olive ${r.scores.olive}`),
      h('p', 'Suggested palette: ', h('b', S.data.palettes[r.paletteId].label)),
      h('div.row', h('button.primary', { onclick: async () => {
        const replace = await confirmSheet('Use this result?', `Sets your undertone to ${label(r.value)} and switches to the ${S.data.palettes[r.paletteId].label} palette (your palette edits are replaced).`, 'Use it');
        if (!replace) return;
        await save({ quiz: answers, undertone: { value: r.value, confidence: r.confidence, provisional: r.provisional }, paletteId: r.paletteId, palette: structuredClone(S.data.palettes[r.paletteId]) });
        toast('Saved'); go(S.settings.onboarded ? 'profile' : 'welcome/5');
      } }, 'Use this result'), h('a.btn', { href: '#drape' }, 'Add selfie drape test'))));
  };
  put(view, h('h1', 'Undertone quiz'), h('p.muted', 'About 2 minutes. Daylight, no filters, no make-up near the jaw.'),
    ...QUIZ.map(([k, q, opts]) => h('section.card', h('h3', q), chips(opts, answers[k], (v) => { answers[k] = v; show(); }, { big: true, name: q }))),
    h('div.notice.warn', h('p.small', 'Caveats: veins are hard to read on tanned skin; wrists may not match your face; the jewellery test is subjective; none of these tests is scientifically validated. Your outfit ratings refine the result over time.')),
    result);
  show();
}

// ---------------- Selfie drape test (§4.2 optional step) ----------------
const PAIRS = [
  ['palette', 'Warm-olive vs cool-olive palette', ['#6b6b3a', '#c9a227'], ['#1f3b2c', '#5e2a4a']],
  ['rust-berry', 'Rust vs berry', ['#a0472a'], ['#8b2252']],
  ['cream-white', 'Cream vs optic white', ['#ede2c8'], ['#fafafa']],
  ['camel-grey', 'Camel vs grey', ['#c19a6b'], ['#808080']],
];
export async function renderDrape(view) {
  put(view, h('h1', 'Selfie drape test'),
    h('p', 'Take a daylight selfie (no filter). You’ll see your face framed by two colours at a time — tap whichever makes your skin look clearer and healthier.'),
    h('p.muted', 'The photo stays on this phone and you can delete it straight after.'));
  const stage = h('div');
  put(view, h('div.row', h('button.primary', { onclick: () => pick('user') }, '🤳 Take selfie'), h('button', { onclick: () => pick() }, 'Choose photo')), stage);
  async function pick(capture) {
    const [f] = await filePicker({ capture });
    if (!f) return;
    const { full } = await processPhoto(f);
    const img = await loadImage(full);
    const box = { x: 0.3, y: 0.2, s: 0.4 };
    const ar = img.naturalWidth / img.naturalHeight;
    const url = URL.createObjectURL(full);
    const el = h('img', { src: url, alt: 'Your selfie — drag the box over your face' });
    const frame = h('div.box');
    const place = () => Object.assign(frame.style, { left: box.x * 100 + '%', top: box.y * 100 + '%', width: box.s * 100 + '%', height: box.s * ar * 100 * 1.25 + '%' });
    let drag = null;
    el.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY, box.x, box.y]; el.setPointerCapture(e.pointerId); e.preventDefault(); });
    el.addEventListener('pointermove', (e) => { if (!drag) return; const r = el.getBoundingClientRect(); box.x = Math.max(0, Math.min(1 - box.s, drag[2] + (e.clientX - drag[0]) / r.width)); box.y = Math.max(0, Math.min(0.9, drag[3] + (e.clientY - drag[1]) / r.height)); place(); });
    el.addEventListener('pointerup', () => (drag = null));
    place();
    swap(stage, h('h2', '1. Frame your face'), h('div.tapimg', el, frame),
      h('label.field', 'Box size'), h('input', { type: 'range', min: 0.15, max: 0.9, step: 0.01, value: box.s, oninput: (e) => { box.s = +e.target.value; place(); } }),
      h('button.primary', { style: { marginTop: '8px' }, onclick: () => runPairs(img, box, ar, full, url) }, 'Start'));
  }
  async function runPairs(img, box, ar, blob, url) {
    const crop = { x: box.x, y: box.y, w: box.s, h: Math.min(1 - box.y, box.s * ar * 1.25) };
    const face = (canvas) => {
      const ctx = canvas.getContext('2d');
      canvas.width = 300; canvas.height = 400;
      ctx.drawImage(img, crop.x * img.naturalWidth, crop.y * img.naturalHeight, crop.w * img.naturalWidth, crop.h * img.naturalHeight, 0, 0, 300, 400);
      return canvas;
    };
    const answers = {};
    for (const [id, title, warm, cool] of PAIRS) {
      const flip = Math.random() < 0.5; // randomise sides
      const opt = (cols, v) => h('button', { 'aria-label': v === 'warm' ? 'Option A' : 'Option B', style: { borderTopColor: cols[0], borderLeftColor: cols[0], borderBottomColor: cols[1] || cols[0], borderRightColor: cols[1] || cols[0] }, onclick: () => resolveP(v) }, face(h('canvas')));
      let resolveP;
      const p = new Promise((r) => (resolveP = r));
      swap(stage, h('h2', title), h('p.muted', 'Tap the better one.'), h('div.drape', ...(flip ? [opt(cool, 'cool'), opt(warm, 'warm')] : [opt(warm, 'warm'), opt(cool, 'cool')])), h('button', { onclick: () => resolveP(null) }, 'Can’t tell'));
      const v = await p;
      if (v) answers[id] = v;
    }
    // Skin & hair lightness from the selfie → contrast estimate.
    const c = face(h('canvas'));
    const ctx = c.getContext('2d');
    const avgL = (x, y, w, hh) => { const d = ctx.getImageData(x, y, w, hh).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } return rgbToLab([r / n, g / n, b / n])[0]; };
    const skinL = avgL(110, 170, 80, 80), hairL = avgL(110, 2, 80, 30);
    const diff = Math.abs(skinL - hairL);
    const contrast = diff >= 40 ? 'high' : diff >= 20 ? 'medium' : 'low';
    await save({ drape: answers });
    URL.revokeObjectURL(url);
    swap(stage, h('div.card', h('h2', 'Done'),
      h('p', `Your picks: ${Object.values(answers).filter((v) => v === 'warm').length} warm, ${Object.values(answers).filter((v) => v === 'cool').length} cool. They count double in the quiz.`),
      h('p', `Estimated contrast from the selfie: ${contrast} (skin L* ${Math.round(skinL)}, hair L* ${Math.round(hairL)}).`),
      h('div.row', h('button', { onclick: async () => { await save({ contrast }); toast('Contrast updated'); } }, 'Use this contrast'),
        h('button', { onclick: async () => { const id = await DB.addPhoto('profile-selfie', 'selfie', blob); await save({ selfiePhotoId: id }); toast('Selfie kept on this device'); } }, 'Keep selfie'),
        h('a.btn.primary', { href: '#quiz' }, 'See quiz result')),
      h('p.muted', 'Not kept unless you tap “Keep selfie”.')));
  }
  if (S.profile.selfiePhotoId) put(view, h('button.danger', { onclick: async () => { await DB.deletePhoto(S.profile.selfiePhotoId); await save({ selfiePhotoId: null }); toast('Selfie deleted'); go('drape'); } }, 'Delete saved selfie'));
}

// ---------------- Palette editor (§4.3, §8.2 #6) ----------------
const ROLES = [['best', 'Best near face'], ['neutrals', 'Core neutrals'], ['accents', 'Accents (one piece)'], ['careNearFace', 'Care near face'], ['love', 'Colours I love (bonus)'], ['never', 'Never wear (hard exclude)']];
export async function renderPalette(view) {
  const pal = structuredClone(S.profile.palette);
  const persist = async () => { await save({ palette: pal }); go('palette'); };
  put(view, h('h1', 'Palette'), h('p.muted', (pal.label || '') + (S.profile.undertone.provisional ? ' · Provisional — take the undertone quiz' : '')),
    h('p.small', 'Tap a colour to move it between groups. The palette is a weighted preference; only “never wear” blocks.'),
    ...ROLES.map(([k, title]) => h('section.card', h('h2', title),
      h('div.chips', (pal[k] || []).map((n) => h('button.chip.swatch', { onclick: async () => {
        const to = await sheet(label(n), (close) => h('div.stack', ROLES.filter(([r]) => r !== k).map(([r, t]) => h('button', { style: { width: '100%' }, onclick: () => close(r) }, 'Move to ' + t)), h('button.danger', { style: { width: '100%' }, onclick: () => close('remove') }, 'Remove')));
        if (!to) return;
        pal[k] = pal[k].filter((x) => x !== n);
        if (to !== 'remove') pal[to] = [...new Set([...(pal[to] || []), n])];
        persist();
      } }, h('span.dot', { style: { background: S.data.swatches.swatches[n] } }), label(n))),
      h('button.chip', { onclick: async () => { const n = await swatchPicker('Add to ' + title); if (n) { pal[k] = [...new Set([...(pal[k] || []), n])]; persist(); } } }, '＋ Add')))),
    h('section.card', h('h2', 'Presets'), h('div.row', Object.entries(S.data.palettes).filter(([k]) => !k.startsWith('_')).map(([id, p]) => h('button', { onclick: async () => {
      if (await confirmSheet('Use ' + p.label + '?', 'Replaces your palette edits.', 'Use preset')) { await save({ paletteId: id, palette: structuredClone(p) }); go('palette'); }
    } }, p.label)))));
}

export async function renderAbout(view) {
  put(view, h('h1', 'About colour'), h('div.card',
    h('p', 'Your default palette assumes brown hair, brown eyes and tanned/olive skin — most likely in the “Autumn” family (warm, deep or soft autumn). Before the quiz OutfitPicker uses a ', h('b', 'neutral-warm olive'), ' palette.'),
    h('h2', 'The honest caveat'),
    h('p', 'Seasonal colour analysis comes from the consultant tradition, not controlled research. Studies and data analyses have found weak agreement between systems and with expert classifications. The narrowest real evidence is that people tend to pick warmer clothing colours for tanned skin.'),
    h('p', 'So in OutfitPicker the palette is a ', h('b', 'weighted preference, never a hard filter'), ' — and your 👍/👎 ratings can override it. Only colours you mark “never wear” are excluded.'),
    h('h2', 'Undertone tests'),
    h('p', 'Veins are hard to read on tanned skin, wrists may not match your face, and the jewellery test is subjective. None of these tests is scientifically validated. The selfie drape test helps, but lighting and screens change colours too.'),
    h('h2', 'Photos and colour'),
    h('p', 'Phone cameras shift colours. Shoot in daylight without flash, and put a sheet of white paper in the shot so the app can correct the colour cast. You can always correct a colour by hand.'),
    h('p.muted', 'Several olive-skin palette sources are commercial colour-analysis sites; treat them as starting points.')));
}
