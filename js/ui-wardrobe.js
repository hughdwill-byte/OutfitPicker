// Wardrobe grid + filters + Inbox (§5.3, §8.2 #3), Add item / shop image / wardrobe sprint (§5.3),
// item detail & edit with flip, colours, chips, variants (§5.2, §5.4, §5.5, §8.2 #4).
import * as DB from './db.js';
import { guessCategory, categoryShown, makeItem, uid } from './rules.js';
import { describeColour, extractColours, calibrationFrom, rgbToLab } from './colour.js';
import { processPhoto, pixelsOf, sampleAt, loadImage } from './images.js';
import { invalidateCompat, HOWTO } from './generator.js';
import { S, h, $, chips, toggle, toast, sheet, confirmSheet, label, photo, flipPhoto, swatch, filePicker, safeSave, riskPill, ready, drafts, reloadState, isStandalone, isIOS, swipe , put, swap } from './ui-common.js';
import { go } from './app.js';
import { exportBackup, firstTenChecklist } from './ui-settings.js';

const SLOT_TABS = [['all', 'All'], ['top', 'Tops'], ['mid', 'Mid'], ['outer', 'Outer'], ['bottom', 'Bottoms'], ['shoes', 'Shoes'], ['acc', 'Accessories']];
const ACC = ['belt', 'tie', 'hat', 'sunglasses', 'glasses', 'scarf', 'watch', 'pocketsquare', 'bag', 'earrings', 'necklace', 'bracelet', 'rings', 'jewellery'];
const W = { tab: 'all', q: '', sort: 'recent', showBacks: false, f: {} };

// ---------------- Grid ----------------
export async function render(view) {
  const items = ready();
  const nd = drafts().length;
  const list = h('div');
  const head = h('div.row.between', h('h1', 'Wardrobe'), h('a.btn', { href: '#add' }, '＋ Add'));
  const counts = h('p.muted', `${items.length} ready · `, h('a', { href: '#inbox' }, `${nd} in Inbox`));
  put(view, head, counts, h('div.row', riskPill(async () => { await exportBackup(); go('wardrobe'); })));
  if (!items.length && !nd) {
    put(view, h('div.card', h('h2', 'Start with 10 items'), firstTenChecklist(),
      h('div.row', h('a.btn.primary', { href: '#add' }, 'Add an item'), h('a.btn', { href: '#sprint' }, 'Wardrobe sprint'),
        h('button', { onclick: async () => { await DB.loadDemo(S.data, S.profile.wardrobe); await reloadState(); go('wardrobe'); } }, 'Load demo wardrobe'))));
    return;
  }
  const search = h('input', { type: 'search', placeholder: 'Search name, colour, notes…', value: W.q, 'aria-label': 'Search', oninput: (e) => { W.q = e.target.value; draw(); } });
  const sort = h('select', { 'aria-label': 'Sort', onchange: (e) => { W.sort = e.target.value; draw(); } },
    [['recent', 'Recently added'], ['name', 'Name'], ['colour', 'Colour'], ['most', 'Most worn'], ['least', 'Least worn']].map(([v, l]) => h('option', { value: v, selected: W.sort === v }, l)));
  put(view, 
    h('div.chips.scroll', SLOT_TABS.map(([v, l]) => h('button.chip', { 'aria-pressed': String(W.tab === v), onclick: () => { W.tab = v; go('wardrobe'); } }, l)), h('a.chip.btn', { href: '#inbox' }, `Inbox (${nd})`)),
    h('div.row', h('div.grow', search), sort),
    h('div.row', h('button', { onclick: filterSheet }, '⚙︎ Filters' + (Object.values(W.f).some((v) => v?.length || v) ? ' •' : '')), toggle('Show backs', W.showBacks, (v) => { W.showBacks = v; draw(); })),
    list);
  function draw() {
    let xs = items.filter((i) => W.tab === 'all' || (W.tab === 'acc' ? ACC.includes(i.slot) : i.slot === W.tab));
    const q = W.q.toLowerCase();
    if (q) xs = xs.filter((i) => [i.name, i.brand, i.product, i.notes, i.colours.primary.name, i.category, i.material].join(' ').toLowerCase().includes(q));
    const f = W.f;
    if (f.category?.length) xs = xs.filter((i) => f.category.includes(i.category));
    if (f.colour?.length) xs = xs.filter((i) => f.colour.includes(i.colours.primary.name));
    if (f.formality) xs = xs.filter((i) => i.formality[0] <= f.formality && i.formality[1] >= f.formality);
    if (f.season?.length) xs = xs.filter((i) => !i.seasons.length || i.seasons.some((s) => f.season.includes(s)));
    if (f.status?.length) xs = xs.filter((i) => f.status.includes(i.availability));
    const by = { recent: (a, b) => b.createdAt - a.createdAt, name: (a, b) => a.name.localeCompare(b.name), colour: (a, b) => a.colours.primary.h - b.colours.primary.h || a.colours.primary.L - b.colours.primary.L, most: (a, b) => b.timesWorn - a.timesWorn, least: (a, b) => a.timesWorn - b.timesWorn };
    xs.sort(by[W.sort]);
    swap(list, xs.length ? h('div.grid', xs.map(tile)) : h('p.muted', 'Nothing matches.'));
  }
  draw();
}

