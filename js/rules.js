// Rule helpers: item defaults & tags, occasion/dress-code resolution (§6.2, §7.5),
// modifier combination (§7.12), temperature bands (§7.3), Melbourne event dates (§6.3).
import { colourFromName } from './colour.js';

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// Build a full item from partial fields + category defaults (§5.2, §7.2). Used by Add, demo and tests.
export function makeItem(fields, data) {
  const cat = data.rules.categories[fields.category];
  if (!cat) throw new Error('Unknown category ' + fields.category);
  const sw = data.swatches.swatches;
  const colour = (c) => (c && typeof c === 'string' ? colourFromName(c, sw) : c);
  const material = fields.material || 'cotton';
  const weight = fields.weight || 'mid';
  const heavyBonus = weight === 'heavy' && ['top', 'mid', 'bottom'].includes(cat.slot) ? data.rules.warmthBonusHeavy : 0;
  const now = Date.now();
  return {
    id: fields.id || uid(),
    status: fields.status || 'ready',
    availability: fields.availability || 'clean',
    slot: cat.slot,
    category: fields.category,
    name: fields.name || `${(fields.colour?.name || fields.colour || '').replace(/-/g, ' ')} ${cat.label}`.trim(),
    colours: {
      primary: colour(fields.colours?.primary || fields.colour || 'mid-grey'),
      ...(fields.colours?.secondary || fields.secondary ? { secondary: colour(fields.colours?.secondary || fields.secondary) } : {}),
      ...(fields.colours?.accent || fields.accent ? { accent: colour(fields.colours?.accent || fields.accent) } : {}),
    },
    pattern: fields.pattern || 'solid',
    patternScale: fields.patternScale || 'small',
    backDetail: fields.backDetail || 'none',
    material, weight,
    warmth: fields.warmth ?? Math.min(5, cat.warmth + heavyBonus),
    weather: {
      rainOK: fields.rainOK ?? !!cat.rainOK,
      windOK: fields.windOK ?? !!cat.windOK,
      avoidRain: fields.avoidRain ?? (material === 'suede' || (material === 'canvas' && cat.slot === 'shoes')),
      breathable: fields.breathable ?? ['linen', 'cotton'].includes(material),
    },
    formality: fields.formality || [...cat.formality],
    seasons: fields.seasons || [],
    fit: fields.fit || 'regular',
    untuckedDesign: fields.untuckedDesign ?? !!cat.untucked,
    sleeves: fields.sleeves || cat.sleeves || null,
    tailored: fields.tailored ?? false,
    unstructured: fields.unstructured ?? false,
    leather: fields.leather || (material === 'leather' || material === 'suede' ? 'dark-brown' : 'none'),
    metal: fields.metal || 'none',
    needsIroning: fields.needsIroning ?? (!!cat.ironing || data.rules.ironingMaterials.includes(material)),
    comfort: { tags: fields.comfortTags || fields.comfort?.tags || [], score: typeof fields.comfort === 'number' ? fields.comfort : fields.comfort?.score ?? 3 },
    linkedId: fields.linkedId || null,
    customVariants: fields.customVariants || [],
    variantPhotos: fields.variantPhotos || {},
    favourite: !!fields.favourite,
    rating: fields.rating || 0,
    price: fields.price ?? null,
    source: fields.source || 'photo',
    demo: !!fields.demo,
    notes: fields.notes || '',
    brand: fields.brand || '',
    product: fields.product || '',
    photos: fields.photos || { front: null, frontThumb: null, back: null, backThumb: null, details: [] },
    lastWorn: fields.lastWorn || null,
    timesWorn: fields.timesWorn || 0,
    createdAt: fields.createdAt || now,
    updatedAt: now,
  };
}

// Category from a product name ("Uniqlo Oxford slim-fit shirt" → oxford-shirt). Longest keyword wins; null if none.
// Categories offered for a wardrobe ('men' | 'women'); unmarked categories are for everyone.
export const categoryShown = (cat, audience) => !cat?.for || cat.for === audience;

export function guessCategory(text, data, audience) {
  const norm = (x) => ' ' + x.toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim() + ' ';
  const t = norm(text || '');
  let best = null, len = 0;
  for (const [cat, words] of Object.entries(data.rules.categoryKeywords || {})) {
    if (!Array.isArray(words) || !data.rules.categories[cat] || (audience && !categoryShown(data.rules.categories[cat], audience))) continue;
    for (const w of words) {
      const p = norm(w).trim();
      if (p.length > len && new RegExp(`\\b${p}(e?s)?\\b`).test(t)) { best = cat; len = p.length; }
    }
  }
  return best;
}

