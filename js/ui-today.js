// Today (§8.1, §6.1, §6.3): weather header, smart-default occasion, mood/rush/dial, outfit stack with
// reroll/lock/flip/undo gestures, Why this?, Bring tray, alternates, 👍/👎, Wear this, night-before mode,
// event hints, onboarding duels (§7.13) and how-to cards (§5.5).
import * as DB from './db.js';
import { upcomingEvents } from './rules.js';
import { getWeather, summarise, manualSummary, climateSummary, windowHours, localDate, weatherIcon, fmtHour, uvBand } from './weather.js';
import { buildContext, generate, rerollSlot, rerollAll, refresh, makeDuel, duelKeys, outfitKeys, toRecord, HOWTO, HARMONY_LABEL, MAIN } from './generator.js';
import { S, h, $, chips, toggle, toast, sheet, label, photo, flipPhoto, longPress, swipe, ready, reloadState, riskPill, reducedMotion , put, swap } from './ui-common.js';
import { go } from './app.js';
import { exportBackup, firstTenChecklist } from './ui-settings.js';

const T = { occasionId: null, code: null, role: 'guest', window: null, lateHome: false, mods: new Set(), mood: null, rush: false,
  outfit: null, key: '', undo: [], slotHist: {}, seen: {}, showBacks: false, notToday: new Set(), plan: false, override: null,
  wx: null, wxTried: 0, suggested: false, event: null, planChecked: false, planBanner: null, lastSlot: 'top', entering: null };

const byId = (id) => S.items.find((i) => i.id === id);
const now = () => new Date();
const part = (d = now()) => (d.getHours() < 12 ? 'morning' : d.getHours() < 17 ? 'afternoon' : 'evening');
const tomorrowDate = () => { const d = now(); d.setDate(d.getDate() + 1); return d; };

// ---- smart default occasion (§6.3) ----
async function smartDefault() {
  const stats = await DB.getKV('occasionStats', {});
  const counts = stats[`${now().getDay()}-${part()}`] || {};
  const enabled = S.data.occasions.occasions.filter((o) => o.enabled).map((o) => o.id);
  const best = Object.entries(counts).filter(([id]) => enabled.includes(id)).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : enabled.includes(S.settings.lastOccasion) ? S.settings.lastOccasion : 'casual';
}
async function countOccasion(id) {
  const stats = await DB.getKV('occasionStats', {});
  const k = `${now().getDay()}-${part()}`;
  stats[k] = { ...(stats[k] || {}), [id]: ((stats[k] || {})[id] || 0) + 1 };
  await DB.setKV('occasionStats', stats);
  S.settings = await DB.saveSettings({ lastOccasion: id });
}

// ---- weather ----
async function loadWeather(force = false) {
  const loc = S.settings.location;
  if (!force && T.wx && Date.now() - T.wxTried < 60 * 60e3) return;
  T.wxTried = Date.now();
  T.wx = await getWeather({ lat: loc.lat, lon: loc.lon, force });
}
function summary() {
  const date = T.plan ? tomorrowDate() : now();
  const win = windowHours(T.window, { lateHome: T.lateHome });
  if (T.override) return { ...manualSummary(T.override, win), source: 'manual' };
  if (T.wx?.payload) {
    const ds = localDate(date);
    const s = summarise(T.wx.payload, { date: ds, window: win, nowHour: T.plan ? null : date.getHours() }) || summarise(T.wx.payload, { date: ds, window: win });
    if (s) return { ...s, source: T.wx.source, stale: T.wx.stale, fetchedAt: T.wx.fetchedAt };
  }
  return { ...climateSummary(localDate(date), S.data.rules, win), source: 'climate' };
}

function context(wx, extra = {}) {
  const mods = [...T.mods];
  if (T.mood) mods.push(T.mood);
  if (T.rush) mods.push('rush');
  return buildContext({ data: S.data, items: S.items, profile: S.profile, settings: S.settings, weather: wx, occasionId: T.occasionId, code: T.code,
    modifiers: mods, dial: S.settings.dial || 0, signals: S.signals, wearLog: T.wearLog || [], outfits: T.outfits || [], date: T.plan ? tomorrowDate() : now(), notToday: T.notToday, event: T.event, ...extra });
}

