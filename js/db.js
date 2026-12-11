// Storage (§3.3, §3.7, §9, §10.1): Dexie schema + migrations, settings/profile, seeded rule data,
// items & photos, ZIP export/import, demo wardrobe, setup marker, persistence, backup risk.
import { makeItem, uid } from './rules.js';

const Dexie = window.Dexie, JSZip = window.JSZip;
export const SCHEMA_VERSION = 1;
export const DATA_FILES = ['rules', 'occasions', 'modifiers', 'palettes', 'swatches', 'events'];
export let db = null;
let dbName = 'outfitpicker';

export function openDB(name = 'outfitpicker') {
  dbName = name;
  db = new Dexie(name);
  // ponytail: drafts live in `items` with status:'draft'; occasions/rules/settings/profile/stats/weatherCache
  // live in `kv` as JSON blobs — fewer tables, same data as §9.
  db.version(1).stores({
    items: 'id, status, slot, category, demo, updatedAt',
    photos: 'id, itemId',
    outfits: 'id, createdAt',
    wearLog: '++id, date, outfitId',
    signals: '++id, type, ts',
    kv: 'key',
  });
  return db;
}

// Migrations transform an exported data object from version N to N+1 (§3.7). Add one per schema bump.
export const migrations = {
  // 1: (d) => { d.tables.items.forEach((i) => (i.newField = i.newField ?? null)); d.schemaVersion = 2; return d; },
};
export function migrate(data) {
  let d = data;
  if (d.schemaVersion > SCHEMA_VERSION) throw new Error('This backup is from a newer version of OutfitPicker.');
  while (d.schemaVersion < SCHEMA_VERSION) {
    const fn = migrations[d.schemaVersion];
    if (!fn) throw new Error('No migration from version ' + d.schemaVersion);
    d = fn(d);
  }
  return d;
}

// ---- key/value ----
export const getKV = async (key, fallback = null) => (await db.kv.get(key))?.value ?? fallback;
export const setKV = (key, value) => db.kv.put({ key, value });

export const DEFAULT_SETTINGS = {
  theme: 'auto', lastExportAt: null, changesSinceExport: 0, newItemsSinceExport: 0, nightStart: '19:00', dial: 0,
  lastOccasion: 'casual', trendBonus: true, includeWorn: false, onboarded: false, duelsDone: 0, window: 'day',
  location: { name: 'Windsor VIC', lat: -37.856, lon: 144.992 }, // verify (§3.2: approximate)
};
export const DEFAULT_PROFILE = {
  wardrobe: 'men', // 'men' | 'women': which clothing categories are offered, and dress-code variants
  hair: 'medium-brown', eyes: 'medium-brown', skin: 'medium-deep', undertone: { value: 'olive', confidence: 'low', provisional: true },
  seasonalTan: false, contrast: 'medium', sliders: { classicTrend: 40, mutedBold: 35, minimalLayered: 50, lightDark: 35 },
  paletteId: 'neutral-warm-olive', palette: null, tempOffsetC: 0, quiz: {}, drape: {}, selfiePhotoId: null,
};
export const getSettings = async () => ({ ...DEFAULT_SETTINGS, ...(await getKV('settings', {})) });
export async function saveSettings(patch) { const s = { ...(await getSettings()), ...patch }; await setKV('settings', s); return s; }
export async function getProfile() {
  const p = { ...DEFAULT_PROFILE, ...(await getKV('profile', {})) };
  if (!p.palette) p.palette = structuredClone((await getData('palettes'))[p.paletteId]);
  return p;
}
export async function saveProfile(patch) { const p = { ...(await getProfile()), ...patch }; await setKV('profile', p); markSetup(); return p; }

// ---- rule data: JSON files under /data copied into IndexedDB so they can be edited (constraint 6) ----
export async function fetchDefault(name) {
  const r = await fetch(new URL(`../data/${name}.json`, import.meta.url));
  if (!r.ok) throw new Error('Could not load ' + name);
  return r.json();
}
export async function seedData({ reset = [] } = {}) {
  for (const name of DATA_FILES) {
    const stored = reset.includes(name) ? null : await getKV('data:' + name);
    if (!stored) { await setKV('data:' + name, await fetchDefault(name)); continue; }
    // Top up rules with categories/slots added in app updates, never overwriting the user's edits.
    if (name === 'rules') {
      const def = await fetchDefault(name).catch(() => null);
      if (!def) continue;
      let changed = false;
      for (const k of Object.keys(def)) if (!(k in stored)) { stored[k] = def[k]; changed = true; }
      for (const [k, v] of Object.entries(def.categories)) if (!stored.categories[k]) { stored.categories[k] = v; changed = true; }
      for (const [k, v] of Object.entries(def.slots.labels)) if (!stored.slots.labels[k]) { stored.slots.labels[k] = v; changed = true; }
      if (def.slots.order.some((x) => !stored.slots.order.includes(x))) { stored.slots.order = [...def.slots.order, ...stored.slots.order.filter((x) => !def.slots.order.includes(x))]; changed = true; }
      if (changed) await setKV('data:' + name, stored);
    }
    // Occasions: add new occasions and women's dress-code variants without touching the user's edits.
    if (name === 'occasions') {
      const def = await fetchDefault(name).catch(() => null);
      if (!def) continue;
      let changed = false;
      for (const d of def.occasions) {
        const o = stored.occasions.find((x) => x.id === d.id);
        if (!o) { stored.occasions.push(d); changed = true; continue; }
        if (d.women && !o.women) { o.women = d.women; changed = true; }
        for (const [k, c] of Object.entries(d.codes || {})) if (c.women && o.codes?.[k] && !o.codes[k].women) { o.codes[k].women = c.women; changed = true; }
      }
      if (changed) await setKV('data:' + name, stored);
    }
  }
}
export const getData = (name) => getKV('data:' + name);
export async function loadAllData() {
  const out = {};
  for (const name of DATA_FILES) out[name] = await getData(name);
  return out;
}

