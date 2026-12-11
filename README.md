# OutfitPicker

A personal outfit picker for one person's real wardrobe. It runs in the browser (best on iPhone, added to the Home Screen), keeps everything on the phone, and costs nothing.

- **Free:** hosted on GitHub Pages, no accounts, no API keys, no analytics.
- **Private:** your photos and data stay in the phone's browser storage. The only thing the app fetches from the internet is the weather forecast from [Open-Meteo](https://open-meteo.com/). Weather data by Open-Meteo.com.
- **Works offline** once it has been opened once.

The full design is in [`docs/SPEC.md`](docs/SPEC.md). Choices made while building it are in [`docs/DECISIONS.md`](docs/DECISIONS.md).

---

## 1. Put it online (one time, about 5 minutes)

1. On GitHub, open this repository.
2. Click **Settings** (top bar) → **Pages** (left menu).
3. Under **Build and deployment** → **Source**, pick **Deploy from a branch**.
4. Under **Branch**, pick **main** and the folder **/ (root)**, then **Save**.
5. Wait a minute or two and refresh the page. A link appears at the top, like `https://<your-name>.github.io/OutfitPicker/`. That's your app.

> The work is on the branch `claude/keen-gauss-sqtshg` until it is merged into `main`. To try it before merging, pick that branch in step 4 instead.

Updates: whenever new code lands on that branch, GitHub republishes it automatically. The app picks up the new version the next time you open it (sometimes it takes two launches).

## 2. Install it on your iPhone — do this *before* adding any clothes

This matters. Safari can clear the storage of websites you don't visit for a while; apps added to the Home Screen are kept much more safely.

1. Open the link in **Safari** (not Chrome or an in-app browser).
2. Tap the **Share** button (square with an up arrow).
3. Scroll and tap **Add to Home Screen**, then **Add**.
4. Close Safari and open **OutfitPicker from the Home Screen icon**. Use it from there from now on.

The app reminds you about this, and won't let you add photos until it's installed (you can override that, but please don't).

## 3. First run

The welcome flow first asks whether you wear **men’s or women’s** clothes (change it any time in **Profile → Clothes**). That decides which clothing types you're offered when adding items and which dress-code rules are used. Then it takes a few minutes: your colouring (skin, hair, eyes), a short undertone quiz, an optional "selfie drape test", and 5 quick "which outfit do you prefer?" duels.

Not ready to photograph your clothes? **Settings → Demo wardrobe → Load demo wardrobe** gives you about 45 placeholder items (a men's or women's set, matching your choice) to try everything. **Remove demo items** later deletes only those.

## 4. Adding clothes

- **Add** tab → take a photo, pick from your library (HEIC is fine), or use a product picture from a shop website.
- Hold a sheet of **plain white paper** in the first photo of a session when asked; it calibrates the colours.
- New photos land in the **Inbox** (Wardrobe → Inbox) as drafts. Swipe through them to confirm category and colour.
- **Better photos and colours from the shop:** open an item, fill in **Brand** and **Product name**, tap **🔎 Find online**, then touch and hold the right product photo → **Copy**. Back in the app tap **🛍️ Use product photo → Paste**. The shop photo becomes the main picture and the colours are read from it. The category is guessed from the product name.
- **Wardrobe sprint** (button on the Add tab) is the fastest way to do a lot at once.

## 5. Back up — please do this regularly

Your wardrobe exists **only on your phone**. If the phone is lost or Safari's data is cleared, it's gone unless you have a backup.

**Make a backup:** Settings → **Backup** → **Export backup (ZIP)** → choose **Save to Files** → pick **iCloud Drive** (or anywhere you like).

The coloured badge in Settings tells you how overdue you are (green = fine, grey = never backed up or a few changes since, amber = 15+ changes or 30+ days, red = 40+ changes or 60+ days). The backup contains your photos, so keep it private.

**Restore:** Settings → Backup → **Import backup** → pick the ZIP. It replaces what's on the phone. If the file is damaged, nothing is changed.

If the app ever opens and says your **wardrobe is missing**, don't add anything — just import your latest backup.

## 6. Changing the rules (optional)

Everything the app "knows" about dressing — occasions and dress codes, temperature bands, scoring weights, moods/modifiers, colour palettes, Melbourne event dates — is plain text in the [`data/`](data/) folder:

| File | What's in it |
|---|---|
| `data/occasions.json` | Occasions (work, wedding, races, funeral…), dress codes, what's required or banned |
| `data/rules.json` | Clothing categories, temperature bands, weather thresholds, scoring weights, colour harmony |
| `data/modifiers.json` | Indoors / outdoors / active / rush / mood chips and how they shift scoring |
| `data/palettes.json` | Colour palette presets |
| `data/events.json` | Melbourne Cup, Derby Day etc. **Check these dates each year.** |
| `data/swatches.json` | Colour names |

There are two ways to change them:

- **On the phone:** Settings → **Advanced** → **Edit rules (JSON)**. Changes are saved on the phone only. Each file has a **Reset** button that puts back the original.
- **For good:** edit the file on GitHub (open it, click the pencil ✏️, change, **Commit changes**). Note: the phone keeps its own copy once loaded — use **Reset** in Advanced on the phone to pick up the new version from GitHub.

JSON is fussy: keep the quotes and commas exactly as they are. If the app says the JSON is invalid, it won't save it, so you can't break anything by trying.

## 7. Tests

Open `tests.html` (e.g. `https://<your-name>.github.io/OutfitPicker/tests.html`). It runs the built-in checks in a throwaway database and should say **All tests passed**. It doesn't touch your wardrobe.

## Running it on a computer (developers)

No build step. Serve the folder with any static server, e.g.:

```bash
python3 -m http.server 8000
```

then open `http://localhost:8000`. Libraries (Dexie.js, JSZip) are vendored in `vendor/`.