// ---------------- Today ----------------
export async function render(view) {
  if (!ready().length) {
    put(view, h('h1', 'Today'), h('div.card', h('h2', 'Add your clothes to get outfits'), firstTenChecklist(),
      h('div.row', h('a.btn.primary', { href: '#add' }, 'Add an item'), h('a.btn', { href: '#sprint' }, 'Wardrobe sprint'),
        h('button', { onclick: async () => { await DB.loadDemo(S.data, S.profile.wardrobe); await reloadState(); go('today'); } }, 'Try the demo wardrobe'))),
      S.items.some((i) => i.status === 'draft') ? h('p', h('a', { href: '#inbox' }, 'Confirm the drafts in your Inbox')) : null);
    return;
  }
  if (!T.occasionId) { T.occasionId = await smartDefault(); T.suggested = true; }
  if (!T.window) T.window = S.data.occasions.occasions.find((o) => o.id === T.occasionId)?.window || 'day';
  await loadWeather();
  T.wearLog = await DB.getWearLog();
  T.outfits = await DB.db.outfits.toArray();
  const wx = summary();
  const planLoaded = await checkPlanned(wx);
  const ctx = context(wx);
  T.ctx = ctx;
  // Regenerate only when the context changes; rerolls, locks and feedback keep the current outfit.
  const key = JSON.stringify([T.occasionId, T.code, T.window, T.lateHome, [...T.mods], T.mood, T.rush, S.settings.dial, T.plan, T.override, T.wx?.fetchedAt, S.items.length, Math.max(...S.items.map((i) => i.updatedAt)), T.event?.id]);
  if (planLoaded) T.key = key;
  if (key !== T.key || !T.outfit) {
    T.key = key;
    const t0 = performance.now();
    T.outfit = generate(ctx);
    T.genMs = performance.now() - t0;
    T.undo = []; T.slotHist = {}; T.seen = {};
  }
  const occ = S.data.occasions.occasions.find((o) => o.id === T.occasionId);
  const risk = DB.backupRisk(S.settings, ready().length);
  put(view, 
    h('div.row.between', h('h1', T.plan ? 'Tomorrow' : 'Today'), risk.level === 'amber' || risk.level === 'red' ? riskPill(async () => { await exportBackup(); go('today'); }) : null),
    h('div', planBanners(ctx, wx)),
    occasionPicker(occ),
    T.role === 'party' && T.occasionId === 'wedding' ? partyLog() : outfitView(ctx),
    contextControls(ctx),
    eventHints(),
    weatherStrip(wx),
    duelPrompt());
}

// Weather is used for the outfit but kept out of the way: one line, tap for the full forecast.
function weatherStrip(wx) {
  const ic = weatherIcon(wx.current?.code ?? wx.hours[0]?.code, wx.current?.isDay ?? 1);
  return h('details.card.wx-strip',
    h('summary', h('span', { 'aria-hidden': 'true' }, ic.icon + ' '), `${Math.round(wx.minFeels)}–${Math.round(wx.maxFeels)}° · rain ${Math.round(wx.maxRain)}%`,
      wx.source === 'climate' ? ' · no forecast' : wx.source === 'manual' ? ' · set by you' : '', h('span.attrib', ' · Weather data by Open-Meteo.com')),
    weatherCard(wx));
}

