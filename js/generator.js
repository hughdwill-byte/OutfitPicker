// Outfit generator (§7): hard filters, warmth model, harmony, patterns, dress codes, normalised scoring,
// modifiers, preference signals, reroll/lock/undo support, relaxation, compatibility cache, explanations.
import { itemTags, matches, resolveOccasion, combineModifiers, bandFor, isBold, uid } from './rules.js';
import { hueDiff } from './colour.js';

export const MAIN = ['top', 'bottom', 'shoes', 'mid', 'outer'];
const BODY_WARM = ['top', 'mid', 'outer', 'bottom', 'scarf', 'hat'];
const VISIBLE = ['outer', 'mid', 'top', 'tie', 'bottom', 'shoes', 'scarf'];
const JEWELLERY = ['earrings', 'necklace', 'bracelet', 'rings', 'jewellery'];

export function seededRng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const day = 864e5;

// ---------------- Preference-signal model (§7.13) ----------------
export function buildModel(signals = [], now = Date.now()) {
  const R = new Map(), fshift = {}, neverPairs = new Set();
  let count = 0;
  for (const s of [...signals].sort((a, b) => a.ts - b.ts)) {
    if (s.type === 'never-pair') { neverPairs.add(pairKey(...s.target.pair)); continue; }
    count++;
    const decay = Math.exp(-(now - s.ts) / (90 * day));
    if (s.target?.fshift) { const o = s.target.occasion; fshift[o] = Math.max(-1, Math.min(1, (fshift[o] || 0) + s.target.fshift * decay)); }
    for (const k of s.target?.keys || []) {
      const r = R.get(k) || 0, exp = sigmoid(r);
      R.set(k, s.weight > 0 ? r + s.weight * decay * (1 - exp) : r + s.weight * decay * exp); // Elo-style vs a baseline of 0
    }
  }
  return { R, fshift, neverPairs, count };
}

// Keys an outfit contributes to the model: item pairs, colour pairs, harmony type, variants, items, mood link.
export function outfitKeys(o, ctx) {
  const ids = MAIN.filter((s) => o.slots[s]).map((s) => o.slots[s].itemId);
  const keys = new Set();
  for (let i = 0; i < ids.length; i++) {
    keys.add('item:' + ids[i]);
    for (let j = i + 1; j < ids.length; j++) keys.add('pair:' + pairKey(ids[i], ids[j]));
  }
  const cols = [...new Set(ids.map((id) => ctx.byId.get(id).colours.primary.name))];
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) keys.add('col:' + pairKey(cols[i], cols[j]));
  if (o.harmonyType) keys.add('harm:' + o.harmonyType);
  for (const e of Object.values(o.slots)) for (const v of e.vtags || []) keys.add('var:' + v);
  for (const m of ctx.moods || []) if (o.harmonyType) keys.add(`mood:${m}|harm:${o.harmonyType}`);
  return [...keys];
}

// ---------------- Pairwise compatibility cache (§3.8) ----------------
// Keyed by id+updatedAt so an edited item gets fresh rows; invalidateCompat drops stale rows.
const compatCache = new Map();
export const invalidateCompat = (id) => { for (const k of compatCache.keys()) if (k.includes(id)) compatCache.delete(k); };
export function compat(a, b, ctx) {
  const k = `${a.id}:${a.updatedAt}|${b.id}:${b.updatedAt}`;
  if (compatCache.has(k)) return compatCache.get(k);
  const h = ctx.rules.harmony, pa = a.colours.primary, pb = b.colours.primary;
  let c = 0.9;
  if (!h.neutrals.includes(pa.name) && !h.neutrals.includes(pb.name)) {
    const d = hueDiff(pa.h, pb.h);
    const muted = Math.min(pa.C, pb.C) < h.mutedChroma || Math.min(pa.L, pb.L) < h.darkL;
    c = d <= h.analogousMax ? 0.9 : d >= h.complementary[0] && d <= h.complementary[1] ? (muted ? 0.9 : 0.65)
      : d >= h.clash[0] && d <= h.clash[1] && Math.min(pa.C, pb.C) >= h.highChroma ? 0.2 : 0.55;
  }
  const ta = ctx.tags.get(a.id), tb = ctx.tags.get(b.id);
  if (ta.has('patterned') && tb.has('patterned')) c *= a.pattern === b.pattern && a.patternScale === b.patternScale ? 0.2 : 0.7;
  if (ta.has('bold-pattern') && tb.has('bold-pattern')) c *= 0.3;
  const gap = Math.max(0, a.formality[0] - b.formality[1], b.formality[0] - a.formality[1]);
  c *= clamp01(1 - gap / 3);
  compatCache.set(k, c);
  return c;
}

// ---------------- Context ----------------
export function buildContext(o) {
  const { data, items, profile, settings = {}, weather, occasionId = 'casual', code = null, modifiers = [], dial = 0,
    signals = [], wearLog = [], outfits = [], date = new Date(), notToday = new Set(), rng = Math.random, event = null } = o;
  const rules = data.rules;
  const occ = resolveOccasion(data, occasionId, code, date, profile.wardrobe || 'men');
  if (event?.paletteOverride) occ.preferColours = event.paletteOverride;
  if (event?.paletteBonus) occ.prefer = [...occ.prefer, ...event.paletteBonus.map((c) => ({ match: 'col:' + c, points: 0.5 }))];
  const model = buildModel(signals, date.getTime());
  // Formal occasions cap the Safe ↔ Surprise dial at Safe; it stays Safe until ~10 signals (§6.3).
  const effDial = occ.formality[0] >= 4 || model.count < 10 ? 0 : dial;
  const mods = combineModifiers({ data, active: modifiers, dial: effDial, tempOffsetC: profile.tempOffsetC || 0, occasion: occ, signalCount: model.count, trendBonus: settings.trendBonus !== false });
  const ctx = {
    data, rules, occ, mods, weather, date, month: date.getMonth() + 1, profile, palette: profile.palette, settings,
    model, dial: effDial, rng, notToday, moods: modifiers.filter((m) => m.startsWith('mood-')),
    includeWorn: !!settings.includeWorn, all: items, byId: new Map(items.map((i) => [i.id, i])), tags: new Map(),
    wornPairs: new Set(), lastWornOutfits: [],
  };
  for (const it of items) ctx.tags.set(it.id, itemTags(it, data));
  // Outfits worn in the last 14 days, and pairs ever worn together (for variety and the Surprise bonus).
  const byOutfit = new Map(outfits.map((x) => [x.id, x]));
  for (const w of wearLog) {
    const of = byOutfit.get(w.outfitId);
    if (!of) continue;
    const ids = of.items.map((x) => x.itemId);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) ctx.wornPairs.add(pairKey(ids[i], ids[j]));
    if (date.getTime() - w.date < rules.variety.outfitDays * day) ctx.lastWornOutfits.push(ids.slice().sort().join(','));
  }
  // Weather & warmth targets (§7.3)
  const wr = rules.weather;
  const worst = weather.minFeels + mods.bandOffsetC;
  ctx.worst = worst;
  ctx.band = bandFor(worst, rules);
  ctx.innerBand = mods.indoor ? bandFor(rules.indoorTempC + mods.bandOffsetC, rules) : null;
  ctx.swing = weather.maxFeels - weather.minFeels;
  ctx.startBand = bandFor(weather.startFeels + mods.bandOffsetC, rules);
  ctx.outdoor = (occ.outdoor || mods.outdoor) && !mods.indoor;
  ctx.rainLevel = weather.maxRain >= wr.rainRequire ? 2 : weather.maxRain >= wr.rainPrefer ? 1 : 0;
  ctx.heavyRain = weather.maxRain >= wr.rainBoots || weather.maxPrecip > wr.rainBootsMmH;
  ctx.windy = weather.maxGust >= wr.gustWindproof;
  ctx.uv = weather.peakUV;
  ctx.relax = 0;
  preparePools(ctx);
  return ctx;
}

