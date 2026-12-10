// Shared UI helpers: tiny DOM builder, app state, sheets, chips, lazy photos, gestures.
import * as DB from './db.js';

export const S = { data: null, settings: null, profile: null, items: [], signals: [] };
export async function reloadState() {
  S.data = await DB.loadAllData();
  S.settings = await DB.getSettings();
  S.profile = await DB.getProfile();
  S.items = await DB.getItems();
  S.signals = await DB.getSignals();
}
export const ready = () => S.items.filter((i) => i.status === 'ready');
export const drafts = () => S.items.filter((i) => i.status === 'draft');

// h('div.card', {onclick, attrs...}, ...children)
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list' && k !== 'type') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
// append that skips null/false (native append would print "null")
export const put = (el, ...kids) => { el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)); return el; };
export const swap = (el, ...kids) => { el.replaceChildren(); return put(el, ...kids); };
export const $ = (s, r = document) => r.querySelector(s);
export const label = (s) => String(s ?? '').replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.tm);
  toast.tm = setTimeout(() => t.classList.remove('show'), ms);
}

// Bottom sheet on <dialog>. content: Node or (close) => Node. Resolves with the close value.
export function sheet(title, content) {
  return new Promise((resolve) => {
    const d = h('dialog.sheet', { 'aria-label': title });
    const close = (v) => { d.close(); d.remove(); resolve(v); };
    d.append(h('div.sheet-head', h('h2', title), h('button.icon', { 'aria-label': 'Close', onclick: () => close(null) }, '✕')),
      h('div.sheet-body', typeof content === 'function' ? content(close) : content));
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    d.addEventListener('click', (e) => { if (e.target === d) close(null); });
    document.body.append(d);
    d.showModal();
  });
}
export const confirmSheet = (title, msg, yes = 'OK', danger = false) => sheet(title, (close) => h('div',
  h('p', msg), h('div.row', h('button', { onclick: () => close(false) }, 'Cancel'), h('button' + (danger ? '.danger' : '.primary'), { onclick: () => close(true) }, yes))));

// Chip group. options: [value] or [[value, label]]. multi → value is an array.
export function chips(options, value, onChange, { multi = false, name = '', big = false } = {}) {
  const wrap = h('div.chips' + (big ? '.big' : ''), { role: multi ? 'group' : 'radiogroup', 'aria-label': name });
  let cur = multi ? new Set(value || []) : value;
  const render = () => {
    wrap.replaceChildren(...options.map((o) => {
      const [v, l] = Array.isArray(o) ? o : [o, label(o)];
      const on = multi ? cur.has(v) : cur === v;
      return h('button.chip', { type: 'button', 'aria-pressed': String(on), onclick: () => {
        if (multi) { cur.has(v) ? cur.delete(v) : cur.add(v); onChange([...cur]); }
        else { cur = on ? null : v; onChange(cur); }
        render();
      } }, l);
    }));
  };
  render();
  return wrap;
}
export const toggle = (text, checked, onChange) => h('label.toggle', h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }), h('span', text));

// Lazy photo: thumbnails load when scrolled into view (§3.8).
const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach(async (e) => {
  if (!e.isIntersecting) return;
  io.unobserve(e.target);
  e.target.src = (await DB.photoURL(e.target.dataset.pid)) || '';
}), { rootMargin: '200px' }) : null;
export function photo(pid, alt = '', cls = '') {
  if (!pid) return h('div.nophoto' + (cls ? '.' + cls : ''), { role: 'img', 'aria-label': alt || 'No photo' }, '—');
  const img = h('img' + (cls ? '.' + cls : ''), { alt, 'data-pid': pid, decoding: 'async' });
  if (io) io.observe(img); else DB.photoURL(pid).then((u) => (img.src = u));
  return img;
}

// Front/back flip card (§5.4)
export function flipPhoto(item, { thumb = true, showBack = false } = {}) {
  const f = item.photos[thumb ? 'frontThumb' : 'front'] || item.photos.front;
  const b = item.photos[thumb ? 'backThumb' : 'back'] || item.photos.back;
  const el = h('div.flip' + (showBack && b ? '.flipped' : ''),
    h('div.face.front', photo(f, item.name + ' front')),
    h('div.face.back', b ? photo(b, item.name + ' back') : h('div.nophoto', 'No back photo')));
  el.flip = () => el.classList.toggle('flipped');
  return el;
}

export function swatch(c) {
  if (!c) return null;
  return h('span.swatch', h('span.dot', { style: { background: c.hex } }), h('span', label(c.name)));
}

// Gestures: long-press and horizontal swipe (§8.1).
export function longPress(el, fn, ms = 500) {
  let t, moved = false;
  el.addEventListener('pointerdown', () => { moved = false; t = setTimeout(() => { if (!moved) { el.dataset.longpressed = '1'; fn(); } }, ms); });
  el.addEventListener('pointermove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) moved = true; });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => clearTimeout(t));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
export function swipe(el, { left, right }) {
  let x0 = null, y0 = 0;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { el.dataset.swiped = '1'; (dx < 0 ? left : right)?.(); setTimeout(() => delete el.dataset.swiped, 50); }
  });
}

export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function filePicker({ multiple = false, capture } = {}) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept: 'image/*', multiple, style: { display: 'none' } });
    if (capture) inp.setAttribute('capture', capture);
    inp.addEventListener('change', () => { resolve([...inp.files]); inp.remove(); });
    inp.addEventListener('cancel', () => { resolve([]); inp.remove(); });
    document.body.append(inp);
    inp.click();
  });
}

// Save wrapper: catches a full disk and offers the "Free up space" flow (§3.7).
export async function safeSave(fn) {
  try { return await fn(); } catch (e) {
    if (!DB.isQuotaError(e)) throw e;
    const ok = await confirmSheet('Storage is full', 'Your phone refused to save. Free up space by removing detail photos (and back photos of stored items)? Front photos are never touched.', 'Free up space');
    if (ok) { const n = await DB.freeUpSpace(); toast(`Removed ${n} photo${n === 1 ? '' : 's'}. Try again.`); }
    return null;
  }
}

export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

export function riskPill(onClick) {
  const r = DB.backupRisk(S.settings, ready().length + drafts().length);
  return h('button.risk.' + r.level, { onclick: onClick, 'aria-label': 'Backup status: ' + r.text + '. Tap to back up.' }, r.level === 'ok' ? '✓ ' : '⚠︎ ', r.text);
}