// Tags used by all rule matching. Category tags + derived facts, e.g. 'cat:jeans', 'mat:suede', 'col:navy'.
export function itemTags(item, data) {
  const cat = data.rules.categories[item.category] || { tags: [] };
  const h = data.rules.harmony;
  const t = new Set(cat.tags);
  t.add('cat:' + item.category); t.add('slot:' + item.slot); t.add('mat:' + item.material); t.add('pat:' + item.pattern);
  for (const k of ['primary', 'secondary', 'accent']) if (item.colours[k]) t.add('col:' + item.colours[k].name);
  if (item.material === 'denim') t.add('denim');
  const p = item.colours.primary;
  if (h.neutrals.includes(p.name)) t.add('neutral');
  else if (p.C >= h.highChroma) t.add('statement');
  if (item.pattern !== 'solid' && item.pattern !== 'texture') t.add('patterned');
  if (isBold(item, data)) t.add('bold-pattern');
  if (item.needsIroning) t.add('needs-ironing');
  if (item.formality[1] >= 3) t.add('smart');
  if (item.formality[0] <= 2) t.add('casual');
  if (item.sleeves === 'long') t.add('long-sleeve');
  if (item.sleeves === 'short') t.add('short-sleeve');
  if (item.weather.rainOK) t.add('rain-ok');
  if (item.weather.windOK) t.add('wind-ok');
  if (item.weather.avoidRain) t.add('avoid-rain');
  if (item.untuckedDesign) t.add('untucked-design');
  if (item.tailored) t.add('tailored');
  if (item.leather && item.leather !== 'none') { t.add('leather:' + item.leather); if (item.slot === 'shoes') t.add('leather-shoe'); }
  if (item.material === 'leather' && item.slot === 'shoes') t.add('leather-shoe');
  if (item.comfort.tags.includes('easy') || item.comfort.score >= 4) t.add('comfort-easy');
  if (item.favourite) t.add('fav');
  return t;
}

export function isBold(item, data) {
  return data.rules.boldPatterns.includes(item.pattern) || item.backDetail === 'print' ||
    (item.pattern !== 'solid' && item.pattern !== 'texture' && item.patternScale === 'large');
}

// m is a tag or an all-of array of tags.
export const matches = (tags, m) => (Array.isArray(m) ? m.every((x) => tags.has(x)) : tags.has(m));

// Occasion + dress code + season → one flat rule set (§7.5).
export function resolveOccasion(data, occasionId, code, date = new Date(), audience = 'men') {
  const occ = data.occasions.occasions.find((o) => o.id === occasionId) || data.occasions.occasions.find((o) => o.id === 'casual');
  const out = { ...occ, require: [...(occ.require || [])], ban: [...(occ.ban || [])], prefer: [...(occ.prefer || [])], slotOnly: { ...(occ.slotOnly || {}) }, label: occ.name };
  let c = occ.codes ? occ.codes[code || occ.defaultCode] : null;
  if (c) {
    const month = date.getMonth() + 1;
    const season = (c.seasonal || []).find((s) => s.months.includes(month));
    if (season) c = { ...c, ...season };
    Object.assign(out, {
      formality: c.formality || out.formality,
      require: c.require ? [...c.require] : out.require,
      ban: [...out.ban, ...(c.ban || [])],
      prefer: [...out.prefer, ...(c.prefer || [])],
      slotOnly: { ...out.slotOnly, ...(c.slotOnly || {}) },
      onlyColours: c.onlyColours || out.onlyColours,
      preferColours: c.preferColours || out.preferColours,
      forceVariants: c.forceVariants || out.forceVariants,
      code: code || occ.defaultCode,
      label: `${occ.name} — ${c.label}`,
    });
  }
  // Women's wardrobe: occasion- then code-level changes (require/slotOnly/forceVariants replace, ban adds).
  if (audience === 'women') for (const w of [occ.women, c?.women]) {
    if (!w) continue;
    if (w.require) out.require = [...w.require];
    if (w.slotOnly) out.slotOnly = { ...w.slotOnly };
    if (w.forceVariants) out.forceVariants = Object.keys(w.forceVariants).length ? w.forceVariants : undefined;
    if (w.ban) out.ban = [...out.ban, ...w.ban];
  }
  out.outdoor = !!out.outdoor;
  return out;
}