// Hard filters (§4.4 level 1) + dress-code slot restrictions. Re-run when relaxation widens formality.
function preparePools(ctx) {
  const { occ, mods, rules, palette } = ctx;
  const widen = ctx.relax >= 4 ? 2 : 1;
  const flo = occ.formality[0] - widen, fhi = occ.formality[1] + widen;
  const never = new Set(palette?.never || []);
  const pools = {};
  ctx.excluded = [];
  for (const it of ctx.all) {
    const t = ctx.tags.get(it.id);
    const why = hardFilterReason(it, t, ctx, { flo, fhi, never });
    if (why) { ctx.excluded.push({ id: it.id, why }); continue; }
    (pools[it.slot] ||= []).push(it);
  }
  // Mid slot can also take a casual shirt worn open over a tee (§5.5 "shirt as layer").
  const [sl0, sl1] = rules.variants.shirtAsLayer;
  if (occ.formality[0] <= 2 && ctx.weather.minFeels >= sl0 - 3 && ctx.weather.maxFeels <= sl1 + 3)
    pools.mid = [...(pools.mid || []), ...(pools.top || []).filter((i) => ctx.tags.get(i.id).has('can-layer'))];
  if (ctx.windy && pools.hat) pools.hat = pools.hat.filter((i) => !ctx.tags.get(i.id).has('wide-brim'));
  // Requirements: a group satisfiable by exactly one slot restricts that slot (and forces optional slots in).
  ctx.forced = new Set(); ctx.codeForced = new Set(); ctx.flexReqs = []; ctx.missing = [];
  for (const group of occ.require || []) {
    const slots = Object.keys(pools).filter((s) => pools[s].some((i) => group.some((g) => matches(ctx.tags.get(i.id), g))));
    if (!slots.length) { ctx.missing.push({ group, text: missingText(group, ctx) }); continue; }
    if (slots.length === 1) {
      const s = slots[0];
      pools[s] = pools[s].filter((i) => group.some((g) => matches(ctx.tags.get(i.id), g)));
      ctx.forced.add(s);
      ctx.codeForced.add(s);
    } else ctx.flexReqs.push({ group, slots });
  }
  // Weather requirements: ≥60% rain → water-resistant outer if one exists; ≥10°C swing → carry layer required.
  if (ctx.rainLevel === 2) {
    const rainOK = (pools.outer || []).filter((i) => i.weather.rainOK);
    if (rainOK.length) { pools.outer = ctx.forced.has('outer') ? pools.outer : rainOK; ctx.forced.add('outer'); ctx.rainOuter = true; }
  }
  if (ctx.swing >= rules.weather.swingCarryRequired && pools.outer?.length) ctx.forced.add('outer');
  ctx.pools = pools;
  const hasDress = (pools.top || []).some((i) => ctx.tags.get(i.id).has('dress'));
  if (!ctx.missing.length) for (const s of ['top', 'bottom', 'shoes']) if (!pools[s]?.length && !(s === 'bottom' && hasDress)) ctx.missing.push({ slot: s, text: missingText([s], ctx) });
}

function hardFilterReason(it, t, ctx, { flo, fhi, never }) {
  const { occ, mods } = ctx;
  if (it.status !== 'ready') return 'draft';
  if (['wash', 'repair', 'stored'].includes(it.availability)) return 'unavailable (' + it.availability + ')';
  if (it.availability === 'worn' && !ctx.includeWorn) return 'worn, not washed';
  if (ctx.notToday.has(it.id)) return 'not today';
  if (it.slot === 'top' && it.sleeves === 'short' && !t.has('blouse') && (occ.formality[0] >= 4 || occ.forceVariants?.sleeves)) return 'short sleeves for ' + occ.label;
  for (const b of [...(occ.ban || []), ...mods.hardBans]) if (matches(t, b)) return 'banned for ' + occ.label + ': ' + [].concat(b).join(' + ');
  const only = occ.slotOnly?.[it.slot];
  if (only && !only.some((g) => matches(t, g))) return 'not suitable for ' + occ.label;
  const cols = ['primary', 'secondary', 'accent'].map((k) => it.colours[k]?.name).filter(Boolean);
  // dress-code colour lists apply to clothes, not to watches, optical glasses or jewellery (metal and frames)
  if (occ.onlyColours && !['watch', 'glasses', ...JEWELLERY].includes(it.slot) && cols.slice(0, 2).some((c) => !occ.onlyColours.includes(c))) return 'colour not suitable for ' + occ.label;
  if (cols.some((c) => never.has(c))) return 'a colour you never wear';
  if (ctx.rainLevel === 2 && it.weather.avoidRain) return 'not rain-safe (' + it.material + ')';
  for (const [tg, occs] of Object.entries(ctx.rules.restrictedTags || {})) if (tg[0] !== '_' && t.has(tg) && !occs.includes(occ.id)) return tg + ' only for ' + occs.join('/');
  if (t.has('shorts') && !occ.shortsAnyTemp && ctx.weather.maxFeels < ctx.rules.weather.shortsMinFeels) return 'too cold for shorts';
  if (t.has('short-hem') && !occ.shortsAnyTemp && ctx.weather.maxFeels < (ctx.rules.weather.shortHemMinFeels ?? 14)) return 'too cold for a short hem';
  const fmax = it.backDetail === 'print' && it.slot === 'top' ? Math.min(it.formality[1], 2) : it.formality[1];
  if (['top', 'mid', 'outer', 'bottom', 'shoes', 'tie', 'hat', 'bag'].includes(it.slot) && (fmax < flo || it.formality[0] > fhi)) return 'formality outside ' + occ.label;
  return null;
}

function missingText(group, ctx) {
  const sug = ctx.rules.suggestions || {};
  const key = group.find((g) => sug[g]) || group[0];
  return `No ${String(key).replace(/^[a-z]+:/, '').replace(/-/g, ' ')} available${sug[key] ? ' — suggestion: ' + sug[key] : ''}`;
}

// ---------------- Item-level pre-score (for sampling) ----------------
function itemScore(it, ctx) {
  const t = ctx.tags.get(it.id);
  let s = 0.5;
  const p = palettePoints(it, ctx);
  s += 0.15 * p;
  const [lo, hi] = ctx.occ.formality;
  const gap = Math.max(0, lo - it.formality[1], it.formality[0] - hi);
  s -= 0.12 * gap;
  for (const b of [...(ctx.occ.prefer || []), ...ctx.mods.itemBonuses]) if (b.match !== 'never-paired' && matches(t, b.match)) s += 0.05 * b.points;
  if (ctx.occ.preferColours?.includes(it.colours.primary.name)) s += 0.1;
  if (ctx.rainLevel && it.slot === 'outer' && it.weather.rainOK) s += 0.1;
  if (ctx.rainLevel && it.weather.avoidRain) s -= 0.15;
  if (it.slot === 'top' && ctx.weather.maxFeels >= 24 && it.sleeves === 'short') s += 0.05;
  const r = ctx.model.R.get('item:' + it.id);
  if (r) s += 0.1 * Math.tanh(r);
  if (it.lastWorn && ctx.date.getTime() - it.lastWorn < 2 * day) s -= 0.1;
  return s;
}

function palettePoints(it, ctx) {
  const pal = ctx.palette;
  if (!pal) return 0;
  const n = it.colours.primary.name;
  const near = ctx.rules.slots.nearFace.includes(it.slot);
  if (pal.love?.includes(n)) return 1;
  if (pal.best.includes(n)) return near ? 1 : 0.5;
  if (pal.accents.includes(n)) return 0.5;
  if (pal.neutrals.includes(n)) return 0.4;
  if (pal.careNearFace.includes(n)) return near ? -1 : 0;
  return 0;
}

// ---------------- Sampling ----------------
function sample(list, scoreFn, ctx, k = 6) {
  if (!list.length) return null;
  const scored = list.map((x) => ({ x, s: scoreFn(x) })).sort((a, b) => b.s - a.s).slice(0, k);
  const T = 0.06 + 0.25 * ctx.dial;
  const w = scored.map((e) => Math.exp((e.s - scored[0].s) / T));
  let r = ctx.rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return scored[i].x; }
  return scored[0].x;
}

