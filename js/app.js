// Boot, routing, banners. Views live in ui-*.js.
import * as DB from './db.js';
import { S, h, $, reloadState, isStandalone, isIOS, toast } from './ui-common.js';
import * as Today from './ui-today.js';
import * as Wardrobe from './ui-wardrobe.js';
import * as Profile from './ui-profile.js';
import * as Settings from './ui-settings.js';

const routes = {
  today: Today.render, duels: Today.renderDuels, howto: Today.renderHowto,
  wardrobe: Wardrobe.render, inbox: Wardrobe.renderInbox, item: Wardrobe.renderItem, add: Wardrobe.renderAdd, sprint: Wardrobe.renderSprint,
  profile: Profile.render, quiz: Profile.renderQuiz, drape: Profile.renderDrape, palette: Profile.renderPalette, 'about-colour': Profile.renderAbout,
  settings: Settings.render, advanced: Settings.renderAdvanced, welcome: Settings.renderWelcome, missing: Settings.renderMissing,
};
const TAB_OF = { duels: 'today', howto: 'today', inbox: 'wardrobe', item: 'wardrobe', sprint: 'add', quiz: 'profile', drape: 'profile', palette: 'profile', 'about-colour': 'profile', advanced: 'settings' };

export function applyTheme() {
  const t = S.settings?.theme || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
}

let rendering = Promise.resolve();
async function route() {
  const [name, ...args] = (location.hash.slice(1) || 'today').split('/');
  const fn = routes[name] || routes.today;
  const view = $('#view');
  for (const a of document.querySelectorAll('#tabs a')) a.toggleAttribute('aria-current', a.dataset.tab === (TAB_OF[name] || name)) && a.setAttribute('aria-current', 'page');
  rendering = rendering.then(async () => {
    try {
      view.replaceChildren();
      await fn(view, ...args.map(decodeURIComponent));
      renderBanner();
    } catch (e) {
      console.warn(e);
      view.replaceChildren(h('div.notice.bad', h('p', 'Something went wrong: ' + e.message), h('button', { onclick: () => location.reload() }, 'Reload')));
    }
  });
  await rendering;
  if (!view.contains(document.activeElement)) view.focus({ preventScroll: true });
}
export const go = (hash) => { if (location.hash === '#' + hash) route(); else location.hash = hash; };

// Persistent "Add to Home Screen" banner in a normal browser tab (§3.3).
export function renderBanner() {
  const b = $('#banner');
  b.replaceChildren();
  if (!isStandalone() && (isIOS() || !S.settings?.a2hsDismissed)) {
    b.append(h('div.banner', h('span.grow', isIOS()
      ? 'Safari deletes website data after 7 days without a visit. Tap Share → Add to Home Screen and use OutfitPicker from there.'
      : 'Tip: install OutfitPicker (browser menu → Install / Add to Home Screen) so your wardrobe is kept safely.'),
    isIOS() ? null : h('button', { onclick: async () => { S.settings = await DB.saveSettings({ a2hsDismissed: true }); renderBanner(); } }, 'Dismiss')));
  }
}

async function boot() {
  DB.openDB();
  const wiped = await DB.looksWiped();
  await DB.seedData();
  await reloadState();
  applyTheme();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  // Ask for persistent storage once we're running from the Home Screen (§3.3).
  if (isStandalone() && !S.settings.persistAsked) {
    const ok = await DB.requestPersist();
    S.settings = await DB.saveSettings({ persistAsked: true, persisted: ok });
  }
  // Storage nearly full warning (§3.7)
  DB.storageInfo().then((i) => { if (i.ratio > 0.9) toast('Storage is over 90% full — see Settings → Free up space', 6000); });
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', (e) => Today.onKey?.(e));
  if (wiped) location.hash = 'missing';
  else if (!S.settings.onboarded && !location.hash.startsWith('#welcome')) location.hash = 'welcome';
  route();
}
boot();