// Modifier framework (§7.12): sum, clamp per modifier, clamp totals, re-normalise later in scoring.
export function combineModifiers({ data, active = [], dial = 0, tempOffsetC = 0, occasion, signalCount = 0, trendBonus = true }) {
  const rules = data.rules;
  const weights = { ...rules.weights };
  weights.preference = 5 + Math.min(10, signalCount / 5); // §7.13
  if (!trendBonus) weights.style = 0;
  const applied = [];
  let band = tempOffsetC;
  const hardBans = [], itemBonuses = [], skipOptional = new Set();
  let indoor = false, outdoor = false;
  const add = (label, deltas, scale = 1, max = 15) => {
    const changes = [];
    for (const [k, v] of Object.entries(deltas || {})) {
      const d = Math.max(-max, Math.min(max, v * scale));
      if (!d) continue;
      weights[k] = (weights[k] || 0) + d;
      changes.push(`${k} ${d > 0 ? '+' : ''}${Math.round(d)}`);
    }
    return changes;
  };
  if (occasion?.weightDeltas) {
    const ch = add(occasion.name, occasion.weightDeltas);
    if (ch.length) applied.push({ id: 'occasion', label: occasion.name, changes: ch });
  }
  if (tempOffsetC) applied.push({ id: 'offset', label: 'Your temperature offset', changes: [`${tempOffsetC > 0 ? '+' : ''}${tempOffsetC}°C you-adjustment`] });
  const defs = data.modifiers.modifiers;
  const ids = [...active];
  if (dial > 0) ids.push('surprise');
  for (const id of ids) {
    const m = defs.find((d) => d.id === id);
    if (!m) continue;
    const scale = m.scaledByDial ? dial : 1;
    const lim = m.limits || {};
    const changes = add(m.label, m.weightDeltas, scale, lim.maxWeightDelta ?? 15);
    if (m.bandOffsetC) {
      const b = Math.max(-(lim.maxBandOffsetC ?? 6), Math.min(lim.maxBandOffsetC ?? 6, m.bandOffsetC));
      band += b; changes.push(`feels-like ${b > 0 ? '+' : ''}${b}°C`);
    }
    for (const f of m.hardFilters || []) { hardBans.push(f); changes.push('excludes ' + f); }
    for (const b of m.itemBonuses || []) itemBonuses.push({ ...b, points: b.points * scale });
    if (m.itemBonuses?.length) changes.push('favours ' + m.itemBonuses.filter((b) => b.points > 0).map((b) => b.match).join(', '));
    for (const s of m.skipOptional || []) skipOptional.add(s);
    if (m.skipOptional) changes.push('skips optional ' + m.skipOptional.join('/'));
    if (m.indoor) { indoor = true; changes.push(`inner layers for ${rules.indoorTempC}°C indoors`); }
    if (m.outdoor) outdoor = true;
    applied.push({ id, label: m.scaledByDial ? `${m.label} ${Math.round(dial * 100)}%` : m.label, changes });
  }
  const clamp = rules.bandShiftClampC;
  band = Math.max(-clamp, Math.min(clamp, band));
  for (const k of Object.keys(weights)) weights[k] = Math.max(rules.weightClamp[0], Math.min(rules.weightClamp[1], weights[k]));
  return { weights, bandOffsetC: band, hardBans, itemBonuses, skipOptional, indoor, outdoor, applied };
}

export const bandFor = (feels, rules) => rules.bands.find((b) => feels >= b.min) || rules.bands[rules.bands.length - 1];

// ---- Melbourne events (§6.3) ----
const ymd = (d) => d.toISOString().slice(0, 10);
export function eventDate(ev, year, all) {
  const r = ev.rule;
  if (r.type === 'nth-weekday') {
    const d = new Date(Date.UTC(year, r.month - 1, 1));
    while (d.getUTCDay() !== r.weekday) d.setUTCDate(d.getUTCDate() + 1);
    d.setUTCDate(d.getUTCDate() + 7 * (r.n - 1));
    return d;
  }
  if (r.type === 'last-weekday') {
    const d = new Date(Date.UTC(year, r.month, 0));
    while (d.getUTCDay() !== r.weekday) d.setUTCDate(d.getUTCDate() - 1);
    return d;
  }
  if (r.type === 'offset') {
    const base = eventDate(all.find((e) => e.id === r.from), year, all);
    base.setUTCDate(base.getUTCDate() + r.days);
    return base;
  }
  if (r.type === 'range') return new Date(Date.UTC(year, r.start[0] - 1, r.start[1]));
  return null;
}

// Events starting within `days` days (or ranges currently running) → hints for Today.
export function upcomingEvents(events, today = new Date(), days = 7) {
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const out = [];
  for (const ev of events) {
    for (const y of [today.getFullYear(), today.getFullYear() + 1]) {
      const d = eventDate(ev, y, events);
      if (!d) continue;
      let start = d.getTime(), end = start;
      if (ev.rule.type === 'range') end = Date.UTC(y + (ev.rule.end[0] < ev.rule.start[0] ? 1 : 0), ev.rule.end[0] - 1, ev.rule.end[1]);
      const diff = Math.round((start - t0) / 864e5);
      if ((diff >= 0 && diff <= days) || (t0 >= start && t0 <= end)) { out.push({ ...ev, date: ymd(new Date(start)), inDays: Math.max(0, diff) }); break; }
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays);
}