const isDress = (o, ctx) => !!o.slots.top && ctx.tags.get(o.slots.top.itemId).has('dress');

function candidatePool(slot, o, ctx) {
  let pool = ctx.pools[slot] || [];
  const chosen = Object.values(o.slots).map((e) => e.itemId);
  pool = pool.filter((i) => !chosen.includes(i.id) && !chosen.some((c) => ctx.model.neverPairs.has(pairKey(c, i.id))));
  // A dress is top + bottoms in one: no bottoms with a dress, no dress with bottoms.
  if (slot === 'bottom' && isDress(o, ctx)) return [];
  if (slot === 'top' && o.slots.bottom) pool = pool.filter((i) => !ctx.tags.get(i.id).has('dress'));
  if (slot === 'top' && ctx.mode) pool = pool.filter((i) => ctx.tags.get(i.id).has('dress') === (ctx.mode === 'dress'));
  if (slot === 'mid') pool = pool.filter((i) => i.slot === 'mid' || (o.slots.top && ctx.tags.get(o.slots.top.itemId).has('tee')));
  // Suits: a suit/dinner jacket only goes with its own trousers (§5.1 linked sets).
  if (slot === 'outer' && o.slots.bottom) pool = pool.filter((i) => !i.linkedId || i.linkedId === o.slots.bottom.itemId);
  if (slot === 'bottom' && o.slots.outer) {
    const j = ctx.byId.get(o.slots.outer.itemId);
    if (j.linkedId) pool = pool.filter((i) => i.id === j.linkedId);
  }
  return pool;
}

function pick(slot, o, ctx, filter) {
  let pool = candidatePool(slot, o, ctx);
  if (filter) pool = pool.filter(filter);
  const others = Object.values(o.slots).map((e) => ctx.byId.get(e.itemId));
  return sample(pool, (it) => itemScore(it, ctx) + 0.3 * (others.length ? others.reduce((s, x) => s + compat(it, x, ctx), 0) / others.length : 0.5), ctx);
}

// ---------------- Building outfits ----------------
const blank = () => ({ id: uid(), slots: {} });

function warmthNeed(ctx) {
  const target = (ctx.innerBand || ctx.band).target;
  return target[0] - 2; // a base top + bottoms give about 2
}

function buildOne(ctx, locked = {}) {
  const o = blank();
  for (const [s, e] of Object.entries(locked)) o.slots[s] = { ...e, locked: true };
  const need = warmthNeed(ctx), outNeed = ctx.band.target[0] - 2;
  const allowMid = (ctx.innerBand || ctx.band).mid || ctx.forced.has('mid');
  const allowOuter = ctx.band.outer || ctx.forced.has('outer');
  const wantMid = ctx.forced.has('mid') || (allowMid && ctx.rng() < (need >= 2 ? 0.85 : need >= 1 ? 0.55 : 0.25));
  const wantOuter = ctx.forced.has('outer') || (allowOuter && ctx.rng() < (outNeed >= 3 ? 0.9 : outNeed >= 1 ? 0.5 : ctx.swing >= ctx.rules.weather.swingCarry ? 0.6 : 0.2));
  const order = [...ctx.forced].filter((s) => MAIN.includes(s) && s !== 'top' && s !== 'bottom' && s !== 'shoes');
  const anchor = ctx.rng() < 0.5 || (ctx.pools.top || []).some((i) => ctx.tags.get(i.id).has('dress')) ? ['top', 'bottom'] : ['bottom', 'top'];
  for (const s of [...order, ...anchor, 'shoes', 'mid', 'outer']) {
    if (o.slots[s]) continue;
    if (s === 'mid' && !wantMid) continue;
    if (s === 'outer' && !wantOuter) continue;
    const it = pick(s, o, ctx);
    if (it) o.slots[s] = { itemId: it.id };
  }
  satisfyFlex(o, ctx);
  return finalise(o, ctx);
}

// Requirements that more than one slot could meet (e.g. office: collared shirt OR knit).
function satisfyFlex(o, ctx) {
  for (const r of ctx.flexReqs) {
    if (Object.values(o.slots).some((e) => r.group.some((g) => matches(ctx.tags.get(e.itemId), g)))) continue;
    const ok = (i) => r.group.some((g) => matches(ctx.tags.get(i.id), g));
    const slots = [...r.slots].sort((a, b) => (['top', 'bottom', 'shoes'].includes(a) ? -1 : 1) - (['top', 'bottom', 'shoes'].includes(b) ? -1 : 1));
    for (const s of slots) {
      if (o.slots[s]?.locked) continue;
      if (!o.slots[s] && ['top', 'bottom', 'shoes'].includes(s)) continue;
      if (!o.slots[s] && s === 'mid' && !(ctx.innerBand || ctx.band).mid) continue;
      const prev = o.slots[s]; delete o.slots[s];
      // a dress may meet the requirement: let the top slot consider dresses by setting the bottoms aside
      const prevB = s === 'top' && o.slots.bottom && !o.slots.bottom.locked ? o.slots.bottom : null;
      if (prevB) delete o.slots.bottom;
      const it = pick(s, o, ctx, ok);
      if (prevB && !(it && ctx.tags.get(it.id).has('dress'))) o.slots.bottom = prevB;
      if (it) { o.slots[s] = { itemId: it.id }; break; }
      if (prev) o.slots[s] = prev;
    }
  }
}