function tile(i) {
  return h('a.tile' + (i.availability !== 'clean' ? '.unavailable' : ''), { href: '#item/' + i.id, 'aria-label': `${i.name}, ${i.colours.primary.name.replace(/-/g, ' ')}` },
    flipPhoto(i, { showBack: W.showBacks }), h('div.t', h('span.dot', { style: { background: i.colours.primary.hex } }), h('span', i.name)));
}

async function filterSheet() {
  const cats = [...new Set(ready().map((i) => i.category))];
  const cols = [...new Set(ready().map((i) => i.colours.primary.name))];
  await sheet('Filters', (close) => h('div',
    h('label.field', 'Category'), chips(cats.map((c) => [c, S.data.rules.categories[c]?.label || c]), W.f.category, (v) => (W.f.category = v), { multi: true }),
    h('label.field', 'Colour'), chips(cols, W.f.colour, (v) => (W.f.colour = v), { multi: true }),
    h('label.field', 'Formality'), chips([[1, '1 Gym'], [2, '2 Casual'], [3, '3 Smart casual'], [4, '4 Business'], [5, '5 Black tie']], W.f.formality, (v) => (W.f.formality = v)),
    h('label.field', 'Season'), chips(['summer', 'autumn', 'winter', 'spring'], W.f.season, (v) => (W.f.season = v), { multi: true }),
    h('label.field', 'Status'), chips(['clean', 'worn', 'wash', 'repair', 'stored'], W.f.status, (v) => (W.f.status = v), { multi: true }),
    h('div.row.end', h('button', { onclick: () => { W.f = {}; close(); } }, 'Clear'), h('button.primary', { onclick: () => close() }, 'Apply'))));
  go('wardrobe');
}

// ---------------- Inbox (drafts as swipe cards) ----------------
export async function renderInbox(view) {
  const ds = drafts();
  put(view, h('div.row.between', h('h1', 'Inbox'), h('a.btn', { href: '#wardrobe' }, 'Wardrobe')),
    h('p.muted', `${ds.length} draft${ds.length === 1 ? '' : 's'} — left out of outfits until confirmed. One tap on a category confirms.`));
  if (!ds.length) { put(view, h('p', 'All caught up ✓'), h('a.btn', { href: '#sprint' }, 'Start a wardrobe sprint')); return; }
  const it = ds[0];
  const last = localStorage.getItem('outfitpicker:lastCategory');
  const lastCat = last && S.data.rules.categories[last] ? last : null;
  const confirm = async (cat) => {
    localStorage.setItem('outfitpicker:lastCategory', cat);
    applyCategoryDefaults(it, cat);
    it.status = 'ready';
    await safeSave(() => DB.saveItem(it));
    invalidateCompat(it.id);
    await reloadState();
    toast(`${it.name} confirmed`);
    go('inbox');
  };
  const card = h('div.card.inbox-card',
    flipPhoto(it, { thumb: false }),
    h('p', h('b', it.name), ' ', swatch(it.colours.primary), it.colours.secondary ? [' + ', swatch(it.colours.secondary)] : null),
    it.patternHint ? h('p.muted', 'Looks patterned? Set it in More details.') : null,
    lastCat ? h('button.primary', { style: { width: '100%' }, onclick: () => confirm(lastCat) }, `Same as last: ${S.data.rules.categories[lastCat].label}`) : null,
    h('p.muted', 'Or tap the category:'),
    ...Object.entries(groupCats()).map(([slot, cats]) => h('details', h('summary', S.data.rules.slots.labels[slot] || label(slot)), chips(cats.map(([k, c]) => [k, c.label]), null, (v) => v && confirm(v), { big: true }))),
    h('div.row', { style: { justifyContent: 'center', marginTop: '10px' } },
      h('a.btn', { href: '#item/' + it.id }, 'More details'),
      h('button', { onclick: () => moveToEnd(it.id) }, 'Skip →'),
      h('button.danger', { onclick: async () => { if (await confirmSheet('Delete draft?', it.name, 'Delete', true)) { await DB.deleteItem(it.id); await reloadState(); go('inbox'); } } }, 'Delete')));
  swipe(card, { left: () => moveToEnd(it.id) });
  put(view, card);
}
let inboxOrder = [];
function moveToEnd(id) { inboxOrder = [...inboxOrder.filter((x) => x !== id), id]; S.items.sort((a, b) => inboxOrder.indexOf(a.id) - inboxOrder.indexOf(b.id)); go('inbox'); }