function weatherCard(wx) {
  const loc = S.settings.location;
  const cur = wx.current;
  const ic = weatherIcon(cur?.code ?? wx.hours[0]?.code, cur?.isDay ?? 1);
  const src = wx.source === 'manual' ? 'Manual weather' : wx.source === 'climate' ? `No forecast — using the Melbourne average for ${now().toLocaleString('en-AU', { month: 'long' })}` :
    `${wx.source === 'cache' ? 'Cached · ' : ''}updated ${new Date(wx.fetchedAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}${wx.stale ? ' (offline)' : ''}`;
  const sun = wx.sunTimes.length ? `Sun protection ${wx.sunTimes.map(([a, b]) => `${fmtHour(a)}–${fmtHour(b)}`).join(', ')} · UV ${Math.round(wx.peakUV)} ${uvBand(wx.peakUV)}` : `UV ${Math.round(wx.peakUV)} ${uvBand(wx.peakUV)} — no sun protection needed`;
  return h('section.card.wx', { 'aria-label': 'Weather' },
    h('div.wx-main', h('span.big', { 'aria-hidden': 'true' }, ic.icon),
      h('div.grow', h('div', h('b', loc.name), ' · ', ic.label), cur && !T.plan ? h('div', h('span.big', `${Math.round(cur.temp)}°`), ` feels ${Math.round(cur.feels)}°`) : null,
        h('div.small', `Outfit window feels-like ${Math.round(wx.minFeels)}–${Math.round(wx.maxFeels)}° · rain ${Math.round(wx.maxRain)}% · gusts ${Math.round(wx.maxGust)} km/h${wx.pastSunset ? ' · past sunset' : ''}`)),
      h('div', h('button', { onclick: overrideSheet, 'aria-label': 'Adjust weather manually' }, '✎'), h('button', { 'aria-label': 'Refresh weather', onclick: async () => { T.override = null; await loadWeather(true); go('today'); } }, '↻'))),
    h('div.hours', wx.hours.map((x) => h('div.hour', { 'aria-label': `${fmtHour(x.h)}: ${Math.round(x.temp)} degrees, rain ${x.rain}%, UV ${Math.round(x.uv)}` }, fmtHour(x.h), h('b', `${Math.round(x.temp)}°`), `${x.rain}%`, h('br'), `UV ${Math.round(x.uv)}`))),
    h('div.small', '☀︎ ' + sun),
    h('div.row.between', h('span.attrib', src), h('a.attrib', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Weather data by Open-Meteo.com')),
    wx.source === 'climate' ? h('div.notice.warn', 'Set today’s temperature for a better outfit: ', h('button', { onclick: overrideSheet }, 'Set temperature')) : null);
}

async function overrideSheet() {
  const o = { tempC: 15, rain: false, wind: false, uv: false, ...(T.override || {}) };
  const out = h('output', o.tempC + '°C');
  const r = await sheet('Adjust weather', (close) => h('div',
    h('label.field', 'Feels-like temperature'), h('div.row', h('input.grow', { type: 'range', min: -2, max: 42, value: o.tempC, oninput: (e) => { o.tempC = +e.target.value; out.textContent = o.tempC + '°C'; } }), out),
    toggle('Rain', o.rain, (v) => (o.rain = v)), toggle('Windy', o.wind, (v) => (o.wind = v)), toggle('High UV', o.uv, (v) => (o.uv = v)),
    toggle('Mostly indoors', T.mods.has('indoors'), (v) => (v ? T.mods.add('indoors') : T.mods.delete('indoors'))),
    h('div.row.end', { style: { marginTop: '10px' } }, h('button', { onclick: () => close('clear') }, 'Use forecast'), h('button.primary', { onclick: () => close('set') }, 'Apply'))));
  if (r === 'set') T.override = o; else if (r === 'clear') T.override = null; else return;
  go('today');
}

// ---- night-before mode (§6.3) ----
async function checkPlanned(wx) {
  if (T.planChecked || T.plan) return false;
  T.planChecked = true;
  const p = await DB.getKV('plannedOutfit');
  if (!p || p.date !== localDate(now())) return false;
  const slots = Object.fromEntries(Object.entries(p.slots).filter(([, e]) => byId(e.itemId)));
  if (!slots.top || !slots.bottom || !slots.shoes) return false;
  const was = p.snapshot, crossed = (t) => (was.maxRain >= t) !== (wx.maxRain >= t);
  const changes = [];
  if (Math.abs(wx.minFeels - was.minFeels) >= 3) changes.push(`feels-like now ${Math.round(wx.minFeels)}° (was ${Math.round(was.minFeels)}°)`);
  if (crossed(40) || crossed(60)) changes.push(`rain now ${Math.round(wx.maxRain)}% (was ${Math.round(was.maxRain)}%)`);
  T.occasionId = p.occasionId; T.code = p.code; T.suggested = false;
  T.outfit = refresh(context(wx), { id: p.id, slots: structuredClone(slots) });
  T.planBanner = { changes, plan: p };
  return true;
}
function planBanners(ctx, wx) {
  const out = [];
  const b = T.planBanner;
  if (b && !T.plan && T.outfit?.id === b.plan.id) {
    if (b.changes.length) out.push(h('div.notice.warn', h('p', h('b', 'Forecast changed: '), b.changes.join(' · ')),
      h('div.row', h('button.primary', { onclick: () => {
        // One-tap fix: keep top & bottoms, re-pick weather-sensitive pieces (layers, shoes, accessories).
        const locked = Object.fromEntries(['top', 'bottom'].filter((s) => T.outfit.slots[s]).map((s) => [s, { itemId: T.outfit.slots[s].itemId }]));
        pushUndo(); T.outfit = generate(T.ctx, { locked }); T.planBanner = null; go('today');
      } }, 'Fix it for the new forecast'), h('button', { onclick: () => { T.planBanner = { ...b, changes: [] }; go('today'); } }, 'Keep my plan'))));
    else out.push(h('div.notice.good', 'Your planned outfit ✓'));
  }
  const [hh, mm] = (S.settings.nightStart || '19:00').split(':').map(Number);
  const late = now().getHours() * 60 + now().getMinutes() >= hh * 60 + mm;
  if (T.plan) out.push(h('div.notice', h('p', h('b', 'Planning tomorrow'), ` (${tomorrowDate().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short' })}) from tomorrow’s forecast.`),
    h('div.row', h('button.primary', { onclick: async () => {
      await DB.setKV('plannedOutfit', { id: T.outfit.id, date: localDate(tomorrowDate()), occasionId: T.occasionId, code: T.code, slots: T.outfit.slots, snapshot: { minFeels: wx.minFeels, maxRain: wx.maxRain } });
      toast('Planned ✓ — I’ll check the forecast in the morning');
    } }, 'Save plan'), h('button', { onclick: () => { T.plan = false; T.outfit = null; go('today'); } }, 'Back to today'))));
  else if (late) out.push(h('div.notice', 'It’s evening — ', h('button', { onclick: () => { T.plan = true; T.outfit = null; T.planBanner = null; go('today'); } }, '🌙 Plan tomorrow')));
  return out;
}

function eventHints() {
  const evs = upcomingEvents(S.data.events.events, now(), 7);
  return evs.map((e) => h('div.notice', h('b', e.name), e.inDays === 0 ? ' — today' : ` ${new Date(e.date).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short' })}`, e.hint ? ` · ${e.hint}` : '', ': plan an outfit? ',
    h('button', { onclick: async () => { T.occasionId = e.occasion; T.code = e.code || null; T.event = e; T.suggested = false; await countOccasion(e.occasion); go('today'); } }, 'Use ' + (S.data.occasions.occasions.find((o) => o.id === e.occasion)?.name || e.occasion))));
}

function occasionPicker(occ) {
  const list = S.data.occasions.occasions.filter((o) => o.enabled || o.id === T.occasionId);
  const set = async (id) => { if (!id) return; T.occasionId = id; T.code = null; T.event = null; T.suggested = false; T.window = list.find((o) => o.id === id)?.window || T.window; T.role = 'guest'; await countOccasion(id); go('today'); };
  return h('section', { 'aria-label': 'Occasion' },
    h('div.chips.scroll', list.map((o) => h('button.chip', { 'aria-pressed': String(o.id === T.occasionId), onclick: () => set(o.id) }, o.name))),
    occ?.codes ? h('div', h('p.small', occ.codePrompt), chips(Object.entries(occ.codes).map(([k, c]) => [k, c.label]), T.code || occ.defaultCode, (v) => { T.code = v; go('today'); })) : null,
    occ?.roles ? chips([['guest', 'Guest'], ['party', 'Wedding party (groomsman / best man)']], T.role, (v) => { T.role = v || 'guest'; go('today'); }) : null);
}

function contextControls(ctx) {
  const ctxMods = [['indoors', 'Mostly indoors'], ['active', 'Walking / PT'], ['driving', 'Driving'], ['outdoors', 'Outdoors all day'], ['comfort-day', 'Comfort day']];
  const dialLocked = ctx.occ.formality[0] >= 4 || ctx.model.count < 10;
  const dial = h('input', { type: 'range', min: 0, max: 100, value: Math.round((S.settings.dial || 0) * 100), disabled: dialLocked, 'aria-label': 'Safe to Surprise',
    onchange: async (e) => { S.settings = await DB.saveSettings({ dial: +e.target.value / 100 }); go('today'); } });
  return h('details.card', { open: T.mods.size || T.mood || T.rush },
    h('summary', 'Time of day, mood & more', T.mods.size || T.mood || T.rush || T.window !== 'day' || T.lateHome ? ' •' : ''),
    h('label.field', 'When'),
    h('div.chips.scroll', [['day', 'All day'], ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening']].map(([v, l]) => h('button.chip', { 'aria-pressed': String(T.window === v), onclick: () => { T.window = v; go('today'); } }, l)),
      h('button.chip', { 'aria-pressed': String(T.lateHome), onclick: () => { T.lateHome = !T.lateHome; go('today'); } }, 'Coming home late?')),
    h('label.field', 'Where'),
    chips(ctxMods, [...T.mods], (v) => { T.mods = new Set(v); go('today'); }, { multi: true, name: 'Context' }),
    h('label.field', 'Mood (optional)'),
    chips([['mood-sharp', 'Sharp'], ['mood-relaxed', 'Relaxed'], ['mood-lowkey', 'Low-key'], ['mood-confident', 'Confident'], ['mood-cosy', 'Cosy']], T.mood, (v) => { T.mood = v; go('today'); }),
    toggle('🏃 Running late', T.rush, (v) => { T.rush = v; go('today'); }),
    h('div.row.between.small', h('span', 'Safe'), h('span', dialLocked ? (ctx.occ.formality[0] >= 4 ? 'Formal occasion: Safe' : 'Safe until ~10 ratings') : ''), h('span', 'Surprise')), dial);
}

function partyLog() {
  const notes = h('input', { placeholder: 'e.g. charcoal hired suit, burgundy tie', 'aria-label': 'What you wore' });
  let hired = true;
  return h('section.card', h('h2', 'Wedding party'), h('p', 'The couple decides the outfit, so there’s nothing to generate. Record what you wore:'), notes,
    toggle('Hired suit (not added to the wardrobe)', hired, (v) => (hired = v)),
    h('button.primary', { onclick: async () => { await DB.db.wearLog.add({ date: Date.now(), outfitId: null, occasion: 'wedding-party', notes: notes.value, hired, rating: null }); toast('Recorded ✓'); } }, 'Save'));
}

// ---- outfit display ----
function pushUndo() { T.undo.push(structuredClone(T.outfit)); if (T.undo.length > 30) T.undo.shift(); }

function doReroll(slot) {
  const o = T.outfit;
  if (o.slots[slot]?.locked) { toast('Locked — unlock to reroll'); return; }
  const prev = o.slots[slot] ? structuredClone(o.slots[slot]) : null;
  const t0 = performance.now();
  const n = rerollSlot(T.ctx, o, slot, (T.seen[slot] ||= new Set()));
  T.rerollMs = performance.now() - t0;
  if (n === o) { toast('No other option for this slot'); return; }
  pushUndo();
  if (prev) (T.slotHist[slot] ||= []).push(prev);
  T.outfit = n; T.entering = slot; T.lastSlot = slot;
  go('today');
}
function slotBack(slot) {
  const hst = T.slotHist[slot];
  if (!hst?.length) { toast('Nothing to go back to'); return; }
  pushUndo();
  T.outfit.slots[slot] = hst.pop();
  T.outfit = refresh(T.ctx, T.outfit);
  T.entering = slot;
  go('today');
}
function toggleLock(slot) {
  const e = T.outfit.slots[slot];
  if (!e) return;
  e.locked = !e.locked;
  if (e.locked) e.keep = true;
  T.lastSlot = slot;
  go('today');
}

function outfitView(ctx) {
  const o = T.outfit;
  if (!o) return null;
  const order = S.data.rules.slots.order;
  const main = MAIN.filter((s) => o.slots[s]).map((s) => slotCard(s, o.slots[s], 'big'));
  const extras = order.filter((s) => o.slots[s] && !MAIN.includes(s)).map((s) => slotCard(s, o.slots[s], 'mini'));
  const scoreTitle = `${Math.round(o.score)}/100 · ${HARMONY_LABEL[o.harmonyType] || ''}`;
  return h('section', { 'aria-label': 'Outfit' },
    o.partial ? h('div.notice.bad', h('b', 'Missing: '), h('ul', (o.missing || []).map((m) => h('li', m)))) : null,
    h('div.outfit-main', main),
    extras.length ? h('div.outfit-acc', extras) : null,
    h('div.row.between', h('p.small', h('span.score', scoreTitle)), toggle('Show backs', T.showBacks, (v) => { T.showBacks = v; go('today'); })),
    o.prepTime && !T.rush ? h('p.small', '⏱ ' + o.prepTime) : null,
    o.tip ? h('p.small.muted', '🧦 ' + o.tip) : null,
    o.bring.length ? h('div', h('h3', 'Bring'), h('div.bring', o.bring.map((b) => h('span', b.icon + ' ' + b.label)))) : null,
    o.warnings.length ? h('div.notice.warn', o.warnings.map((w) => h('p.small', '⚠︎ ' + w))) : null,
    h('div.actions',
      h('button.primary', { onclick: () => { pushUndo(); T.outfit = rerollAll(T.ctx, T.outfit); T.entering = 'all'; go('today'); } }, '↻ Reroll all'),
      h('button', { disabled: !T.undo.length, onclick: () => { T.outfit = T.undo.pop(); go('today'); } }, '↶ Undo'),
      h('button', { onclick: () => whySheet() }, '💡 Why this?'),
      h('button', { onclick: () => feedback(1) }, '👍'),
      h('button', { onclick: () => feedback(-1) }, '👎'),
      h('button', { onclick: async () => { await DB.saveOutfit({ ...toRecord(o, T.occasionId), saved: true }); toast('Saved'); } }, '☆ Save'),
      h('button.primary', { style: { gridColumn: 'span 3' }, onclick: wearThis }, '✓ Wear this')),
    o.alternates?.length ? h('div', h('h3', 'Alternates'), h('div.alts', o.alternates.map((a) => h('button.alt', { 'aria-label': 'Use alternate: ' + MAIN.filter((s) => a.slots[s]).map((s) => byId(a.slots[s].itemId).name).join(', '), onclick: () => {
      pushUndo();
      const keepLocks = Object.fromEntries(Object.entries(T.outfit.slots).filter(([, e]) => e.locked));
      const rest = T.outfit.alternates.filter((x) => x !== a);
      T.outfit = refresh(T.ctx, { id: a.id, slots: { ...structuredClone(a.slots), ...keepLocks } });
      T.outfit.alternates = [...rest, T.undo[T.undo.length - 1]];
      go('today');
    } }, ['top', 'bottom', 'shoes'].map((s) => a.slots[s] ? photo(byId(a.slots[s].itemId).photos.frontThumb || byId(a.slots[s].itemId).photos.front, '') : h('span.nophoto')))))) : null,
    h('p.small.muted', 'Swipe a piece left to reroll, right to go back · tap a photo to flip · long-press for more.' + (T.genMs ? ` Generated in ${Math.round(T.genMs)} ms.` : '')));
}

function slotCard(slot, e, size = 'big') {
  const it = byId(e.itemId);
  const fv = flipPhoto(it, { showBack: T.showBacks });
  if (size !== 'big' && size !== 'mini' && matchMedia('(min-width: 900px)').matches && it.photos.back) fv.classList.add('both');
  const how = e.howto?.length ? e.howto.map((k) => h('a', { href: `#howto/${k}/${it.id}` }, '?')) : [];
  const card = h('article.ocard.' + size + (e.locked ? '.locked' : '') + (T.entering === slot || T.entering === 'all' ? '.entering' : ''), { tabindex: 0, 'aria-label': `${S.data.rules.slots.labels[slot]}: ${it.name}${e.locked ? ', locked' : ''}`, onfocus: () => (T.lastSlot = slot) },
    fv,
    h('div.meta', h('div.slot', slot === 'top' && S.data.rules.categories[it.category]?.tags.includes('dress') ? 'Dress' : S.data.rules.slots.labels[slot], e.role && e.role !== 'worn' && e.role !== 'wear' ? h('span.badge', e.role === 'carry' ? 'carry' : 'bring') : null),
      h('div.name', it.name), e.text ? h('div.how', e.text, ' ', ...how.map((a) => [a, ' '])) : null),
    h('div.acts',
      size === 'mini' && !e.locked ? null : h('button', { 'aria-label': (e.locked ? 'Unlock ' : 'Lock ') + it.name, 'aria-pressed': String(!!e.locked), onclick: () => toggleLock(slot) }, e.locked ? '🔒' : '🔓'),
      h('button', { 'aria-label': 'Reroll ' + S.data.rules.slots.labels[slot], disabled: !!e.locked, onclick: () => doReroll(slot) }, '↻'),
      T.slotHist[slot]?.length ? h('button', { 'aria-label': 'Previous ' + S.data.rules.slots.labels[slot], onclick: () => slotBack(slot) }, '↶') : null));
  fv.addEventListener('click', () => { if (card.dataset.longpressed) { delete card.dataset.longpressed; return; } if (!card.dataset.swiped) fv.flip(); });
  swipe(card, { left: () => doReroll(slot), right: () => slotBack(slot) });
  longPress(card, () => detailSheet(slot));
  return card;
}

async function detailSheet(slot) {
  const e = T.outfit.slots[slot], it = byId(e.itemId);
  const pool = (T.ctx.pools[slot] || []).filter((x) => x.id !== it.id);
  const variantOpts = [];
  if (slot === 'top' && it.sleeves === 'long' && T.ctx.tags.get(it.id).has('shirt')) variantOpts.push(['sleeves', ['down', 'master-roll', 'forearm-roll', 'above-elbow']]);
  if (slot === 'top' && !it.untuckedDesign) variantOpts.push(['tuck', ['tucked', 'french', 'untucked']]);
  if (slot === 'bottom' && ['jeans', 'chinos'].includes(it.category)) variantOpts.push(['cuff', ['full', 'cuffed']]);
  const r = await sheet(it.name, (close) => h('div',
    h('div.row', h('button', { onclick: () => close({ act: 'lock' }) }, e.locked ? '🔓 Unlock' : '🔒 Lock'), h('a.btn', { href: '#item/' + it.id, onclick: () => close(null) }, 'View item')),
    variantOpts.map(([k, opts]) => h('div', h('label.field', 'Change ' + k), chips(opts, e.variant?.[k], (v) => v && close({ act: 'variant', k, v })))),
    it.customVariants?.length ? h('div', h('label.field', 'Your variants'), chips(it.customVariants.map((c) => [c.id, c.name]), e.custom, (v) => close({ act: 'custom', v }))) : null,
    pool.length ? h('div', h('label.field', 'Pick a specific replacement'), h('div.grid', pool.map((x) => h('button.tile', { onclick: () => close({ act: 'replace', id: x.id }) }, photo(x.photos.frontThumb || x.photos.front, x.name), h('div.t', x.name))))) : null,
    h('div.row', { style: { marginTop: '10px' } }, h('button', { onclick: () => close({ act: 'nottoday' }) }, 'Not today'),
      h('button', { onclick: () => close({ act: 'never' }) }, 'Never with this…'))));
  if (!r) return;
  if (r.act === 'lock') return toggleLock(slot);
  pushUndo();
  if (r.act === 'variant') { e.override = { ...(e.override || {}), [r.k]: r.v }; T.outfit = refresh(T.ctx, T.outfit); }
  if (r.act === 'custom') { e.custom = r.v; const cv = it.customVariants.find((c) => c.id === r.v); T.outfit = refresh(T.ctx, T.outfit); T.outfit.slots[slot].text = [T.outfit.slots[slot].text, cv?.name].filter(Boolean).join(' · '); T.outfit.slots[slot].custom = r.v; }
  if (r.act === 'replace') { (T.slotHist[slot] ||= []).push(structuredClone(e)); T.outfit.slots[slot] = { itemId: r.id, keep: true }; T.outfit = refresh(T.ctx, T.outfit); }
  if (r.act === 'nottoday') { T.notToday.add(it.id); T.ctx = context(summary()); T.outfit = rerollSlot(T.ctx, T.outfit, slot, new Set()); }
  if (r.act === 'never') {
    const others = Object.values(T.outfit.slots).filter((x) => x.itemId !== it.id).map((x) => byId(x.itemId));
    const other = await sheet('Never wear ' + it.name + ' with…', (close) => h('div.stack', others.map((x) => h('button', { style: { width: '100%' }, onclick: () => close(x) }, x.name))));
    if (!other) return;
    await DB.addSignal({ type: 'never-pair', weight: 0, target: { pair: [it.id, other.id] } });
    S.signals = await DB.getSignals();
    T.ctx = context(summary());
    T.outfit = rerollSlot(T.ctx, T.outfit, slot, new Set());
    toast(`Won’t pair ${it.name} with ${other.name} again`);
  }
  T.entering = slot;
  go('today');
}

function whySheet() {
  const o = T.outfit, c = o.components;
  const names = { weather: 'Weather fit', harmony: 'Colour harmony', palette: 'Your palette', formality: 'Dress code', pattern: 'Pattern & texture', variety: 'Variety', preference: 'Learned taste', comfort: 'Comfort', style: 'Style & trends' };
  sheet('Why this?', h('div',
    h('p', h('b', `Score ${Math.round(o.score)}/100`), ` · ${HARMONY_LABEL[o.harmonyType]}`),
    h('ul', o.reasons.map((r) => h('li', r))),
    o.warnings.length ? h('div', h('h3', 'Warnings'), h('ul', o.warnings.map((w) => h('li', w)))) : null,
    h('h3', 'Score breakdown'),
    Object.entries(c).filter(([, v]) => v.weight > 0).map(([k, v]) => h('div.comp', h('span', names[k]), h('div.bar', h('i', { style: { width: v.value * 100 + '%' } })), h('span.small', `${Math.round(v.value * 100)}% ×${v.weight}`))),
    h('p.small.muted', 'Each part scores 0–1; the total is weighted and normalised to 100.'),
    h('h3', 'Rules & modifiers applied'),
    h('ul', h('li', T.ctx.occ.label + (T.ctx.occ.require?.length ? ` — requires ${T.ctx.occ.require.map((g) => g.join('/')).join(', ')}` : '')),
      o.applied.map((m) => h('li', `${m.label}: ${m.changes.join(', ') || 'active'}`)),
      o.relaxed?.length ? h('li', 'Relaxed: ' + o.relaxed.join(', ')) : null),
    T.ctx.excluded.length ? h('details', h('summary', `${T.ctx.excluded.length} items excluded by hard filters`), h('ul.small', T.ctx.excluded.map((x) => h('li', `${byId(x.id)?.name}: ${x.why}`)))) : null));
}

async function signal(type, weight, keys, extra = {}) {
  await DB.addSignal({ type, weight, target: { keys, occasion: T.occasionId, ...extra } });
  S.signals = await DB.getSignals();
}
async function feedback(dir) {
  const o = T.outfit;
  const keys = outfitKeys(o, T.ctx);
  if (dir > 0) { await signal('up', 1, keys); toast('👍 Noted — I’ll learn from that'); return; }
  const reason = await sheet('What’s wrong?', (close) => h('div.stack', [['colour', 'The colours'], ['too-warm', 'Too warm'], ['too-cold', 'Too cold'], ['too-formal', 'Too formal'], ['too-casual', 'Too casual'], ['item', 'I don’t like an item'], ['none', 'Just not feeling it']].map(([v, l]) => h('button', { style: { width: '100%' }, onclick: () => close(v) }, l))));
  if (!reason) return;
  if (reason === 'colour') await signal('down', -1, keys.filter((k) => k.startsWith('col:') || k.startsWith('harm:')), { reason });
  else if (reason === 'too-warm' || reason === 'too-cold') {
    const off = Math.max(-5, Math.min(5, (S.profile.tempOffsetC || 0) + (reason === 'too-warm' ? 0.5 : -0.5)));
    S.profile = await DB.saveProfile({ tempOffsetC: off });
    await signal('down', -1, [], { reason });
    toast(`Temperature offset now ${off > 0 ? '+' : ''}${off}°C`);
  } else if (reason === 'too-formal' || reason === 'too-casual') await signal('down', -1, [], { reason, fshift: reason === 'too-formal' ? -0.25 : 0.25 });
  else if (reason === 'item') {
    const it = await sheet('Which item?', (close) => h('div.stack', Object.values(o.slots).map((e) => byId(e.itemId)).map((x) => h('button', { style: { width: '100%' }, onclick: () => close(x) }, x.name))));
    if (!it) return;
    await signal('down', -1, ['item:' + it.id], { reason });
  } else await signal('down', -1, keys, { reason });
  T.ctx = context(summary());
  pushUndo();
  T.outfit = rerollAll(T.ctx, T.outfit);
  go('today');
}

async function wearThis() {
  const o = T.outfit, wx = summary();
  await DB.logWear(toRecord(o, T.occasionId), { minFeels: wx.minFeels, maxFeels: wx.maxFeels, maxRain: wx.maxRain, peakUV: wx.peakUV }, T.occasionId);
  await signal('wear', 0.5, outfitKeys(o, T.ctx));
  await countOccasion(T.occasionId);
  S.items = await DB.getItems();
  toast('Logged — have a good one!');
}

function duelPrompt() {
  if ((S.settings.duelsDone || 0) >= 5 || ready().length < 6) return null;
  return h('div.card.tip', h('b', 'Teach me your taste'), h('p.small', '5 quick “this or that” outfit duels help me learn faster.'), h('a.btn.primary', { href: '#duels' }, 'Start duels'));
}

// ---------------- Onboarding duels (§7.13) ----------------
export async function renderDuels(view) {
  await loadWeather();
  T.wearLog = await DB.getWearLog(); T.outfits = await DB.db.outfits.toArray();
  if (!T.occasionId) T.occasionId = await smartDefault();
  if (!T.window) T.window = 'day';
  const done = S.settings.duelsDone || 0;
  if (done >= 5) { put(view, h('h1', 'Duels done ✓'), h('a.btn.primary', { href: '#today' }, 'Back to Today')); return; }
  const ctx = context(summary());
  const d = makeDuel(ctx);
  if (!d) { put(view, h('p', 'Add a few more items first.'), h('a.btn', { href: '#today' }, 'Back')); return; }
  const mini = (o, name) => h('div.card', h('h2', name), h('div.grid', MAIN.filter((s) => o.slots[s]).map((s) => { const it = byId(o.slots[s].itemId); return h('div.tile', photo(it.photos.frontThumb || it.photos.front, it.name), h('div.t', it.name)); })));
  const pick = async (w) => {
    if (w) {
      const [win, lose] = w === 'a' ? [d.a, d.b] : [d.b, d.a];
      const k = duelKeys(win, lose, ctx);
      await DB.addSignal({ type: 'duel-win', weight: 0.5, target: { keys: k.win } });
      await DB.addSignal({ type: 'duel-loss', weight: -0.5, target: { keys: k.lose } });
      S.signals = await DB.getSignals();
    }
    S.settings = await DB.saveSettings({ duelsDone: done + 1 });
    if (done + 1 >= 5) { toast('Thanks — that helps!'); go('today'); } else go('duels');
  };
  put(view, h('h1', `Duel ${done + 1} of 5`), h('p.muted', `Which do you prefer? They differ in the ${S.data.rules.slots.labels[d.slot].toLowerCase()}.`),
    h('div.split', mini(d.a, 'A'), mini(d.b, 'B')),
    h('div.actions', h('button.primary', { onclick: () => pick('a') }, 'A'), h('button.primary', { onclick: () => pick('b') }, 'B'), h('button', { onclick: () => pick(null) }, 'Skip')));
}

// ---------------- How-to cards (§5.5) ----------------
const STEPS = {
  'master-roll': ['Unbutton the cuff and the gauntlet button.', 'Fold the sleeve up once to just below the elbow, inside out, so the cuff sits flat.', 'Fold the bottom of the sleeve up once more, leaving the cuff peeking out.', 'Neaten: the cuff edge shows above the fold.'],
  'forearm-roll': ['Unbutton the cuff.', 'Fold the cuff back on itself, one cuff-width.', 'Fold again, same width — stop mid-forearm.', 'Keep both sleeves the same height.'],
  french: ['Tuck only the front of the shirt, around the fly.', 'Leave the sides and back loose.', 'Blouse it slightly so it drapes over the waistband.'],
  'collar-out': ['Button the shirt fully (or leave the top button undone).', 'Put the knit on over the shirt.', 'Pull the shirt collar out so it sits on top of the knit’s neckline.', 'Tidy the collar points so they lie flat.'],
  cuffed: ['Turn the hem up once, about 3–4 cm.', 'Keep it even all the way round.', 'Stop at or just above the ankle — show a little sock or skin.'],
};
export async function renderHowto(view, key, itemId) {
  const steps = STEPS[key];
  if (!steps) { put(view, h('p', 'How-to not found.')); return; }
  const it = itemId ? byId(itemId) : null;
  const own = it?.variantPhotos?.[key];
  put(view, h('div.row.between', h('h1', HOWTO[key]), h('button', { onclick: () => history.back() }, 'Back')),
    own ? h('div.photo-lg', photo(own, 'Your photo of ' + HOWTO[key])) : null,
    h('ol.stack', steps.map((t, i) => h('li.card.howto-step', own ? null : h('img', { src: `img/howto/${key}-${i + 1}.svg`, alt: '', width: 120, height: 120 }), h('p', t)))));
}

// Desktop shortcuts (§8.3): R reroll all, L lock focused piece, F flip all.
export function onKey(e) {
  if (!location.hash.startsWith('#today') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || e.metaKey || e.ctrlKey || e.altKey || !T.outfit) return;
  const k = e.key.toLowerCase();
  if (k === 'r') { pushUndo(); T.outfit = rerollAll(T.ctx, T.outfit); T.entering = 'all'; go('today'); }
  else if (k === 'l') toggleLock(T.lastSlot in T.outfit.slots ? T.lastSlot : 'top');
  else if (k === 'f') document.querySelectorAll('.ocard .flip').forEach((f) => f.flip?.());
}