// Accessories, roles (worn/carry/bring), variants. Called after any change to the main slots.
function finalise(o, ctx) {
  const { rules, weather, occ, mods } = ctx;
  const get = (s) => (o.slots[s] ? ctx.byId.get(o.slots[s].itemId) : null);
  // drop stale accessory picks that aren't locked; they're re-derived below
  for (const s of ['belt', 'tie', 'hat', 'sunglasses', 'scarf', 'glasses', 'watch', 'bag', ...JEWELLERY, 'pocketsquare']) if (o.slots[s] && !o.slots[s].locked && !o.slots[s].keep) delete o.slots[s];
  // Dress ↔ separates after a reroll: a dress drops the bottoms; a top without bottoms gets some.
  if (isDress(o, ctx) && o.slots.bottom && !o.slots.bottom.locked) delete o.slots.bottom;
  if (o.slots.top && !o.slots.bottom && !isDress(o, ctx)) { const b = pick('bottom', o, ctx); if (b) o.slots.bottom = { itemId: b.id }; }
  // Outer role: carry when it's only needed later (swing) or only for rain on a warm day.
  if (o.slots.outer && !o.slots.outer.locked) o.slots.outer.role = 'worn';
  if (o.slots.outer) {
    const warmNoOuter = sumWarmth(o, ctx, ['outer']);
    const startNeed = ctx.startBand.target[0];
    const carry = !ctx.codeForced.has('outer') && (!ctx.band.outer || (ctx.swing >= rules.weather.swingCarry && warmNoOuter >= startNeed));
    if (!o.slots.outer.locked || !o.slots.outer.role) o.slots.outer.role = carry ? 'carry' : 'worn';
  }
  const skip = mods.skipOptional;
  const tieRequired = (occ.require || []).some((g) => g.some((x) => x === 'tie' || x === 'bow-tie'));
  if (!o.slots.tie && (tieRequired || (!skip.has('tie') && occ.formality[0] >= 4 && get('top') && ctx.tags.get(get('top').id).has('collared')))) {
    const t = pick('tie', o, ctx, (i) => !(get('top')?.pattern !== 'solid' && get('top')?.pattern !== 'texture' && i.pattern !== 'solid' && i.pattern !== 'texture'));
    if (t) o.slots.tie = { itemId: t.id };
  }
  chooseVariants(o, ctx);
  // Belt: required when tucked into trousers with belt loops (§7.1).
  const top = o.slots.top, bottom = get('bottom');
  if (!o.slots.belt && top?.variant?.tuck && ['tucked', 'french'].includes(top.variant.tuck) && bottom && ctx.tags.get(bottom.id).has('belt-loops')) {
    const shoe = get('shoes');
    const fam = (l) => rules.leatherFamilies[l] || null;
    const b = pick('belt', o, ctx, (i) => !shoe || !fam(shoe.leather) || fam(i.leather) === fam(shoe.leather)) || pick('belt', o, ctx);
    if (b) o.slots.belt = { itemId: b.id };
  }
  // Sun & cold accessories (§7.4, §7.3)
  if (!o.slots.sunglasses && ctx.uv >= rules.weather.uvSun && !mods.indoor) {
    const s = pick('sunglasses', o, ctx);
    if (s) o.slots.sunglasses = { itemId: s.id, role: 'bring' };
  }
  const coldHat = ctx.band.beanie;
  if (!o.slots.hat && !skip.has('hat')) {
    let h = null;
    if (coldHat) h = pick('hat', o, ctx, (i) => ctx.tags.get(i.id).has('beanie'));
    else if (ctx.uv >= rules.weather.uvHat && ctx.outdoor) h = pick('hat', o, ctx, (i) => ctx.tags.get(i.id).has('sun-hat')) || pick('hat', o, ctx, (i) => !ctx.tags.get(i.id).has('beanie'));
    if (h) o.slots.hat = { itemId: h.id, role: coldHat ? 'worn' : 'bring' };
  }
  if (!o.slots.scarf && ctx.band.scarf && !skip.has('scarf')) {
    const s = pick('scarf', o, ctx);
    if (s && sumWarmth(o, ctx) < ctx.band.target[1]) o.slots.scarf = { itemId: s.id };
  }
  // Glasses: if you own optical frames you wear them every day; pick the pair that suits the outfit.
  if (!o.slots.glasses) {
    const g = pick('glasses', o, ctx);
    if (g) o.slots.glasses = { itemId: g.id };
  }
  // Watch: metal matches the belt buckle, leather strap matches the shoes' leather family (§7.6).
  const fam = (l) => rules.leatherFamilies[l] || null;
  if (!o.slots.watch && !skip.has('watch') && occ.formality[1] >= 2) {
    const metal = get('belt')?.metal, shoeFam = fam(get('shoes')?.leather);
    const metalOk = (i) => !metal || metal === 'none' || i.metal === 'none' || i.metal === metal;
    const strapOk = (i) => !shoeFam || !fam(i.leather) || fam(i.leather) === shoeFam;
    const w = pick('watch', o, ctx, (i) => metalOk(i) && strapOk(i)) || pick('watch', o, ctx, metalOk) || pick('watch', o, ctx);
    if (w) o.slots.watch = { itemId: w.id };
  }
  // Jewellery: one of each kind you own, all in the same metal as the watch / belt / first piece chosen.
  if (!skip.has('jewellery') && occ.formality[1] >= 2) for (const s of JEWELLERY) {
    if (o.slots[s]) continue;
    if ([get('watch'), ...JEWELLERY.map(get)].filter(Boolean).length >= (rules.jewelleryMax ?? 3)) break; // watch + jewellery, not everything at once
    const metal = [get('watch'), get('belt'), ...JEWELLERY.map(get)].map((i) => i?.metal).find((m) => m && m !== 'none');
    const j = pick(s, o, ctx, (i) => !metal || i.metal === 'none' || i.metal === metal);
    if (j) o.slots[s] = { itemId: j.id };
  }
  // Bag: formality-filtered in the pools; leather matched to the shoes where possible.
  if (!o.slots.bag) {
    const shoeFam = fam(get('shoes')?.leather);
    const b = pick('bag', o, ctx, (i) => !shoeFam || !fam(i.leather) || fam(i.leather) === shoeFam) || pick('bag', o, ctx);
    if (b) o.slots.bag = { itemId: b.id };
  }
  const outer = get('outer');
  if (!o.slots.pocketsquare && !skip.has('pocketsquare') && outer && ctx.tags.get(outer.id).has('tailored-jacket') && occ.formality[0] >= 4) {
    const p = pick('pocketsquare', o, ctx);
    if (p) o.slots.pocketsquare = { itemId: p.id };
  }
  return o;
}

function sumWarmth(o, ctx, except = []) {
  let t = 0;
  for (const s of BODY_WARM) if (o.slots[s] && !except.includes(s)) t += ctx.byId.get(o.slots[s].itemId).warmth;
  return t;
}

// ---------------- Styling variants (§5.5) ----------------
export const HOWTO = { 'master-roll': 'Master roll', 'forearm-roll': 'Forearm roll', french: 'French tuck', 'collar-out': 'Collar out over a knit', cuffed: 'Cuffing jeans' };

function chooseVariants(o, ctx) {
  const { rules, occ, weather } = ctx;
  const V = rules.variants, force = occ.forceVariants || {};
  const get = (s) => (o.slots[s] ? ctx.byId.get(o.slots[s].itemId) : null);
  const tg = (s) => (o.slots[s] ? ctx.tags.get(o.slots[s].itemId) : new Set());
  const fLo = occ.formality[0];
  const casual = fLo <= 2;
  const outerWorn = o.slots.outer && o.slots.outer.role === 'worn';
  const prefers = (a, b) => (ctx.model.R.get('var:' + a) || 0) >= (ctx.model.R.get('var:' + b) || 0) ? a : b;
  for (const [slot, e] of Object.entries(o.slots)) {
    const it = ctx.byId.get(e.itemId), t = ctx.tags.get(it.id);
    const ov = e.override || {};
    const v = {};
    if (slot === 'top' && t.has('shirt') && it.sleeves === 'long') {
      if (force.sleeves) v.sleeves = force.sleeves;
      else if (ov.sleeves) v.sleeves = ov.sleeves;
      else if (fLo >= V.downMinFormality || (outerWorn && tg('outer').has('tailored-jacket')) || (o.slots.mid && weather.minFeels < V.knitOverShirt[1])) v.sleeves = 'down';
      else if (weather.maxFeels >= V.aboveElbowMinFeels && casual) v.sleeves = 'above-elbow';
      else if (weather.maxFeels >= V.rollMinFeels || fLo <= 3) v.sleeves = prefers('master-roll', 'forearm-roll');
      else v.sleeves = 'down';
    }
    if (slot === 'top' && (t.has('shirt') || t.has('polo') || t.has('tee'))) {
      const b = tg('bottom');
      let tuck;
      if (force.tuck) tuck = force.tuck;
      else if (ov.tuck) tuck = ov.tuck;
      else if (it.untuckedDesign) tuck = 'untucked';
      else if (t.has('polo')) tuck = b.has('tailored') ? 'tucked' : 'untucked';
      else if (t.has('tee')) tuck = casual && (b.has('high-rise') || b.has('wide-leg')) ? 'french' : 'untucked';
      else if (b.has('shorts')) tuck = it.untuckedDesign ? 'untucked' : 'french';
      else if (casual && (b.has('high-rise') || b.has('wide-leg'))) tuck = 'french';
      else tuck = 'tucked';
      v.tuck = tuck;
      if (t.has('collared') && t.has('shirt')) v.buttons = force.buttons || (o.slots.tie ? 'all' : casual && weather.maxFeels >= V.twoUndoneMinFeels ? 'two-undone' : 'top-undone');
    }
    if (slot === 'mid') {
      if (t.has('knit')) v.layer = tg('top').has('collared') ? 'collar-out' : tg('top').has('dress') ? 'over-dress' : tg('top').has('tee') ? 'over-tee' : 'over-top';
      else if (it.slot === 'top') v.layer = 'open-over-tee';
    }
    if (slot === 'bottom' && (it.category === 'jeans' || it.category === 'chinos')) {
      const sh = tg('shoes');
      v.cuff = ov.cuff || (casual && (sh.has('sneaker') || sh.has('boot')) && V.cuffMonths.includes(ctx.month) && weather.maxFeels >= V.cuffMinFeels && !t.has('suit') ? 'cuffed' : 'full');
    }
    if (slot === 'outer') {
      v.wear = e.role || 'worn';
      if (t.has('tailored-jacket')) v.jacket = fLo >= 4 ? 'buttoned' : it.unstructured && weather.maxFeels >= 22 && casual ? 'sleeves-pushed' : 'open';
    }
    if (slot === 'tie') v.knot = t.has('bow-tie') ? 'bow' : fLo >= 5 ? 'half-windsor' : 'four-in-hand';
    if (slot === 'hat' || slot === 'sunglasses') v.wear = e.role || 'wear';
    e.variant = v;
    e.text = variantText(v, slot);
    e.howto = Object.values(v).filter((x) => HOWTO[x]);
    e.vtags = Object.values(v).map((x) => x);
  }
}