// Rule-based suggestions for warmth, formality, ironing etc. when the category is chosen (§5.3 step 4).
function applyCategoryDefaults(it, cat) {
  const d = makeItem({ category: cat, material: it.material, weight: it.weight }, S.data);
  Object.assign(it, { category: cat, slot: d.slot, warmth: d.warmth, formality: d.formality, needsIroning: d.needsIroning, sleeves: d.sleeves, untuckedDesign: d.untuckedDesign });
  it.weather = { ...it.weather, rainOK: d.weather.rainOK || it.weather.rainOK, windOK: d.weather.windOK || it.weather.windOK };
  if (!it.nameEdited) it.name = `${label(it.colours.primary.name)} ${S.data.rules.categories[cat].label.toLowerCase()}`;
}

function groupCats() {
  const g = {};
  for (const [k, c] of Object.entries(S.data.rules.categories)) if (categoryShown(c, S.profile.wardrobe || 'men')) (g[c.slot] ||= []).push([k, c]);
  return g;
}

// ---------------- Add item ----------------
let calib = null; // remembered across a batch (§3.5 step 0)

function a2hsGate(view) {
  if (isStandalone() || !isIOS() || S.settings.a2hsOverride) return false;
  put(view, h('div.card', h('h1', 'Add to Home Screen first'),
    h('p', 'Photos added in a Safari tab are deleted after 7 days without a visit, and they won’t show up in the Home Screen app.'),
    h('ol', h('li', 'Share ⎙ → Add to Home Screen'), h('li', 'Open OutfitPicker from your Home Screen')),
    h('button', { onclick: async () => { S.settings = await DB.saveSettings({ a2hsOverride: true }); go('add'); } }, 'I understand — add here anyway')));
  return true;
}

export async function renderAdd(view) {
  if (a2hsGate(view)) return;
  put(view, h('h1', 'Add an item'),
    h('div.card.tip', h('h3', 'Tips for great photos'),
      h('ol.small',
        h('li', h('b', 'Lift the subject: '), 'in Photos, touch and hold the garment → Copy/Share (or Files → Quick Actions → Remove Background).'),
        h('li', h('b', 'Or shoot flat '), 'on a plain sheet (white sheet; dark sheet for light clothes), in daylight, no flash.'),
        h('li', h('b', 'Add a sheet of white paper '), 'in the shot to calibrate colour — you can tap it next.'))),
    h('div.stack',
      h('button.primary', { style: { width: '100%' }, onclick: () => start({ capture: 'environment' }) }, '📷 Camera'),
      h('button', { style: { width: '100%' }, onclick: () => start({}) }, '🖼️ Photo library'),
      h('button', { style: { width: '100%' }, onclick: () => start({ shop: true }) }, '🛍️ Shop image / screenshot'),
      h('a.btn', { href: '#sprint', style: { width: '100%' } }, '⚡ Wardrobe sprint (many items)')));
}

async function start({ capture, shop = false }) {
  const [file] = await filePicker({ capture });
  if (!file) return;
  const crop = shop ? await cropSheet(file) : null;
  if (shop && crop === null) return;
  toast('Processing photo…');
  const item = await createDraft(file, { crop, source: shop ? 'product-image' : 'photo', askCalib: !shop });
  if (!shop) {
    const back = await sheet('Add back photo?', (close) => h('div', h('p', 'Back prints, pleats, yokes and vents matter — and people see you from behind.'),
      h('div.stack', h('button.primary', { style: { width: '100%' }, onclick: () => close('environment') }, '📷 Camera'), h('button', { style: { width: '100%' }, onclick: () => close('library') }, '🖼️ Photo library'), h('button', { style: { width: '100%' }, onclick: () => close(null) }, 'Skip'))));
    if (back) {
      const [bf] = await filePicker({ capture: back === 'environment' ? 'environment' : undefined });
      if (bf) await addBack(item, bf);
    }
  }
  go('item/' + item.id + '/new');
}

// Photo(s) → processed blobs → colours → draft item in the Inbox (so nothing is lost if you stop half-way).
async function createDraft(file, { crop = null, source = 'photo', askCalib = false, sprint = false } = {}) {
  const { full, thumb } = await processPhoto(file, crop);
  if (askCalib) calib = await calibrationSheet(full, !!calib);
  const px = await pixelsOf(full, 128);
  const cols = extractColours(px, S.data.swatches.swatches, { calib }) || { primary: describeColour('#808080', S.data.swatches.swatches) };
  const id = uid();
  // No guess from the photo's shape (it was usually wrong): the Inbox offers "same as last" and the editor guesses from the product name.
  const item = makeItem({ id, category: S.data.rules.categories[localStorage.getItem('outfitpicker:lastCategory')] ? localStorage.getItem('outfitpicker:lastCategory') : 'tee', status: 'draft', source, colours: cols }, S.data);
  item.patternHint = cols.patternHint;
  await safeSave(async () => {
    item.photos.front = await DB.addPhoto(id, 'front', full);
    item.photos.frontThumb = await DB.addPhoto(id, 'frontThumb', thumb);
    await DB.saveItem(item, { isNew: true });
  });
  await reloadState();
  return item;
}