// ---- setup marker & wiped-data detection (§3.7) ----
const markerKey = () => `${dbName}:setup`;
export const markSetup = () => { if (!localStorage.getItem(markerKey())) localStorage.setItem(markerKey(), String(Date.now())); };
export const setupMarkedAt = () => Number(localStorage.getItem(markerKey())) || null;
export async function looksWiped() {
  return !!setupMarkedAt() && (await db.items.count()) === 0 && !(await db.kv.get('settings'));
}

export async function requestPersist() {
  if (!navigator.storage?.persist) return false;
  return (await navigator.storage.persisted()) || navigator.storage.persist();
}
export async function storageInfo() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  return { usage: est.usage || 0, quota: est.quota || 0, persisted, ratio: est.quota ? est.usage / est.quota : 0 };
}
export const isQuotaError = (e) => [e?.name, e?.inner?.name].includes('QuotaExceededError');

// ---- items & photos ----
export const getItems = () => db.items.toArray();
export const getItem = (id) => db.items.get(id);

export async function addPhoto(itemId, kind, blob) {
  const id = uid();
  await db.photos.put({ id, itemId, kind, blob });
  return id;
}
export async function saveItem(item, { isNew = false } = {}) {
  item.updatedAt = Date.now();
  await db.items.put(item);
  markSetup();
  await noteChange(isNew);
  return item;
}
export async function deleteItem(id) {
  await db.transaction('rw', db.items, db.photos, async () => {
    await db.photos.where('itemId').equals(id).delete();
    await db.items.delete(id);
  });
  await noteChange(false);
}
const urlCache = new Map();
export async function photoURL(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const p = await db.photos.get(id);
  if (!p) return null;
  const url = URL.createObjectURL(p.blob);
  urlCache.set(id, url);
  return url;
}
export const photoBlob = async (id) => (await db.photos.get(id))?.blob;
export async function deletePhoto(id) {
  if (!id) return;
  await db.photos.delete(id);
  if (urlCache.has(id)) { URL.revokeObjectURL(urlCache.get(id)); urlCache.delete(id); }
}

async function noteChange(isNew) {
  const s = await getSettings();
  await saveSettings({ changesSinceExport: s.changesSinceExport + 1, newItemsSinceExport: s.newItemsSinceExport + (isNew ? 1 : 0) });
}

// Storage full (§3.7): detail photos first, then back photos of stored/retired items. Never fronts.
export async function freeUpSpace() {
  let freed = 0;
  const items = await getItems();
  for (const it of items) {
    for (const d of it.photos.details || []) { await deletePhoto(d); freed++; }
    if (it.photos.details?.length) { it.photos.details = []; await db.items.put(it); }
  }
  for (const it of items.filter((i) => i.availability === 'stored' && i.photos.back)) {
    await deletePhoto(it.photos.back); await deletePhoto(it.photos.backThumb);
    it.photos.back = it.photos.backThumb = null; await db.items.put(it); freed++;
  }
  return freed;
}

// ---- backup risk meter (§10.1) ----
export function backupRisk(settings, itemCount, now = Date.now()) {
  const since = settings.lastExportAt || setupMarkedAt();
  const days = since ? Math.floor((now - since) / 864e5) : 0;
  const ch = settings.changesSinceExport;
  const level = ch >= 40 || days >= 60 ? 'red' : ch >= 15 || days >= 30 ? 'amber' : ch >= 5 || (!settings.lastExportAt && itemCount) ? 'grey' : 'ok';
  const last = settings.lastExportAt ? `Last backup ${days} day${days === 1 ? '' : 's'} ago` : itemCount ? 'Never backed up' : 'Nothing to back up yet';
  const news = settings.newItemsSinceExport ? ` · ${settings.newItemsSinceExport} new item${settings.newItemsSinceExport === 1 ? '' : 's'} not backed up` : ch ? ` · ${ch} change${ch === 1 ? '' : 's'} not backed up` : '';
  return { level, days, text: last + news };
}