const VT = {
  sleeves: { down: 'sleeves down', 'master-roll': 'sleeves: master roll', 'forearm-roll': 'sleeves: forearm roll', 'above-elbow': 'sleeves: above-elbow roll' },
  tuck: { tucked: 'tucked', french: 'French tuck', untucked: 'untucked' },
  buttons: { all: 'all buttons done', 'top-undone': 'top button undone', 'two-undone': 'two buttons undone' },
  layer: { 'collar-out': 'over the shirt, collar out', 'over-tee': 'worn over a tee', 'over-dress': 'worn over the dress', 'over-top': 'worn over the top', 'open-over-tee': 'worn open over the tee' },
  cuff: { cuffed: 'cuffed once', full: 'full length' },
  wear: { worn: 'wear it', carry: 'carry — put on later', bring: 'bring', wear: 'wear' },
  jacket: { buttoned: 'buttoned (top button) when standing', open: 'worn open', 'sleeves-pushed': 'open, sleeves pushed' },
  knot: { 'four-in-hand': 'four-in-hand knot', 'half-windsor': 'half-Windsor knot', bow: 'self-tied bow' },
};
const variantText = (v) => Object.entries(v).filter(([k, x]) => !(k === 'cuff' && x === 'full') && !(k === 'wear' && (x === 'worn' || x === 'wear'))).map(([k, x]) => VT[k]?.[x] || x).join(' · ');

// ---------------- Scoring (§7.6–7.8, normalised §7.7) ----------------
export function scoreOutfit(o, ctx) {
  const comps = {
    weather: weatherFit(o, ctx), harmony: harmony(o, ctx), palette: paletteScore(o, ctx), formality: formalityScore(o, ctx),
    pattern: patternScore(o, ctx), variety: varietyScore(o, ctx), preference: preferenceScore(o, ctx), comfort: comfortScore(o, ctx), style: styleScore(o, ctx),
  };
  const w = { ...ctx.mods.weights };
  if (ctx.relax >= 1) w.variety = 0;
  if (ctx.relax >= 2) { w.palette = 0; w.style = 0; }
  if (ctx.relax >= 3) w.pattern = 0;
  let num = 0, den = 0;
  for (const [k, c] of Object.entries(comps)) { num += (w[k] || 0) * c.v; den += w[k] || 0; }
  o.score = den ? Math.round((num / den) * 1000) / 10 : 0;
  o.components = Object.fromEntries(Object.entries(comps).map(([k, c]) => [k, { value: Math.round(c.v * 100) / 100, weight: Math.round((w[k] || 0) * 10) / 10, notes: c.notes || [] }]));
  o.harmonyType = comps.harmony.type;
  o.warmth = comps.weather.warmth;
  return o.score;
}

function weatherFit(o, ctx) {
  const { rules, weather } = ctx, wr = rules.weather;
  const notes = [];
  const fit = (t, [lo, hi]) => (t < lo ? clamp01(1 - (lo - t) / 3) : t > hi ? clamp01(1 - (t - hi) / 2.5) : 1);
  const total = sumWarmth(o, ctx);
  let v;
  const warmth = { total, target: ctx.band.target, feels: Math.round(ctx.worst) };
  if (ctx.innerBand) {
    const inner = sumWarmth(o, ctx, ['outer', 'scarf', 'hat']);
    warmth.inner = inner; warmth.innerTarget = ctx.innerBand.target;
    v = (fit(inner, ctx.innerBand.target) + fit(total, ctx.band.target)) / 2;
  } else v = fit(total, ctx.band.target);
  const get = (s) => (o.slots[s] ? ctx.byId.get(o.slots[s].itemId) : null);
  const outer = get('outer'), shoes = get('shoes'), hat = get('hat'), top = get('top');
  if (ctx.swing >= wr.swingCarry && !outer && !o.slots.mid) { v -= 0.15; notes.push('no layer for the evening drop'); }
  if (ctx.swing >= wr.swingCarryRequired && !outer) v -= 0.3;
  if (ctx.rainLevel >= 1) {
    if (outer && !outer.weather.rainOK) { v -= 0.1; notes.push('outer layer is not rain-proof'); }
    if (shoes?.weather.avoidRain) { v -= 0.2; notes.push(shoes.name + ' dislike rain'); }
  }
  if (ctx.heavyRain && shoes && !ctx.tags.get(shoes.id).has('boot') && !ctx.tags.get(shoes.id).has('leather-shoe')) v -= 0.1;
  if (ctx.windy && outer && !outer.weather.windOK) { v -= 0.1; notes.push('outer layer not windproof'); }
  if (outer && o.slots.outer.role === 'worn' && ctx.tags.get(outer.id).has('utility') && !ctx.rainLevel && !ctx.windy) v -= 0.2;
  if (ctx.uv >= wr.uvLongSleeve && ctx.outdoor && top?.sleeves === 'short') v -= 0.05;
  if (weather.maxFeels >= 24 && top?.weather.breathable) v += 0.05;
  return { v: clamp01(v), warmth, notes };
}

const named = (it) => it.colours.primary.name.replace(/-/g, ' ');
export function classifyHarmony(cols, h) {
  if (!cols.length) return 'neutral-only';
  if (cols.length === 1) return 'single';
  let maxD = 0;
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) maxD = Math.max(maxD, hueDiff(cols[i].h, cols[j].h));
  const Ls = cols.map((c) => c.L);
  if (maxD <= h.tonalHue) return Math.max(...Ls) - Math.min(...Ls) >= h.tonalDeltaL ? 'tonal' : 'analogous';
  if (maxD <= h.analogousMax) return 'analogous';
  const muted = cols.filter((c) => c.C < h.mutedChroma || c.L < h.darkL).length;
  if (cols.length === 2) {
    if (maxD >= h.complementary[0]) return muted ? 'complementary' : 'complementary-bright';
    if (maxD >= h.triadic[0] && maxD <= h.triadic[1]) return muted >= 1 ? 'triadic-muted' : 'triadic';
    if (maxD >= h.clash[0] && maxD <= h.clash[1] && Math.min(...cols.map((c) => c.C)) >= h.highChroma) return 'clash';
    return 'other';
  }
  // 3+: split-complementary if one hue sits ~180° from the midpoint of two neighbours
  const hs = cols.map((c) => c.h);
  for (let i = 0; i < hs.length; i++) {
    const others = hs.filter((_, j) => j !== i);
    if (others.every((x) => { const d = hueDiff(hs[i], x); return d >= h.split[0] && d <= 215; })) return 'split';
  }
  const tri = hs.every((x, i) => hs.every((y, j) => i === j || (hueDiff(x, y) >= h.triadic[0] && hueDiff(x, y) <= h.triadic[1])));
  if (tri) return muted >= 2 ? 'triadic-muted' : 'triadic';
  return Math.min(...cols.map((c) => c.C)) >= h.highChroma ? 'clash' : 'other';
}
const HSCORE = { 'neutral-only': 'neutralOnly', single: 'singleColour', tonal: 'tonal', analogous: 'analogous', complementary: 'complementaryMuted', 'complementary-bright': 'complementaryBright', split: 'split', 'triadic-muted': 'triadicMuted', triadic: 'triadic', clash: 'clash', other: 'other' };
export const HARMONY_LABEL = { 'neutral-only': 'all neutrals', single: 'one colour on neutrals', tonal: 'tonal', analogous: 'analogous', complementary: 'complementary', 'complementary-bright': 'complementary (both bright)', split: 'split-complementary', 'triadic-muted': 'triadic (muted)', triadic: 'triadic', clash: 'clash', other: 'mixed' };