// Product photo from the clipboard (copied in Safari) or a saved image.
function productPhotoSheet() {
  return sheet('Use a product photo', (close) => h('div',
    h('p.muted', 'In Safari, touch and hold the product photo → Copy (or Save to Photos), then come back here.'),
    h('div.stack',
      navigator.clipboard?.read ? h('button.primary', { style: { width: '100%' }, onclick: async () => {
        try {
          for (const ci of await navigator.clipboard.read()) { const t = ci.types.find((x) => x.startsWith('image/')); if (t) return close(await ci.getType(t)); }
          toast('No image copied yet — copy the photo first');
        } catch { toast('Paste not allowed — save the photo and pick it instead'); }
      } }, '📋 Paste copied image') : null,
      h('button', { style: { width: '100%' }, onclick: async () => { const [f] = await filePicker({}); close(f || null); } }, '🖼️ Pick saved image'))));
}

async function addBack(item, file) {
  const { full, thumb } = await processPhoto(file);
  await safeSave(async () => {
    await DB.deletePhoto(item.photos.back); await DB.deletePhoto(item.photos.backThumb);
    item.photos.back = await DB.addPhoto(item.id, 'back', full);
    item.photos.backThumb = await DB.addPhoto(item.id, 'backThumb', thumb);
    await DB.saveItem(item);
  });
}