// ---- ZIP export / import (§3.3, §3.7) ----
const TABLES = ['items', 'outfits', 'wearLog', 'signals', 'kv'];
export async function dumpAll() {
  const tables = {};
  for (const t of TABLES) tables[t] = await db[t].toArray();
  tables.photos = await db.photos.toArray();
  return tables;
}
export async function exportZip() {
  const zip = new JSZip();
  const tables = await dumpAll();
  tables.photos = tables.photos.map((p) => {
    const ext = p.blob.type.includes('svg') ? 'svg' : p.blob.type.includes('png') ? 'png' : p.blob.type.includes('webp') ? 'webp' : 'jpg';
    const file = `photos/${p.id}.${ext}`;
    zip.file(file, p.blob);
    const { blob, ...rest } = p;
    return { ...rest, type: p.blob.type, file };
  });
  zip.file('data.json', JSON.stringify({ app: 'OutfitPicker', schemaVersion: SCHEMA_VERSION, exportedAt: Date.now(), tables }));
  zip.file('README.txt', 'OutfitPicker backup. Contains your personal photos — keep it in private storage. Restore via Settings → Import backup.');
  return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
export async function importZip(blob) {
  const zip = await JSZip.loadAsync(blob);
  const f = zip.file('data.json');
  if (!f) throw new Error('Not an OutfitPicker backup (no data.json).');
  const meta = JSON.parse(await f.async('string'));
  if (meta.app !== 'OutfitPicker') throw new Error('Not an OutfitPicker backup.');
  const data = migrate(meta);
  // Read every photo before opening the transaction (async non-IndexedDB work would end it early).
  const photos = await Promise.all(data.tables.photos.map(async (p) => {
    const pf = zip.file(p.file);
    if (!pf) throw new Error('Backup is missing ' + p.file);
    const { file, type, ...rest } = p;
    return { ...rest, blob: new Blob([await pf.async('arraybuffer')], { type }) };
  }));
  // One transaction: any failure rolls back and leaves the current data untouched.
  await db.transaction('rw', [...TABLES.map((t) => db[t]), db.photos], async () => {
    for (const t of [...TABLES, 'photos']) await db[t].clear();
    for (const t of TABLES) await db[t].bulkAdd(data.tables[t] || []);
    await db.photos.bulkAdd(photos);
  });
  for (const [, url] of urlCache) URL.revokeObjectURL(url);
  urlCache.clear();
  markSetup();
}
export async function wipeAll() {
  await db.transaction('rw', [...TABLES.map((t) => db[t]), db.photos], async () => {
    for (const t of [...TABLES, 'photos']) await db[t].clear();
  });
  for (const [, url] of urlCache) URL.revokeObjectURL(url);
  urlCache.clear();
}

// ---- demo wardrobe (§9.1) ----
export async function loadDemo(data, audience = 'men') {
  const demo = await fetchDefault('demo-wardrobe');
  demo.items = demo.items.filter((d) => (d.set || 'men') === audience);
  const templates = {};
  const sw = data.swatches.swatches;
  for (const d of demo.items) {
    if (!templates[d.shape]) templates[d.shape] = await (await fetch(new URL(`../img/demo/${d.shape}.svg`, import.meta.url))).text();
    const id = 'demo-' + d.key;
    const fill = sw[d.colour] || '#888';
    const svg = templates[d.shape].replace(/#FILL/g, fill).replace(/#STROKE/g, '#00000055');
    const pid = id + '-front';
    await db.photos.put({ id: pid, itemId: id, kind: 'front', blob: new Blob([svg], { type: 'image/svg+xml' }) });
    const item = makeItem({ ...d, id, demo: true, source: 'demo', linkedId: d.linked ? 'demo-' + d.linked : null, comfort: d.comfort, photos: { front: pid, frontThumb: pid, back: null, backThumb: null, details: [] } }, data);
    await db.items.put(item);
  }
  await saveSettings({ demo: true });
  return demo.items.length;
}
export async function removeDemo() {
  const all = (await getItems()).filter((i) => i.demo).map((i) => i.id);
  for (const id of all) { await db.photos.where('itemId').equals(id).delete(); await db.items.delete(id); }
  await saveSettings({ demo: false });
  return all.length;
}

// ---- signals / outfits / wear log ----
export const addSignal = (s) => db.signals.add({ ts: Date.now(), ...s });
export const getSignals = () => db.signals.toArray();
export const saveOutfit = (o) => db.outfits.put(o);
export async function logWear(outfit, weatherSnapshot, occasion) {
  const now = Date.now();
  await db.outfits.put(outfit);
  await db.wearLog.add({ date: now, outfitId: outfit.id, weather: weatherSnapshot, occasion, rating: null });
  for (const p of outfit.items) {
    const it = await db.items.get(p.itemId);
    if (it) { it.lastWorn = now; it.timesWorn = (it.timesWorn || 0) + 1; await db.items.put(it); }
  }
}
export const getWearLog = () => db.wearLog.toArray();