function harmony(o, ctx) {
  const h = ctx.rules.harmony, notes = [];
  const items = VISIBLE.filter((s) => o.slots[s]).map((s) => ctx.byId.get(o.slots[s].itemId));
  const nonNeutral = items.filter((i) => !h.neutrals.includes(i.colours.primary.name));
  const cols = nonNeutral.map((i) => i.colours.primary);
  const type = classifyHarmony(cols, h);
  let v = h.scores[HSCORE[type]];
  if (type === 'neutral-only') {
    const Ls = items.map((i) => i.colours.primary.L);
    if (Math.max(...Ls) - Math.min(...Ls) < h.valueContrast) v = h.scores.neutralFlat;
  }
  const distinct = new Set(nonNeutral.map((i) => i.colours.primary.name)).size;
  if (distinct === 3) v -= 0.15; else if (distinct >= 4) v -= 0.4;
  if (nonNeutral.filter((i) => i.colours.primary.C >= h.highChroma).length > 1) { v -= 0.2; notes.push('more than one statement colour'); }
  const get = (s) => (o.slots[s] ? ctx.byId.get(o.slots[s].itemId) : null);
  const top = get('mid') || get('top'), bottom = get('bottom');
  if (top && bottom && type !== 'tonal') {
    const dL = top.colours.primary.L - bottom.colours.primary.L;
    if (Math.abs(dL) < h.valueContrast) { v -= 0.15; notes.push('top and bottoms are similar lightness'); }
    else if (dL > 0) v += 0.05; // light top, dark bottom
  }
  // Medium contrast: avoid black + optic white near the face.
  const face = ['top', 'mid', 'outer'].map(get).filter(Boolean).map((i) => i.colours.primary.name);
  if (ctx.profile.contrast !== 'high' && face.includes('black') && face.includes('white')) { v -= 0.1; notes.push('black + optic white near the face'); }
  // Leather & metal (§7.6)
  const belt = get('belt'), shoes = get('shoes'), watch = get('watch');
  const fam = (l) => ctx.rules.leatherFamilies[l];
  if (belt && shoes && fam(belt.leather) && fam(shoes.leather)) {
    if (fam(belt.leather) !== fam(shoes.leather) && ctx.occ.formality[0] >= 3 && !ctx.tags.get(shoes.id).has('sneaker')) { v -= 0.3; notes.push('belt and shoes are different leathers'); }
    else if (belt.leather !== shoes.leather) v -= 0.03;
  }
  const metals = [belt, watch, ...JEWELLERY.map(get)].filter((i) => i && i.metal && i.metal !== 'none').map((i) => i.metal);
  if (new Set(metals).size > 1) { v -= 0.05; notes.push('mixed metals'); }
  if (watch && shoes && fam(watch.leather) && fam(shoes.leather) && fam(watch.leather) !== fam(shoes.leather) && ctx.occ.formality[0] >= 3) v -= 0.05;
  // Overall lightness: light ↔ dark slider (0 lightest), occasion mood and season (§7.6).
  const slider = ctx.profile.sliders?.lightDark ?? 35;
  let desired = 80 - slider * 0.5;
  if (ctx.occ.paletteMood === 'darker') desired -= 12;
  if ([12, 1, 2].includes(ctx.month)) desired += 5; else if ([6, 7, 8].includes(ctx.month)) desired -= 5;
  const main = ['top', 'mid', 'outer', 'bottom'].map(get).filter(Boolean);
  const meanL = main.reduce((s, i) => s + i.colours.primary.L, 0) / (main.length || 1);
  v -= Math.min(0.2, Math.abs(meanL - desired) / 100);
  const pair = nonNeutral.slice(0, 2).map(named).join(' + ');
  return { v: clamp01(v), type, notes, pair };
}

function paletteScore(o, ctx) {
  const notes = [];
  let num = 0, den = 0;
  for (const [s, e] of Object.entries(o.slots)) {
    const it = ctx.byId.get(e.itemId);
    const near = ctx.rules.slots.nearFace.includes(s), away = ctx.rules.slots.awayFromFace.includes(s);
    if (!near && !away) continue;
    const w = near ? 2 : 0.5;
    const p = palettePoints(it, ctx);
    num += w * p; den += w;
    if (near && p >= 1) notes.push(named(it) + ' is one of your best colours');
    if (near && p < 0) notes.push(named(it) + ' is a "care near face" colour');
  }
  return { v: den ? clamp01((num / den + 1) / 2) : 0.5, notes };
}

function formalityScore(o, ctx) {
  const shift = ctx.model.fshift[ctx.occ.id] || 0;
  const lo = ctx.occ.formality[0] + shift, hi = ctx.occ.formality[1] + shift;
  const items = ['top', 'mid', 'outer', 'bottom', 'shoes', 'tie'].filter((s) => o.slots[s]).map((s) => ctx.byId.get(o.slots[s].itemId));
  const covered = o.slots.outer?.role === 'worn';
  let v = 0;
  const mids = [];
  for (const it of items) {
    const fmax = it.backDetail === 'print' && !covered ? Math.min(2, it.formality[1]) : it.formality[1];
    const d = Math.max(0, lo - fmax, it.formality[0] - hi);
    v += clamp01(1 - d / 2);
    mids.push((it.formality[0] + fmax) / 2);
  }
  v /= items.length || 1;
  if (mids.length && Math.max(...mids) - Math.min(...mids) > 2.5) v -= 0.3;
  if (ctx.occ.preferColours) v += 0.2 * items.filter((i) => ctx.occ.preferColours.includes(i.colours.primary.name)).length / (items.length || 1) - 0.1;
  return { v: clamp01(v), notes: [] };
}

function patternScore(o, ctx) {
  const items = VISIBLE.filter((s) => o.slots[s]).map((s) => ctx.byId.get(o.slots[s].itemId));
  const pat = items.filter((i) => ctx.tags.get(i.id).has('patterned') || ctx.tags.get(i.id).has('bold-pattern'));
  const bold = items.filter((i) => isBold(i, ctx.data));
  let v = 0.9;
  const notes = [];
  if (bold.length > 1) { v = 0.2; notes.push('two bold patterns'); }
  else if (pat.length >= 2) {
    const [a, b] = pat;
    if (a.pattern === b.pattern && a.patternScale === b.patternScale) { v = 0.1; notes.push('same pattern, same scale'); }
    else {
      const share = ['primary', 'secondary', 'accent'].some((k) => a.colours[k] && ['primary', 'secondary', 'accent'].some((j) => b.colours[j]?.name === a.colours[k].name));
      v = a.pattern !== b.pattern && a.patternScale !== b.patternScale && share ? 0.8 : 0.5;
    }
  }
  const top = o.slots.top && ctx.byId.get(o.slots.top.itemId), tie = o.slots.tie && ctx.byId.get(o.slots.tie.itemId);
  if (top && tie && top.pattern !== 'solid' && top.pattern !== 'texture' && tie.pattern !== 'solid' && tie.pattern !== 'texture') v -= 0.3;
  if (ctx.weather.minFeels < 14) {
    const tex = new Set(items.map((i) => i.material).filter((m) => ctx.rules.textureMaterials.includes(m)));
    if (tex.size >= 2) { v += 0.1; notes.push('good texture mix'); }
  }
  return { v: clamp01(v), notes };
}

function varietyScore(o, ctx) {
  const vr = ctx.rules.variety, now = ctx.date.getTime();
  let v = 1;
  const limit = { top: vr.topDays, mid: vr.topDays, bottom: vr.bottomDays, shoes: vr.shoesDays };
  for (const [s, days] of Object.entries(limit)) {
    const it = o.slots[s] && ctx.byId.get(o.slots[s].itemId);
    if (it?.lastWorn && now - it.lastWorn < days * day) v -= 0.25;
    if (it?.favourite && it.timesWorn < 3) v += 0.05;
  }
  const sig = MAIN.filter((s) => o.slots[s]).map((s) => o.slots[s].itemId).sort().join(',');
  if (ctx.lastWornOutfits.includes(sig)) v -= 0.5;
  return { v: clamp01(v), notes: [] };
}