// Optional paper calibration tap (§3.5 step 0).
async function calibrationSheet(blob, haveBatch) {
  const url = URL.createObjectURL(blob);
  const res = await sheet('White paper in the photo?', (close) => {
    const img = h('img', { src: url, alt: 'Your photo — tap the white paper' });
    img.addEventListener('click', async (e) => {
      const r = img.getBoundingClientRect();
      const rgb = await sampleAt(blob, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      if (Math.min(...rgb) < 90) { toast('That looks too dark for paper — tap the white sheet'); return; }
      close(calibrationFrom(rgb));
    });
    return h('div', h('p', 'Tap the white paper to correct the colour cast. The correction is remembered for the rest of this batch.'),
      h('div.tapimg', img), h('div.row', { style: { marginTop: '8px' } }, haveBatch ? h('button', { onclick: () => close('keep') }, 'Use last calibration') : null, h('button', { onclick: () => close('none') }, 'No paper — skip')));
  });
  URL.revokeObjectURL(url);
  return res === 'keep' ? calib : res === 'none' || !res ? null : res;
}

// Crop step for shop images: drag a box over the garment.
async function cropSheet(file) {
  const img0 = await loadImage(file);
  const url = URL.createObjectURL(file);
  return sheet('Crop to the garment', (close) => {
    const img = h('img', { src: url, alt: 'Drag over the garment' });
    const box = h('div.box', { style: { display: 'none' } });
    let a = null, crop = null;
    const pos = (e) => { const r = img.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
    img.addEventListener('pointerdown', (e) => { a = pos(e); img.setPointerCapture(e.pointerId); e.preventDefault(); });
    img.addEventListener('pointermove', (e) => {
      if (!a) return;
      const b = pos(e);
      crop = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
      Object.assign(box.style, { display: 'block', left: crop.x * 100 + '%', top: crop.y * 100 + '%', width: crop.w * 100 + '%', height: crop.h * 100 + '%' });
    });
    img.addEventListener('pointerup', () => (a = null));
    return h('div', h('p.muted', `Drag a box around the item (${img0.naturalWidth}×${img0.naturalHeight}). Skip to use the whole image.`), h('div.tapimg', img, box),
      h('div.row.end', { style: { marginTop: '8px' } }, h('button', { onclick: () => close({ x: 0, y: 0, w: 1, h: 1 }) }, 'Use whole image'), h('button.primary', { onclick: () => close(crop && crop.w > 0.05 && crop.h > 0.05 ? crop : { x: 0, y: 0, w: 1, h: 1 }) }, 'Crop')));
  });
}

// ---------------- Wardrobe sprint (§5.3) ----------------
export async function renderSprint(view) {
  if (a2hsGate(view)) return;
  const status = h('p.muted', { 'aria-live': 'polite' });
  let added = 0;
  const after = async () => {
    await reloadState();
    if (!added) return;
    const ok = await confirmSheet('Back up these photos now?', `${added} new item${added === 1 ? '' : 's'} are only on this phone.`, 'Export backup');
    if (ok) await exportBackup();
    go('inbox');
  };
  put(view, h('h1', 'Wardrobe sprint'),
    h('p', 'Add lots of items fast. Each becomes a draft in the Inbox with colours extracted; confirm categories later with one tap.'),
    h('div.card', h('h2', 'Choose many photos'), h('p.muted', 'Front photos only (add backs later).'),
      h('button.primary', { onclick: async () => {
        const files = await filePicker({ multiple: true });
        if (!files.length) return;
        calib = await calibrationSheet((await processPhoto(files[0])).full, !!calib);
        for (const [i, f] of files.entries()) {
          status.textContent = `Processing ${i + 1} of ${files.length}…`;
          try { await createDraft(f, { sprint: true }); added++; } catch (e) { toast('Skipped one photo: ' + e.message); }
        }
        status.textContent = `${added} drafts added`;
        after();
      } }, 'Select photos')),
    h('div.card', h('h2', 'Shoot in a loop'), h('p.muted', 'Front → back (optional) → next item.'),
      h('button.primary', { onclick: async function loop() {
        const [f] = await filePicker({ capture: 'environment' });
        if (!f) return after();
        status.textContent = 'Processing…';
        const it = await createDraft(f, { askCalib: !calib, sprint: true }); added++;
        const b = await sheet('Back photo?', (close) => h('div.row', h('button.primary', { onclick: () => close(true) }, '📷 Shoot back'), h('button', { onclick: () => close(false) }, 'Skip')));
        if (b) { const [bf] = await filePicker({ capture: 'environment' }); if (bf) await addBack(it, bf); }
        status.textContent = `${added} drafts added`;
        const more = await sheet('Next item?', (close) => h('div.row', h('button.primary', { onclick: () => close(true) }, '📷 Next item'), h('button', { onclick: () => close(false) }, 'Done')));
        if (more) loop(); else after();
      } }, 'Start shooting')),
    status, h('p', h('a', { href: '#inbox' }, `Inbox: ${drafts().length} drafts`)));
}

// ---------------- Item detail / edit ----------------
export async function renderItem(view, id, mode) {
  const orig = await DB.getItem(id);
  if (!orig) { put(view, h('p', 'Item not found.'), h('a.btn', { href: '#wardrobe' }, 'Back')); return; }
  const it = structuredClone(orig);
  const isNew = mode === 'new' || it.status === 'draft';
  const R = S.data.rules;
  const editor = h('div');
  // Desktop: list | detail (§8.3)
  if (matchMedia('(min-width: 900px)').matches) {
    const left = h('div.pane');
    await render(left);
    put(view, h('div.split', left, h('div', editor)));
  } else put(view, editor);
  const sec = (title, ...kids) => h('section.card', h('h2', title), ...kids);
  const stepper = (val, min, max, on) => {
    const out = h('output', String(val));
    const set = (v) => { val = Math.max(min, Math.min(max, v)); out.textContent = val; on(val); };
    return h('span.stepper', h('button', { 'aria-label': 'Decrease', onclick: () => set(val - 1) }, '−'), out, h('button', { 'aria-label': 'Increase', onclick: () => set(val + 1) }, '+'));
  };
  const applyCategory = (cat) => { applyCategoryDefaults(it, cat); draw(); };
  // Photo swaps are written straight away so a cancelled edit never points at a deleted photo.
  const persistPhotos = async () => { const cur = await DB.getItem(it.id); if (cur) { cur.photos = it.photos; cur.colours = it.colours; cur.source = it.source; await DB.saveItem(cur); } };
  const findOnline = () => {
    const q = [it.brand, it.product || [label(it.colours.primary.name), R.categories[it.category].label].join(' ')].filter(Boolean).join(' ');
    window.open('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q), '_blank', 'noopener');
  };
  const useProduct = async () => {
    const blob = await productPhotoSheet();
    if (!blob) return;
    const crop = await cropSheet(blob);
    if (crop === null) return;
    toast('Processing photo…');
    const { full, thumb } = await processPhoto(blob, crop);
    // Shop photos have a clean background and true colours: no paper calibration needed.
    const cols = extractColours(await pixelsOf(full, 128), S.data.swatches.swatches);
    const ok = await safeSave(async () => {
      if (it.photos.front && it.source !== 'product-image') it.photos.details = [...(it.photos.details || []), it.photos.front]; // keep your own photo
      else await DB.deletePhoto(it.photos.front);
      await DB.deletePhoto(it.photos.frontThumb);
      it.photos.front = await DB.addPhoto(it.id, 'front', full);
      it.photos.frontThumb = await DB.addPhoto(it.id, 'frontThumb', thumb);
      it.source = 'product-image';
      if (cols) it.colours = { primary: cols.primary, ...(cols.secondary ? { secondary: cols.secondary } : {}), ...(cols.accent ? { accent: cols.accent } : {}) };
      await persistPhotos();
    });
    if (ok === null) return;
    toast('Product photo and colours applied');
    draw();
  };
  async function save(andAnother = false) {
    if (!it.nameEdited && it.product) it.name = [it.brand, it.product].filter(Boolean).join(' ');
    else if (isNew && !it.nameEdited) it.name = `${label(it.colours.primary.name)} ${R.categories[it.category].label.toLowerCase()}`;
    it.status = 'ready';
    const ok = await safeSave(() => DB.saveItem(it));
    if (ok === null) return;
    invalidateCompat(it.id);
    await reloadState();
    toast('Saved ✓');
    go(andAnother ? 'add' : 'wardrobe');
  }
  function draw() {
    const c = R.categories[it.category];
    const guess = guessCategory([it.product, it.name].filter(Boolean).join(' '), S.data, S.profile.wardrobe || 'men');
    const fv = flipPhoto(it, { thumb: false });
    const linkables = ready().filter((x) => x.id !== it.id && x.slot !== it.slot && (x.slot === 'outer' || x.slot === 'bottom'));
    swap(editor, 
      h('div.row.between', h('h1', isNew ? 'New item' : it.name), h('a.btn', { href: '#wardrobe' }, 'Close')),
      it.source === 'product-image' && !it.photos.back ? h('div.notice', 'From a shop image — add a real photo of yours (and the back) when you can.') : null,
      h('div.photo-lg', fv), h('p.muted.small', { style: { textAlign: 'center' } }, 'Tap the photo to flip front/back'),
      h('div.row', { style: { justifyContent: 'center' } },
        h('button', { onclick: async () => { const [f] = await filePicker({}); if (f) { const { full, thumb } = await processPhoto(f); await DB.deletePhoto(it.photos.front); await DB.deletePhoto(it.photos.frontThumb); it.photos.front = await DB.addPhoto(it.id, 'front', full); it.photos.frontThumb = await DB.addPhoto(it.id, 'frontThumb', thumb); await persistPhotos(); draw(); } } }, 'Replace front'),
        h('button', { onclick: async () => { const [f] = await filePicker({}); if (f) { await addBack(it, f); draw(); } } }, it.photos.back ? 'Replace back' : 'Add back'),
        h('button', { onclick: async () => { const [f] = await filePicker({}); if (f) { const { full } = await processPhoto(f); it.photos.details = [...(it.photos.details || []), await DB.addPhoto(it.id, 'detail', full)]; draw(); } } }, `Detail photo${it.photos.details?.length ? ` (${it.photos.details.length})` : ''}`)),
      sec('Brand & product',
        h('label.field', 'Brand'), h('input', { value: it.brand || '', placeholder: 'e.g. Uniqlo', autocapitalize: 'words', list: 'brand-list', 'aria-label': 'Brand', oninput: (e) => (it.brand = e.target.value) }),
        h('datalist', { id: 'brand-list' }, [...new Set(S.items.map((x) => x.brand).filter(Boolean))].map((b) => h('option', { value: b }))),
        h('label.field', 'Product name'), h('input', { value: it.product || '', placeholder: 'e.g. Oxford slim-fit shirt', 'aria-label': 'Product name', oninput: (e) => (it.product = e.target.value), onchange: () => draw() }),
        guess && guess !== it.category ? h('div.notice', 'Looks like: ', h('b', R.categories[guess].label), ' ', h('button', { onclick: () => applyCategory(guess) }, 'Use this category')) : null,
        h('div.row', { style: { marginTop: '8px' } }, h('button', { onclick: findOnline }, '🔎 Find online'), h('button.primary', { onclick: useProduct }, '🛍️ Use product photo')),
        h('p.muted.small', 'Find online opens a Google image search in Safari (the app itself sends nothing). Copy or save the product photo, come back and tap Use product photo: it becomes the main photo and its colours replace the ones read from your photo. Your own photo is kept as a detail photo.')),
      sec('Category', ...Object.entries(groupCats()).map(([slot, cats]) => h('details', { open: slot === it.slot }, h('summary', R.slots.labels[slot] || label(slot)), chips(cats.map(([k, x]) => [k, x.label]), it.category, (v) => v && applyCategory(v), { big: true })))),
      sec('Name', h('input', { value: it.name, 'aria-label': 'Name', oninput: (e) => { it.name = e.target.value; it.nameEdited = true; } })),
      sec('Colours',
        ...['primary', 'secondary', 'accent'].map((k) => h('div.row.between', h('span', label(k) + ': ', it.colours[k] ? swatch(it.colours[k]) : h('span.muted', 'none')),
          h('div.row', h('button', { onclick: async () => { const n = await swatchPicker(); if (n) { it.colours[k] = describeColour(S.data.swatches.swatches[n], S.data.swatches.swatches, n); draw(); } } }, 'Choose'),
            h('button', { 'aria-label': 'Eyedropper ' + k, onclick: async () => { const c = await eyedropper(it); if (c) { it.colours[k] = c; draw(); } } }, '💧'),
            k !== 'primary' && it.colours[k] ? h('button', { 'aria-label': 'Remove ' + k, onclick: () => { delete it.colours[k]; draw(); } }, '✕') : null))),
        h('button', { onclick: async () => { calib = await calibrationSheet(await DB.photoBlob(it.photos.front), !!calib); const cols = extractColours(await pixelsOf(await DB.photoBlob(it.photos.front)), S.data.swatches.swatches, { calib }); if (cols) { it.colours = { primary: cols.primary, ...(cols.secondary ? { secondary: cols.secondary } : {}), ...(cols.accent ? { accent: cols.accent } : {}) }; draw(); } } }, 'Re-extract (with paper calibration)')),
      sec('Pattern', chips(R.patterns, it.pattern, (v) => (it.pattern = v || 'solid')), h('label.field', 'Scale'), chips(['small', 'medium', 'large'], it.patternScale, (v) => (it.patternScale = v || 'small')),
        h('label.field', 'Back detail'), chips([['none', 'None'], ['print', 'Print / graphic'], ['pleat', 'Pleat / yoke'], ['vent', 'Vent'], ['embroidery', 'Embroidery']], it.backDetail, (v) => (it.backDetail = v || 'none'))),
      sec('Material & warmth', chips(R.materials, it.material, (v) => { it.material = v || 'cotton'; if (v === 'suede') it.weather.avoidRain = true; if (v === 'linen') it.needsIroning = true; draw(); }),
        h('label.field', 'Weight'), chips(['light', 'mid', 'heavy'], it.weight, (v) => (it.weight = v || 'mid')),
        h('div.row.between', h('label.field', 'Warmth (0–5)'), stepper(it.warmth, 0, 5, (v) => (it.warmth = v))),
        h('div.row.between', h('label.field', 'Formality from'), stepper(it.formality[0], 1, 5, (v) => (it.formality[0] = Math.min(v, it.formality[1])))),
        h('div.row.between', h('label.field', 'Formality to'), stepper(it.formality[1], 1, 5, (v) => (it.formality[1] = Math.max(v, it.formality[0])))),
        h('p.muted.small', '1 gym/lounge · 2 casual · 3 smart casual · 4 business/suit · 5 black tie')),
      sec('Weather', toggle('Rain OK (water-resistant)', it.weather.rainOK, (v) => (it.weather.rainOK = v)), toggle('Wind-resistant', it.weather.windOK, (v) => (it.weather.windOK = v)),
        toggle('Avoid rain (e.g. suede)', it.weather.avoidRain, (v) => (it.weather.avoidRain = v)), toggle('Breathable', it.weather.breathable, (v) => (it.weather.breathable = v)),
        h('label.field', 'Seasons (none = any)'), chips(['summer', 'autumn', 'winter', 'spring'], it.seasons, (v) => (it.seasons = v), { multi: true })),
      sec('Fit & details', chips(['slim', 'regular', 'relaxed', 'oversized'], it.fit, (v) => (it.fit = v || 'regular')),
        c.slot === 'top' ? [h('label.field', 'Sleeves'), chips(['short', 'long', 'none'], it.sleeves, (v) => (it.sleeves = v)), toggle('Designed to be worn untucked', it.untuckedDesign, (v) => (it.untuckedDesign = v))] : null,
        c.slot === 'bottom' ? toggle('Tailored (OK for dress codes that need tailored trousers)', it.tailored, (v) => (it.tailored = v)) : null,
        c.slot === 'outer' ? toggle('Unstructured (sleeves can be pushed)', it.unstructured, (v) => (it.unstructured = v)) : null,
        ['shoes', 'belt', 'watch', 'bag'].includes(c.slot) || it.material === 'leather' ? [h('label.field', 'Leather colour'), chips(['black', 'dark-brown', 'mid-brown', 'tan', 'burgundy', 'none'], it.leather, (v) => (it.leather = v || 'none'))] : null,
        ['belt', 'watch', 'jewellery', 'earrings', 'necklace', 'bracelet', 'rings', 'glasses', 'sunglasses'].includes(c.slot) ? [h('label.field', c.slot.includes('glasses') ? 'Frame metal' : 'Metal'), chips(['silver', 'gold', 'gunmetal', 'none'], it.metal, (v) => (it.metal = v || 'none'))] : null,
        ['outer', 'bottom'].includes(c.slot) && linkables.length ? [h('label.field', 'Linked suit piece'), h('select', { onchange: (e) => (it.linkedId = e.target.value || null) }, h('option', { value: '' }, 'None'), linkables.map((x) => h('option', { value: x.id, selected: it.linkedId === x.id }, x.name)))] : null),
      sec('Care & comfort', toggle('Needs ironing', it.needsIroning, (v) => (it.needsIroning = v)),
        h('label.field', 'Comfort'), chips(['itchy', 'tight-collar', 'restrictive', 'sweaty', 'easy'], it.comfort.tags, (v) => (it.comfort.tags = v), { multi: true }),
        h('div.row.between', h('span', 'Comfort score (1–5)'), stepper(it.comfort.score, 1, 5, (v) => (it.comfort.score = v))),
        h('label.field', 'Status'), chips([['clean', 'Clean'], ['worn', 'Worn'], ['wash', 'In wash'], ['repair', 'Repair'], ['stored', 'Stored']], it.availability, (v) => (it.availability = v || 'clean'))),
      sec('Styling variants', variantsInfo(it, draw)),
      sec('You & this item', toggle('★ Favourite', it.favourite, (v) => (it.favourite = v)),
        h('div.row.between', h('span', 'Rating'), chips([1, 2, 3, 4, 5].map((n) => [n, '★'.repeat(n)]), it.rating, (v) => (it.rating = v || 0))),
        h('label.field', 'Price (AUD, optional)'), h('input', { type: 'number', inputmode: 'decimal', value: it.price ?? '', oninput: (e) => (it.price = e.target.value ? +e.target.value : null) }),
        h('label.field', 'Notes'), h('input', { value: it.notes, oninput: (e) => (it.notes = e.target.value) }),
        h('p.muted.small', `Worn ${it.timesWorn}× · last worn ${it.lastWorn ? new Date(it.lastWorn).toLocaleDateString('en-AU') : 'never'} · added ${new Date(it.createdAt).toLocaleDateString('en-AU')}${it.demo ? ' · demo item' : ''}`)),
      h('div.row', { style: { position: 'sticky', bottom: 'calc(var(--nav-h) + 8px + var(--safe-b))', background: 'var(--bg)', padding: '8px 0' } },
        h('button.primary.grow', { onclick: () => save(false) }, isNew ? 'Save' : 'Save changes'),
        isNew ? h('button', { onclick: () => save(true) }, 'Save & add another') : null,
        h('button.danger', { onclick: async () => { if (await confirmSheet('Delete item?', it.name + ' and its photos will be deleted.', 'Delete', true)) { await DB.deleteItem(it.id); invalidateCompat(it.id); await reloadState(); go('wardrobe'); } } }, 'Delete')));
    fv.addEventListener('click', () => fv.flip());
  }
  draw();
}

const VARIANT_INFO = {
  shirt: [['Sleeves', 'down · forearm roll · master roll · above-elbow roll', ['master-roll', 'forearm-roll']], ['Tuck', 'tucked · French tuck · untucked', ['french']], ['Buttons', 'all (with tie) · top undone · two undone', []]],
  polo: [['Tuck', 'tucked (tailored trousers) · untucked (shorts)', []]],
  knit: [['Layer', 'over a collared shirt (collar out) · alone', ['collar-out']]],
  trousers: [['Hem', 'full · cuffed once · pinrolled', ['cuffed']]],
  'tailored-jacket': [['Wear', 'buttoned (top of 2, middle of 3, never bottom) · open · sleeves pushed (unstructured)', []]],
  coat: [['Wear', 'worn · carry for later', []]], tie: [['Knot', 'four-in-hand · half-Windsor · bow', []]],
};
function variantsInfo(it, redraw) {
  const tags = S.data.rules.categories[it.category].tags;
  const rows = Object.entries(VARIANT_INFO).filter(([t]) => tags.includes(t) || it.slot === t).flatMap(([, r]) => r);
  return h('div',
    rows.length ? rows.map(([t, opts, how]) => h('p', h('b', t + ': '), opts, ...how.map((k) => [' · ', h('a', { href: `#howto/${k}/${it.id}` }, 'how-to: ' + HOWTO[k]),
      ' ', h('button.icon', { 'aria-label': 'Add your own photo for ' + HOWTO[k], onclick: async () => { const [f] = await filePicker({}); if (f) { const { full } = await processPhoto(f); it.variantPhotos[k] = await DB.addPhoto(it.id, 'variant', full); toast('Photo added — save to keep'); } } }, it.variantPhotos?.[k] ? '🖼️✓' : '📷')]))) : h('p.muted', 'No built-in variants for this item.'),
    h('h3', 'Custom variants'),
    (it.customVariants || []).map((v, i) => h('div.row.between', h('span', `${v.name} (formality ${v.formalityDelta >= 0 ? '+' : ''}${v.formalityDelta}, warmth ${v.warmthDelta >= 0 ? '+' : ''}${v.warmthDelta})`),
      h('button.icon', { 'aria-label': 'Remove ' + v.name, onclick: () => { it.customVariants.splice(i, 1); redraw(); } }, '✕'))),
    h('button', { onclick: async () => {
      const v = await sheet('Custom variant', (close) => {
        const n = h('input', { placeholder: 'e.g. collar popped', 'aria-label': 'Variant name' });
        const fd = h('input', { type: 'number', value: 0, min: -2, max: 2, 'aria-label': 'Formality change' });
        const wd = h('input', { type: 'number', value: 0, min: -2, max: 2, 'aria-label': 'Warmth change' });
        return h('div', h('label.field', 'Name'), n, h('label.field', 'Formality change (−2…+2)'), fd, h('label.field', 'Warmth change (−2…+2)'), wd,
          h('div.row.end', { style: { marginTop: '8px' } }, h('button.primary', { onclick: () => n.value && close({ id: uid(), name: n.value, formalityDelta: +fd.value, warmthDelta: +wd.value }) }, 'Add')));
      });
      if (v) { it.customVariants = [...(it.customVariants || []), v]; redraw(); }
    } }, '＋ Add custom variant'));
}

export async function swatchPicker(title = 'Choose a colour') {
  const sw = S.data.swatches.swatches;
  return sheet(title, (close) => h('div.swatchgrid', Object.entries(sw).map(([n, hex]) => h('button', { onclick: () => close(n) }, h('span.dot', { style: { background: hex } }), label(n)))));
}

async function eyedropper(it) {
  const blob = await DB.photoBlob(it.photos.front);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  const r = await sheet('Tap the colour', (close) => {
    const img = h('img', { src: url, alt: 'Tap to pick a colour' });
    img.addEventListener('click', async (e) => {
      const b = img.getBoundingClientRect();
      const rgb = await sampleAt(blob, (e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
      const scaled = calib ? rgb.map((v, i) => Math.min(255, v * calib[i])) : rgb;
      close(describeColour(rgbToLab(scaled), S.data.swatches.swatches));
    });
    return h('div.tapimg', img);
  });
  URL.revokeObjectURL(url);
  return r;
}
