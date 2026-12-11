// Settings & data (§8.2 #7), Advanced JSON editing, onboarding welcome (§8.2 #1), wiped-data screen (§3.7).
import * as DB from './db.js';
import { S, h, chips, toggle, toast, sheet, confirmSheet, reloadState, shareOrDownload, riskPill, isStandalone, isIOS, ready , put, swap } from './ui-common.js';
import { applyTheme, go, renderBanner } from './app.js';
import { invalidateCompat } from './generator.js';

export async function exportBackup() {
  toast('Preparing backup…');
  const blob = await DB.exportZip();
  const name = `OutfitPicker-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  const ok = await shareOrDownload(blob, name);
  if (ok) {
    S.settings = await DB.saveSettings({ lastExportAt: Date.now(), changesSinceExport: 0, newItemsSinceExport: 0 });
    toast('Backup ready — keep it somewhere private (it has your photos)');
  }
  return ok;
}

export async function importBackup() {
  const inp = h('input', { type: 'file', accept: '.zip,application/zip' });
  const file = await new Promise((r) => { inp.onchange = () => r(inp.files[0]); inp.click(); });
  if (!file) return false;
  if (!(await confirmSheet('Restore backup?', 'This replaces everything on this device with the backup. If anything goes wrong, your current data is left untouched.', 'Restore', true))) return false;
  try {
    await DB.importZip(file);
    await DB.seedData();
    await reloadState();
    S.items.forEach((i) => invalidateCompat(i.id));
    toast(`Restored ${S.items.length} items`);
    return true;
  } catch (e) {
    await sheet('Import failed', h('p', e.message + ' — nothing was changed.'));
    return false;
  }
}

const fmtMB = (b) => (b / 1048576).toFixed(1) + ' MB';

export async function render(view) {
  const s = S.settings;
  const info = await DB.storageInfo();
  const save = async (patch) => { S.settings = await DB.saveSettings(patch); };
  const loc = s.location;
  const latIn = h('input', { type: 'number', step: '0.001', value: loc.lat, 'aria-label': 'Latitude' });
  const lonIn = h('input', { type: 'number', step: '0.001', value: loc.lon, 'aria-label': 'Longitude' });
  const nameIn = h('input', { value: loc.name, 'aria-label': 'Place name' });
  const occs = S.data.occasions;
  put(view, 
    h('h1', 'Settings'),
    h('section.card',
      h('h2', 'Backup'),
      riskPill(exportBackup),
      h('p.muted', 'Your wardrobe lives only on this phone. Export a ZIP to Files / iCloud Drive regularly. It contains your photos — keep it private.'),
      h('div.row', h('button.primary', { onclick: async () => { await exportBackup(); go('settings'); } }, '⬆︎ Export backup (ZIP)'), h('button', { onclick: async () => { if (await importBackup()) go('settings'); } }, '⬇︎ Import backup'))),
    h('section.card',
      h('h2', 'Location'),
      h('p.muted', 'Default: Windsor VIC (approximate coordinates — verify).'),
      h('label.field', 'Name'), nameIn,
      h('div.row', h('div.grow', h('label.field', 'Latitude'), latIn), h('div.grow', h('label.field', 'Longitude'), lonIn)),
      h('div.row', { style: { marginTop: '8px' } },
        h('button.primary', { onclick: async () => { await save({ location: { name: nameIn.value || 'Custom', lat: +latIn.value, lon: +lonIn.value } }); toast('Location saved'); } }, 'Save'),
        h('button', { onclick: () => navigator.geolocation?.getCurrentPosition(async (p) => {
          latIn.value = p.coords.latitude.toFixed(3); lonIn.value = p.coords.longitude.toFixed(3); nameIn.value = 'My location';
          await save({ location: { name: 'My location', lat: +latIn.value, lon: +lonIn.value } }); toast('Using your location');
        }, () => toast('Location not available')) }, '📍 Use my location'),
        h('button', { onclick: async () => { await save({ location: DB.DEFAULT_SETTINGS.location }); go('settings'); } }, 'Reset to Windsor'))),
    h('section.card',
      h('h2', 'Preferences'),
      h('label.field', 'Theme'), chips([['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], s.theme, async (v) => { await save({ theme: v || 'auto' }); applyTheme(); }),
      h('label.field', 'Night-before mode starts at'), h('input', { type: 'time', value: s.nightStart, onchange: (e) => save({ nightStart: e.target.value }) }),
      toggle('Trend bonus (small, 2025–26 Melbourne trends)', s.trendBonus, (v) => save({ trendBonus: v })),
      toggle('Include worn / not-yet-washed items', s.includeWorn, (v) => save({ includeWorn: v })),
      h('p.muted', 'Temperatures are in °C.')),
    h('section.card',
      h('h2', 'Occasions'),
      h('p.muted', 'Choose which occasions show on Today. Edit rules in Advanced.'),
      chips(occs.occasions.map((o) => [o.id, o.name]), occs.occasions.filter((o) => o.enabled).map((o) => o.id), async (ids) => {
        occs.occasions.forEach((o) => (o.enabled = ids.includes(o.id)));
        await DB.setKV('data:occasions', occs);
      }, { multi: true, name: 'Occasions shown' })),
    h('section.card',
      h('h2', 'Storage'),
      h('p', `Using ${fmtMB(info.usage)}${info.quota ? ' of ' + fmtMB(info.quota) : ''} · ${ready().length} items`),
      info.quota ? h('div.bar', h('i', { style: { width: Math.min(100, info.ratio * 100) + '%' } })) : null,
      h('p.muted', `Persistent storage: ${info.persisted ? 'granted ✓' : 'not granted'}${isStandalone() ? '' : ' (open from the Home Screen)'}`),
      h('button', { onclick: async () => {
        if (!(await confirmSheet('Free up space', 'Remove all detail photos, then back photos of stored items. Front photos are never touched.', 'Free up space'))) return;
        const n = await DB.freeUpSpace(); toast(`Removed ${n} photo${n === 1 ? '' : 's'}`); go('settings');
      } }, 'Free up space')),
    h('section.card',
      h('h2', 'Demo wardrobe'),
      h('p.muted', 'About 45 placeholder items to try the generator before photographing your clothes. Removing them deletes only demo items.'),
      h('div.row',
        h('button', { onclick: async () => { const n = await DB.loadDemo(S.data, S.profile.wardrobe); await reloadState(); toast(`Loaded ${n} demo items`); go('settings'); } }, 'Load demo wardrobe'),
        h('button', { onclick: async () => { const n = await DB.removeDemo(); await reloadState(); toast(`Removed ${n} demo items`); go('settings'); } }, 'Remove demo items'))),
    h('section.card',
      h('h2', 'Advanced'),
      h('p.muted', 'Edit occasions, dress codes, temperature bands, scoring weights, modifiers, palettes and events as JSON.'),
      h('a.btn', { href: '#advanced' }, 'Edit rules (JSON)')),
    h('section.card',
      h('h2', 'Privacy & attribution'),
      h('p', 'No accounts, analytics or trackers. Photos never leave this device unless you export them.'),
      h('p', 'Network calls: ', h('b', 'api.open-meteo.com'), ' (weather forecast) — nothing else. “Find online” on an item opens a Google image search in Safari only when you tap it.'),
      h('p', h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Weather data by Open-Meteo.com'), ' (CC BY 4.0).'),
      h('p.muted', 'Dress codes (VRC, venues) and event dates change — re-check them each year.')),
    h('section.card',
      h('h2', 'Reset'),
      h('button.danger', { onclick: async () => {
        if (!(await confirmSheet('Erase everything?', 'Deletes every item, photo, rating and setting on this device. Export a backup first.', 'Erase', true))) return;
        if (!(await confirmSheet('Really erase?', 'This cannot be undone.', 'Erase everything', true))) return;
        await DB.wipeAll(); localStorage.clear(); location.hash = 'welcome'; location.reload();
      } }, 'Erase all data')),
  );
}

export async function renderAdvanced(view) {
  put(view, h('h1', 'Advanced: rules'), h('p.muted', 'These JSON files drive the generator. Changes save to this device only. "Reset" restores the shipped default.'));
  for (const name of DB.DATA_FILES) {
    const ta = h('textarea', { spellcheck: false, 'aria-label': name + '.json' });
    ta.value = JSON.stringify(S.data[name], null, 2);
    const msg = h('span.muted');
    put(view, h('details.card', h('summary', h('b', name + '.json')), ta,
      h('div.row', { style: { marginTop: '6px' } },
        h('button.primary', { onclick: async () => {
          try { const v = JSON.parse(ta.value); await DB.setKV('data:' + name, v); S.data[name] = v; msg.textContent = 'Saved ✓'; }
          catch (e) { msg.textContent = 'Not saved — invalid JSON: ' + e.message; }
        } }, 'Save'),
        h('button', { onclick: async () => {
          if (!(await confirmSheet('Reset ' + name + '?', 'Replace your edits with the shipped default.', 'Reset'))) return;
          await DB.seedData({ reset: [name] }); S.data[name] = await DB.getData(name); ta.value = JSON.stringify(S.data[name], null, 2); msg.textContent = 'Reset ✓';
        } }, 'Reset'), msg)));
  }
}

// Onboarding (§8.2 #1): welcome → Add to Home Screen → profile → quiz → palette → first 10 items.
export async function renderWelcome(view, step = '1') {
  const next = (n) => go('welcome/' + n);
  const done = async (to) => { S.settings = await DB.saveSettings({ onboarded: true }); DB.markSetup(); go(to); };
  const p = S.profile;
  const steps = {
    1: () => [h('h1', '👔 OutfitPicker'), h('p', 'A complete outfit for today’s Melbourne weather and your plans — with colour theory for your colouring, styling tips, and rerolls.'),
      h('p.muted', 'Free and private: everything stays on this phone.'), h('button.primary', { onclick: () => next(2) }, 'Get started')],
    2: () => isStandalone() || !isIOS()
      ? [h('h1', 'Installed ✓'), h('p', isStandalone() ? 'You’re running from the Home Screen, so Safari’s 7-day clean-up won’t touch your wardrobe.' : 'On a computer your browser keeps the data. On iPhone, always use the Home Screen app.'), h('button.primary', { onclick: () => next(3) }, 'Next')]
      : [h('h1', 'First: Add to Home Screen'), h('div.notice.warn', h('p', h('b', 'Before adding any clothes:'), ' Safari deletes a website’s data after 7 days without a visit, and the Home Screen app keeps its own separate storage.')),
        h('ol', h('li', 'Tap the Share button ', h('b', '⎙'), ' in Safari’s toolbar.'), h('li', 'Choose ', h('b', 'Add to Home Screen'), '.'), h('li', 'Open ', h('b', 'OutfitPicker'), ' from your Home Screen and continue there.')),
        h('p.muted', 'Anything you add in this Safari tab will not appear in the Home Screen app.'),
        h('button', { onclick: () => next(3) }, 'Continue in Safari anyway')],
    3: () => [h('h1', 'Your clothes'), h('p', 'Which clothes do you wear? This sets the clothing types and dress codes (change any time in Profile).'),
      chips([['men', 'Men’s'], ['women', 'Women’s']], p.wardrobe || 'men', async (v) => { if (v) { S.profile = await DB.saveProfile({ wardrobe: v }); } }),
      h('h2', 'Your colouring'), h('p', 'Starting values (edit any time in Profile):'),
      h('ul', h('li', `Hair: ${p.hair.replace(/-/g, ' ')} · Eyes: ${p.eyes.replace(/-/g, ' ')}`), h('li', `Skin: ${p.skin.replace(/-/g, ' ')} (tanned/olive)`), h('li', 'Undertone: olive — warm vs cool not known yet'), h('li', 'Contrast: medium · Light ↔ dark: 35 (leaning lighter)')),
      h('div.row', h('button.primary', { onclick: () => next(4) }, 'Looks right'), h('a.btn', { href: '#profile' }, 'Edit profile'))],
    4: () => [h('h1', 'Undertone quiz'), h('p', 'Two minutes in daylight, no filters. It decides warm-olive vs cool-olive and tunes your palette.'),
      h('div.row', h('a.btn.primary', { href: '#quiz' }, 'Take the quiz'), h('button', { onclick: () => next(5) }, 'Later'))],
    5: () => [h('h1', 'Your palette'), h('p.muted', S.profile.palette.label || 'Neutral-warm olive (provisional)'),
      ...['best', 'neutrals', 'accents', 'careNearFace'].map((k) => h('div', h('h3', { best: 'Best near face', neutrals: 'Core neutrals', accents: 'Accents', careNearFace: 'Care near face' }[k]),
        h('div.chips', S.profile.palette[k].map((n) => h('span.swatch.chip', h('span.dot', { style: { background: S.data.swatches.swatches[n] } }), n.replace(/-/g, ' ')))))),
      h('p.muted', 'This is a weighted preference, never a hard rule — your ratings can override it.'),
      h('button.primary', { onclick: () => next(6) }, 'Next')],
    6: () => [h('h1', 'Your first 10 items'), h('p', 'Photograph these to get started (front, and back if it has a print or detail):'), firstTenChecklist(),
      h('div.row', h('button.primary', { onclick: () => done('add') }, 'Add first item'), h('button', { onclick: () => done('sprint') }, 'Wardrobe sprint (many at once)')),
      h('p.muted', 'Just looking? Try it with placeholder clothes:'),
      h('button', { onclick: async () => { await DB.loadDemo(S.data, S.profile.wardrobe); await reloadState(); await done('today'); } }, 'Load demo wardrobe')],
  };
  put(view, h('div.card', ...(steps[step] || steps[1])()), h('p.muted.small', `Step ${step} of 6`));
}

export function firstTenChecklist() {
  const have = (slots) => ready().filter((i) => slots.includes(i.slot)).length;
  const rows = [['Tops', ['top'], 3], ['Bottoms', ['bottom'], 2], ['Shoes', ['shoes'], 2], ['Mid layer (knit)', ['mid'], 1], ['Jacket', ['outer'], 1], ['Belt', ['belt'], 1]];
  return h('ul.checklist', rows.map(([l, sl, n]) => { const c = Math.min(n, have(sl)); return h('li' + (c >= n ? '.done' : ''), `${c >= n ? '✓' : '○'} ${l}: ${c}/${n}`); }));
}

export async function renderMissing(view) {
  put(view, h('div.card',
    h('h1', 'Looks like your wardrobe is missing'),
    h('p', 'This app was set up before, but its storage is now empty. That happens after an iOS reset, or when opening it in a Safari tab instead of the Home Screen app.'),
    h('p', h('b', 'Import your latest backup ZIP to restore everything.')),
    h('div.row',
      h('button.primary', { onclick: async () => { if (await importBackup()) { S.settings = await DB.saveSettings({ onboarded: true }); go('today'); } } }, 'Import backup'),
      h('button', { onclick: async () => { localStorage.clear(); S.settings = await DB.saveSettings({}); go('welcome'); renderBanner(); } }, 'Start fresh'))));
}