function preferenceScore(o, ctx) {
  const ks = outfitKeys(o, ctx).filter((k) => ctx.model.R.has(k));
  if (!ks.length) return { v: 0.5, notes: [] };
  return { v: ks.reduce((s, k) => s + sigmoid(ctx.model.R.get(k)), 0) / ks.length, notes: [] };
}

function comfortScore(o, ctx) {
  const items = MAIN.filter((s) => o.slots[s]).map((s) => ctx.byId.get(o.slots[s].itemId));
  let v = items.reduce((s, i) => s + (i.comfort?.score ?? 3) / 5, 0) / (items.length || 1);
  for (const i of items) v -= 0.05 * (i.comfort?.tags || []).filter((t) => t !== 'easy').length;
  return { v: clamp01(v), notes: [] };
}

function styleScore(o, ctx) {
  let pts = 0;
  const notes = [];
  const ids = Object.values(o.slots).map((e) => e.itemId);
  const bonuses = [...(ctx.occ.prefer || []), ...ctx.mods.itemBonuses];
  for (const e of Object.values(o.slots)) {
    const t = new Set([...ctx.tags.get(e.itemId), ...(e.vtags || []).map((x) => 'v:' + x)]);
    for (const b of bonuses) if (b.match !== 'never-paired' && matches(t, b.match)) pts += b.points;
    if (ctx.settings.trendBonus !== false && ctx.rules.trendTags.some((x) => t.has(x))) pts += 0.3;
  }
  const nb = ctx.mods.itemBonuses.find((b) => b.match === 'never-paired');
  if (nb) {
    const main = MAIN.filter((s) => o.slots[s]).map((s) => o.slots[s].itemId);
    let n = 0, fresh = 0;
    for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) { n++; if (!ctx.wornPairs.has(pairKey(main[i], main[j]))) fresh++; }
    pts += nb.points * (n ? fresh / n : 0) * 2;
  }
  // Melbourne baseline: darker tonal palette, weighted by the light ↔ dark slider (§7.9).
  const k = (ctx.profile.sliders?.lightDark ?? 35) / 100;
  pts += k * ids.filter((id) => ctx.rules.melbourneBaseline.includes(ctx.byId.get(id).colours.primary.name)).length * 0.3;
  return { v: clamp01(0.5 + 0.08 * pts), notes };
}

// ---------------- Validity, explanations ----------------
function validate(o, ctx) {
  const problems = [];
  for (const s of ['top', 'bottom', 'shoes']) if (!o.slots[s] && !(s === 'bottom' && isDress(o, ctx))) problems.push('no ' + s);
  for (const s of ctx.forced) if (ctx.pools[s]?.length && !o.slots[s]) problems.push('no ' + s);
  for (const g of ctx.occ.require || []) {
    if (!Object.values(o.slots).some((e) => g.some((x) => matches(ctx.tags.get(e.itemId), x)))) problems.push('needs ' + g.join(' or '));
  }
  const ids = Object.values(o.slots).map((e) => e.itemId);
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (ctx.model.neverPairs.has(pairKey(ids[i], ids[j]))) problems.push('never-pair');
  const outer = o.slots.outer && ctx.byId.get(o.slots.outer.itemId);
  if (outer?.linkedId && o.slots.bottom?.itemId !== outer.linkedId) problems.push('suit split');
  return problems;
}

function explain(o, ctx) {
  const reasons = [], warnings = [], bring = [];
  const c = o.components, w = o.warmth, wr = ctx.rules.weather;
  const hc = harmony(o, ctx);
  reasons.push(hc.pair ? `${hc.pair} = ${HARMONY_LABEL[o.harmonyType]}` : `Colours: ${HARMONY_LABEL[o.harmonyType]}`);
  reasons.push(`Warmth ${w.total} fits ${w.feels}°C feels-like (target ${w.target[0]}–${w.target[1]})` + (w.inner !== undefined ? ` · indoors ${w.inner} (target ${w.innerTarget.join('–')})` : ''));
  const f = ctx.occ.formality;
  reasons.push(`Formality ${f[0] === f[1] ? f[0] : f.join('–')} OK for ${ctx.occ.label}`);
  reasons.push(...c.palette.notes.slice(0, 2));
  if (ctx.model.count < 10) reasons.push('Still learning your taste');
  for (const k of ['weather', 'harmony', 'pattern']) warnings.push(...c[k].notes.filter((n) => !/good/.test(n)));
  const W = ctx.weather;
  if (ctx.rainLevel) {
    const when = W.rainFrom != null ? ` from ${W.rainFrom % 12 || 12}${W.rainFrom >= 12 ? 'pm' : 'am'}` : '';
    const outer = o.slots.outer && ctx.byId.get(o.slots.outer.itemId);
    if (outer?.weather.rainOK) warnings.push(`Rain ${W.maxRain}%${when} — ${o.slots.outer.role === 'carry' ? 'bring' : 'wear'} the ${outer.name.toLowerCase()}`);
    else { warnings.push(`Rain ${W.maxRain}%${when} — take an umbrella`); bring.push({ label: 'Umbrella', icon: '☂️' }); }
  }
  if (o.slots.outer?.role === 'carry') bring.push({ label: 'Carry ' + ctx.byId.get(o.slots.outer.itemId).name, icon: '🧥', itemId: o.slots.outer.itemId });
  else if (ctx.swing >= wr.swingCarry && !o.slots.outer && !o.slots.mid) warnings.push(`Feels-like drops ${Math.round(ctx.swing)}°C over the day — consider a layer`);
  if (ctx.swing >= wr.swingCarryRequired && !(ctx.pools.outer || []).length) warnings.push('Big temperature swing and no outer layer available');
  for (const s of ['sunglasses', 'hat']) if (o.slots[s]?.role === 'bring') bring.push({ label: ctx.byId.get(o.slots[s].itemId).name, icon: s === 'hat' ? '👒' : '🕶️', itemId: o.slots[s].itemId });
  if (ctx.uv >= wr.uvSun && !ctx.mods.indoor) {
    if (!o.slots.sunglasses) bring.push({ label: 'Sunglasses', icon: '🕶️' });
    bring.push({ label: 'Sunscreen', icon: '🧴' });
    if (ctx.uv >= wr.uvHat && ctx.outdoor && !o.slots.hat) bring.push({ label: 'Wide-brim or bucket hat', icon: '👒' });
  }
  if (ctx.windy) warnings.push(`Gusts to ${Math.round(W.maxGust)} km/h`);
  if (o.relaxed?.length) warnings.push('Relaxed to find an outfit: ' + o.relaxed.join(', '));
  const iron = MAIN.filter((s) => o.slots[s]).map((s) => ctx.byId.get(o.slots[s].itemId)).filter((i) => i.needsIroning);
  o.prepTime = iron.length ? `~${2 + iron.length * 4} min: iron ${iron.map((i) => i.name.toLowerCase()).join(', ')}` : null;
  o.reasons = reasons.filter(Boolean);
  o.warnings = [...new Set(warnings)];
  o.bring = bring;
  o.applied = ctx.mods.applied;
  const bt = o.slots.bottom && ctx.tags.get(o.slots.bottom.itemId);
  o.tip = isDress(o, ctx) || bt?.has('skirt') ? null : bt?.has('tailored') ? 'Socks: match your trousers' : 'Socks: no-show or anything goes';
  return o;
}

// ---------------- Public API ----------------
function evaluate(o, ctx) {
  scoreOutfit(o, ctx);
  o.problems = validate(o, ctx);
  return o;
}

// Generate: best outfit + 2 alternates. `locked` = {slot: {itemId, override?}}. Applies §7.11 relaxation.
// Dress or separates is decided up front, in proportion to how many of each fit the occasion:
// left to scoring, a one-piece outfit nearly always wins on harmony (fewer colours).
export function generate(ctx, opts = {}) {
  const tops = ctx.pools.top || [];
  const nDress = tops.filter((i) => ctx.tags.get(i.id).has('dress')).length;
  if (nDress && nDress < tops.length && !opts.locked?.top && !opts.locked?.bottom) {
    ctx.mode = ctx.rng() < nDress / tops.length ? 'dress' : 'separates';
    try { const r = generateWith(ctx, opts); if (!r.partial) return r; } finally { ctx.mode = null; }
  }
  return generateWith(ctx, opts);
}

function generateWith(ctx, { locked = {}, count } = {}) {
  const n = count || ctx.rules.candidates;
  const relaxSteps = ['ignored variety', 'ignored palette & trends', 'relaxed pattern rules', 'widened formality ±1'];
  for (ctx.relax = 0; ctx.relax <= 4; ctx.relax++) {
    if (ctx.relax === 4) preparePools(ctx);
    const cands = [];
    for (let i = 0; i < n; i++) cands.push(evaluate(buildOne(ctx, locked), ctx));
    const valid = cands.filter((o) => !o.problems.length).sort((a, b) => b.score - a.score);
    const good = valid.filter((o) => o.score >= ctx.rules.minAcceptableScore);
    if (good.length || (ctx.relax === 4 && valid.length)) {
      const pool = good.length ? good : valid;
      const best = ctx.dial > 0 ? sample(pool.slice(0, 3), (o) => o.score / 100, ctx, 3) : pool[0];
      best.relaxed = relaxSteps.slice(0, ctx.relax);
      const sig = (o) => MAIN.map((s) => o.slots[s]?.itemId || '').join(',');
      const alts = [];
      for (const o of pool) if (o !== best && sig(o) !== sig(best) && !alts.some((a) => sig(a) === sig(o)) && alts.length < 2) alts.push(explain(o, ctx));
      best.alternates = alts;
      const r = explain(best, ctx);
      ctx.relax = Math.min(ctx.relax, 4);
      return r;
    }
    if (ctx.relax === 4) {
      // §7.11 step 5: best partial outfit + "Missing" banner. Hard filters are never relaxed.
      const best = cands.sort((a, b) => b.score - a.score)[0];
      best.partial = true;
      best.relaxed = relaxSteps;
      best.missing = ctx.missing.length ? ctx.missing.map((m) => m.text) : best.problems.map((p) => 'Missing: ' + p);
      best.alternates = [];
      return explain(best, ctx);
    }
  }
}

// Reroll one slot (§7.10): best alternatives given the other pieces shown, sampled from the top 3,
// skipping items already shown in this slot this session. Locked slots never change.
export function rerollSlot(ctx, outfit, slot, seen = new Set()) {
  if (outfit.slots[slot]?.locked) return outfit;
  const base = { id: outfit.id, slots: Object.fromEntries(Object.entries(outfit.slots).map(([k, v]) => [k, { ...v }])) };
  const cur = base.slots[slot];
  delete base.slots[slot];
  const opts = [];
  for (const it of candidatePool(slot, base, ctx)) opts.push({ itemId: it.id });
  if (slot === 'outer' && base.slots.bottom && !base.slots.bottom.locked) {
    // allow switching into a suit: the reroll may bring the suit trousers along
    for (const it of ctx.pools.outer || []) if (it.linkedId && it.linkedId !== base.slots.bottom.itemId && ctx.pools.bottom?.some((b) => b.id === it.linkedId)) opts.push({ itemId: it.id, bringBottom: it.linkedId });
  }
  if (slot === 'top' && base.slots.bottom && !base.slots.bottom.locked)
    for (const it of ctx.pools.top || []) if (ctx.tags.get(it.id).has('dress')) opts.push({ itemId: it.id, dropBottom: true });
  // variant alternatives for the current item (e.g. sleeves down ↔ rolled)
  if (cur) {
    const it = ctx.byId.get(cur.itemId);
    if (slot === 'top' && it.sleeves === 'long' && ctx.tags.get(it.id).has('shirt') && !ctx.occ.forceVariants?.sleeves)
      for (const s of ['down', 'master-roll', 'forearm-roll']) if (s !== cur.variant?.sleeves) opts.push({ itemId: it.id, override: { sleeves: s } });
    if (slot === 'bottom' && (it.category === 'jeans' || it.category === 'chinos')) opts.push({ itemId: it.id, override: { cuff: cur.variant?.cuff === 'cuffed' ? 'full' : 'cuffed' } });
  }
  const key = (e) => e.itemId + (e.override ? JSON.stringify(e.override) : '');
  let fresh = opts.filter((e) => !seen.has(key(e)) && key(e) !== (cur ? key(cur) : ''));
  if (!fresh.length) { seen.clear(); fresh = opts.filter((e) => key(e) !== (cur ? key(cur) : '')); }
  if (!fresh.length) return outfit;
  const scored = fresh.map((e) => {
    const o = { id: base.id, slots: Object.fromEntries(Object.entries(base.slots).map(([k, v]) => [k, { ...v }])) };
    o.slots[slot] = { itemId: e.itemId, override: e.override, keep: !MAIN.includes(slot) };
    if (e.bringBottom) o.slots.bottom = { itemId: e.bringBottom };
    if (e.dropBottom) delete o.slots.bottom;
    // a linked suit jacket can't stay with new trousers: drop it (unless locked, then this option is invalid)
    if (slot === 'bottom' && o.slots.outer) {
      const j = ctx.byId.get(o.slots.outer.itemId);
      if (j.linkedId && j.linkedId !== e.itemId) { if (o.slots.outer.locked) return null; delete o.slots.outer; }
    }
    finalise(o, ctx);
    evaluate(o, ctx);
    return o.problems.length ? null : o;
  }).filter(Boolean).sort((a, b) => b.score - a.score);
  if (!scored.length) return outfit;
  const top = scored.slice(0, 3);
  const T = 3 + 10 * ctx.dial;
  const w = top.map((o) => Math.exp((o.score - top[0].score) / T));
  let r = ctx.rng() * w.reduce((a, b) => a + b, 0), chosen = top[0];
  for (let i = 0; i < top.length; i++) { r -= w[i]; if (r <= 0) { chosen = top[i]; break; } }
  seen.add(key(chosen.slots[slot]));
  chosen.alternates = outfit.alternates;
  chosen.relaxed = outfit.relaxed;
  return explain(chosen, ctx);
}

// Reroll all: regenerate every unlocked slot (§7.10).
export function rerollAll(ctx, outfit) {
  const locked = Object.fromEntries(Object.entries(outfit.slots).filter(([, e]) => e.locked).map(([s, e]) => [s, { itemId: e.itemId, override: e.override }]));
  return generate(ctx, { locked });
}

// Re-score an outfit after a manual change (specific replacement, variant change, lock toggle).
export function refresh(ctx, outfit) {
  finalise(outfit, ctx);
  evaluate(outfit, ctx);
  return explain(outfit, ctx);
}

// Onboarding duels (§7.13): two outfits that differ in one slot, so that factor gets the credit.
export function makeDuel(ctx) {
  const a = generate(ctx, { count: 20 });
  const slots = MAIN.filter((s) => a.slots[s]);
  for (let tries = 0; tries < 6; tries++) {
    const s = slots[Math.floor(ctx.rng() * slots.length)];
    const b = rerollSlot(ctx, a, s, new Set());
    if (b !== a && b.slots[s]?.itemId !== a.slots[s]?.itemId) return { a, b, slot: s };
  }
  return null;
}
export function duelKeys(winner, loser, ctx) {
  const kw = new Set(outfitKeys(winner, ctx)), kl = new Set(outfitKeys(loser, ctx));
  return { win: [...kw].filter((k) => !kl.has(k)), lose: [...kl].filter((k) => !kw.has(k)) };
}

// Plain record for the `outfits` store (§9).
export const toRecord = (o, occasion) => ({
  id: o.id, items: Object.entries(o.slots).map(([slot, e]) => ({ itemId: e.itemId, slot, variantId: Object.values(e.variant || {}).join('|') })),
  occasion, createdAt: Date.now(), source: 'generated', score: o.score, components: o.components, saved: false, rating: null, tags: [],
});
