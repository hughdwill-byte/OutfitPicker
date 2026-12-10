---
title: OutfitPicker — Build Specification
status: final
version: 1.0
created: 2026-12-10
last_updated: 2026-12-10
owner: (you)
location: Windsor, Melbourne VIC
---

# OutfitPicker — Build Specification (v1.0)

> Items marked **[Proposed]** are additions or decisions made during refinement, not from the original research. Change any of them freely.

## 0. The problem, in your words

> "I want to create a webpage on GitHub that will help me pick outfits. Primarily for iPhone but also usable on the computer. I will upload photos of each of my clothing pieces, putting them in different sections. It should take into account weather and temperature as well as what will be done in the day or for an event. Large consideration for the colouring of the clothing, with colour theory and my attributes (hair, eyes, skin). Consider the front and back of the clothing and different ways it can be styled (e.g. dress shirt sleeves rolled to the forearms). Follow relevant styles for Australia. Ability to reroll a piece if I don't like it. Completely free."

### v1 success criteria [Proposed]
1. On the iPhone Home Screen app, I open it and see a complete, sensible outfit for **today's Windsor weather** and my chosen occasion in **under 30 seconds**.
2. I can **reroll any single piece** (or all) and **lock** pieces I want to keep; rerolls never produce clashes with locked pieces.
3. Each piece shows **how to wear it** (e.g. "sleeves: master roll · tucked").
4. I can **flip any item front/back**.
5. My wardrobe **survives** (Home Screen install + ZIP backup) and costs **$0**.

---

## 1. Goals & design principles
- **iPhone-first, desktop-usable.** One-handed thumb use; multi-column layout on a computer.
- **Completely free.** No backend, no paid APIs, no paid AI, no accounts.
- **Private.** Photos stay on the device unless exported.
- **Explainable.** Every outfit can show *why* ("navy + tan = complementary · warmth 4 fits 15°C feels-like · smart-casual OK for brunch").
- **Parameterised.** Your attributes, palette, thresholds, occasions and dress codes are editable data, not hard-coded.
- **Fast daily use.** Open → outfit → tweak → done.

---

## 2. Phasing [Proposed]

| Phase | Includes |
|---|---|
| **v1 (build first)** | Onboarding (install prompt, profile, undertone quiz + optional **selfie drape test**, 5 quick **outfit duels** for cold start), **Today** screen (weather, occasion with **smart default**, **mood** + **rush** chips, generate, reroll/lock, front/back flip, "why this?", Wear this, 👍/👎, **night-before mode**), **Wardrobe** grid + filters + **Inbox** for drafts, **Add/Edit item** (**batch "wardrobe sprint"**, **add from shop image**, front/back photos, **paper colour calibration**, auto colour extraction, metadata chips incl. comfort + ironing, styling variants with **how-to cards** for the top 5), **Profile & colouring** (attributes, **temperature offset**, quiz, palette editor), **Settings** (location, storage usage, **backup risk meter**, ZIP export/import, demo wardrobe, attribution), occasions list (§6.2 v1 set), **Melbourne events data** (§6.3), weather + generation rules (§7) incl. **modifier framework** (§7.12) and **preference signals** (§7.13), failure recovery (§3.7), `tests.html` (§3.9) |
| **v2** | Laundry tracking (+ **laundry drying forecast**), wear history & saved outfits (+ **weather memory**), planner/calendar (+ events hook), insights, occasion/rule editor UI, multi-occasion days, "Style this item", **item location**, **comfort day** weighting, **outfit duel** as a recurring game, **commute mode** (cycle/tram/drive), **who saw it** (audience-aware variety), **condition & retirement** + shopping list, **Ask a mate**, **proportion rules**, how-to cards for the remaining variants |
| **Later / maybe** | In-browser AI tagging, in-app background removal, packing lists, GitHub private-repo sync, flat-lay collage view/export, shake to reroll, mirror-selfie lookbook, shopping-gap suggestions, capsule challenge, **guest stylist mode**, **wardrobe pairing map**, **desktop bulk editor** |

Feature ideas added in v0.3 come from ideation runs 001–002 and `synthesis/2026-12-10-synthesis.md`.

---

## 3. Technical constraints & free services

### 3.1 Stack [Proposed]
- **Plain HTML + CSS + JavaScript (ES modules), no build step.** Deploys to GitHub Pages by just pushing files.
- **Dexie.js** (IndexedDB wrapper) and **JSZip** (export/import), both **vendored** into the repo (copied files, not CDN) so the app works offline.
- PWA: `manifest.webmanifest` (name, icons, `display: standalone`, theme colour), `apple-touch-icon`, and a service worker caching the app shell.
- The app repo is **public** (free GitHub Pages requires it). Your wardrobe data is never committed to it.

### 3.2 Weather — Open-Meteo (free, no API key)
- **Open-Meteo Forecast API:** no key, works directly from the browser (CORS), free for non-commercial use (limits ≈ 10,000 calls/day — you'll use ~10–30). Requires attribution: "Weather data by Open-Meteo.com" (CC BY 4.0). No uptime guarantee → cache + manual override.
- **Don't use:** Open-Meteo's BOM ACCESS-G model endpoint (BOM open-data delivery is suspended; it currently returns no forecasts), BOM's undocumented `api.weather.bom.gov.au`, BOM `/fwo/` feeds, or keyed services (a key would be public in a static site).
- **Variables:** `temperature_2m`, `apparent_temperature` (feels-like), `precipitation_probability`, `precipitation`, `wind_speed_10m`, `wind_gusts_10m`, `uv_index`, `weather_code`, `is_day`; daily `sunrise`, `sunset`, `uv_index_max`, `temperature_2m_max/min`.
- **Default location:** Windsor VIC, approx. lat −37.856, lon 144.992 (verify during build). Timezone `Australia/Melbourne`.
- Example request:
  `https://api.open-meteo.com/v1/forecast?latitude=-37.856&longitude=144.992&current=temperature_2m,apparent_temperature,precipitation,wind_speed_10m,wind_gusts_10m,uv_index,weather_code&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,uv_index,weather_code&daily=sunrise,sunset,uv_index_max,temperature_2m_max,temperature_2m_min&timezone=Australia/Melbourne&forecast_days=3`
- **Behaviour:** cache last response with timestamp; refresh if > 60 min old; offline shows cached data with "last updated"; optional "use my location" (Geolocation) for travel; manual override (temperature slider, rain/wind/UV toggles, "mostly indoors").

### 3.3 Storage on iPhone (free, on-device)
- **IndexedDB** holds photo Blobs + metadata. Since iOS 17, quota is large (a share of total disk); show usage via `navigator.storage.estimate()` and catch `QuotaExceededError`.
- **Critical:** Safari deletes a website's stored data after 7 days of Safari use without visiting it. **Home Screen web apps are exempt.** Also, Home Screen app storage is **separate** from Safari-tab storage.
  - Onboarding must get you to **Add to Home Screen before uploading anything** (Share → Add to Home Screen). Detect with `matchMedia('(display-mode: standalone)')` / `navigator.standalone`; show a persistent banner in a normal tab.
  - Call `navigator.storage.persist()` once in standalone mode (helpful, not a guarantee).
- **Image processing on upload:** auto-orient, downscale to ~1200 px long edge, re-encode JPEG/WebP ~0.8, plus a ~300 px thumbnail. ≈150–300 KB per photo → ~150 items × 2 photos ≈ 50–90 MB.
- **HEIC [Proposed — test on your iPhone]:** iOS usually hands Safari a JPEG from `<input type="file" accept="image/*">`. As a safety net, always decode via `<img>` → `<canvas>` → re-encode JPEG, which also converts HEIC since Safari can decode it.
- **Backup:** **Export ZIP** (JSON + images) → Web Share to Files/iCloud Drive/AirDrop; **Import ZIP** to restore or move to a computer; **backup risk meter** (§10.1) instead of a plain monthly reminder. v1 phone ↔ computer transfer = ZIP only.

### 3.4 Background removal
- **v1 default (free, no code):** iOS **Lift Subject from Background** — touch and hold the garment in Photos → Copy/Share; or Files → Quick Actions → Remove Background. The Add screen shows a 3-step tip card.
- **Fallback:** shoot flat on a plain contrasting background (white sheet; dark sheet for light garments). Colour extraction excludes the background.
- **Later:** `@imgly/background-removal` in-browser (free, AGPL — fine for a public repo; ~40 MB first download; slower because GitHub Pages can't set the headers for multithreading).

### 3.5 Automatic colour extraction (client-side)
0. **Paper calibration (optional) [Proposed]:** if a plain white sheet of paper is in the photo, the user taps it. The app scales the R, G and B channels so the tapped area becomes neutral (a von Kries-style white balance) before extraction. The setting is remembered across a batch.
1. Draw image to a canvas at ~100–150 px; read pixels.
2. Drop transparent pixels (alpha < 128); if no transparency, drop pixels close to the border colour (outer 5% frame).
3. Convert sRGB → CIELAB; k-means (k = 3–5, k-means++ seeding, few iterations).
4. Keep clusters ≥ 8% of pixels: largest = **primary**, next = **secondary**, **accent** only if ≥ 8% and ΔE > 20 from primary.
5. Snap each to the nearest named swatch in an internal menswear list (~60 names: navy, charcoal, olive, cognac, stone, burgundy…) by ΔE2000; store hex, L*, chroma, hue, warm/cool.
6. Always user-correctable (tap a swatch or eyedropper on the photo). Tip: shoot in daylight, no flash.
7. Pattern hint (optional): high colour variance/edge density → "patterned?" for the user to confirm.

### 3.6 In-browser AI tagging — **Later**
Transformers.js with a fashion CLIP model (e.g. `Marqo/marqo-fashionCLIP`) can suggest category/pattern/formality for confirmation. Large first download, slow on older iPhones, suggestion-grade accuracy.

### 3.7 Failure & recovery [Proposed]
- **Storage full** (`QuotaExceededError` or usage > 90%): warn, then offer "Free up space", which removes detail photos first, then back photos of retired items. It never touches front photos without asking.
- **Data wiped** (e.g. after an iOS reset, or after using a Safari tab instead of the Home Screen app): keep a tiny marker in a second storage area (localStorage) recording that the app was set up. If the database is empty but the marker exists, open straight to "Looks like your wardrobe is missing — import your backup".
- **Import from an older version:** read `schemaVersion` from the ZIP and run the migration functions in order before writing. If something fails, roll back and leave the current data untouched.
- **Weather unavailable:** use cached data with an age label. With no cache, use the Melbourne monthly average for today's date plus a manual temperature prompt.

### 3.8 Performance [Proposed]
- Pre-compute a **pairwise compatibility cache** (colour harmony + pattern + formality between every pair of items). Recalculate only the rows for an item that is added or edited.
- Grids use thumbnails only and load them lazily; full images load in detail views.
- Target: **generate an outfit in under 200 ms** and a reroll in under 50 ms, with 300 items on an iPhone 12-class phone. If too slow, cut the candidate count (§7.1 step 4) before anything else.

### 3.9 Testing [Proposed]
- One **`tests.html`** page with no test framework. It loads the demo wardrobe (§9.1) into a separate test database, runs fixed test cases, and lists each as pass/fail. Examples:
  - 32°C beach day → no knit, no outerwear; sunglasses in the Bring tray.
  - 8°C feels-like, 70% rain → water-resistant outer, no suede.
  - Flemington Members → tie present, no denim, no runners.
  - Funeral → no item outside the dark/muted list.
  - Locked item never changes across 50 rerolls.
  - Score is always between 0 and 100 with every modifier combination.
  - A ZIP round trip (export, then import) reproduces identical data.
- Claude Code runs it after every change to the generator.

---

## 4. Profile & personal colouring

### 4.1 Editable attributes (Profile → "My colouring")
- **Hair:** black, dark brown, medium brown, light brown, dark blonde, blonde, red/auburn, grey (+ optional photo eyedropper).
- **Eyes:** dark brown, medium brown, hazel, green, grey, blue, light blue.
- **Skin depth:** fair, light, light-medium, medium, medium-deep (tanned/olive), deep, very deep.
- **Undertone:** warm, cool, neutral, warm-olive, cool-olive, unknown.
- **Seasonal tan toggle:** "more tanned in summer" shifts depth one step Dec–Mar.
- **Contrast** (auto from hair/skin/eye lightness, editable): low / medium / high.
- **Style sliders:** classic ↔ trend; muted ↔ bold; minimal ↔ layered; light ↔ dark (0 = lightest, 100 = darkest; **default 35, leaning lighter** — you like lighter colours but wear both).
- **Colours I love** (bonus) / **colours I never wear** (hard exclude).
- **Temperature offset — "I run hot / cold" [Proposed]:** −5 to +5°C, default 0. Each "too cold" rating moves it 0.5°C one way and each "too warm" moves it back; it can also be edited directly. It's added to feels-like before choosing a temperature band (§7.3), and "Why this?" shows it (e.g. "+1.5°C you-adjustment").

**Your starting values:** brown hair, brown eyes, medium-deep (tanned/olive) skin, undertone **olive, warm vs cool not yet known** (use the neutral-warm olive palette until the quiz/drape test decides), contrast **medium**, light ↔ dark slider **35**.

### 4.2 Undertone self-quiz (~2 min, daylight, no filters)
Each answer scores toward Cool / Warm / Neutral / Olive; result shows with a confidence level.

| Test | Cool | Warm | Neutral | Olive signal |
|---|---|---|---|---|
| Wrist/neck veins | Blue/purple | Green | Mixed | Greenish/teal (can't confirm olive alone) |
| Gold vs silver near face | Silver | Yellow gold | Both | Both "sort of"; gold often slightly better |
| Pure white vs cream under chin | Rosy; white good | Yellow; cream better | Both fine | Grey/green/sallow against pure white |
| Sun reaction | Burns easily | Tans easily | Burns then tans | Tans easily |
| Skin in mirror | Pink/rosy | Golden/peachy | Neither | Ashen/grey/green tinge |

**Optional step — selfie drape test [Proposed]:** take a daylight selfie (no filter) and adjust a face-area box. The app frames your face with big swatches, two at a time: warm-olive vs cool-olive palette, rust vs berry, cream vs optic white, camel vs grey. You tap the better-looking one each time. The answers count double in the undertone score and raise the confidence level. The selfie can also give skin and hair lightness to estimate contrast. It stays on the device and can be deleted after the test.

Caveats shown in-app: veins are hard to read on tanned skin, wrists may not match the face, the jewellery test is subjective, none of these tests is scientifically validated. Outfit ratings refine the result over time.

### 4.3 Default palette (brown hair, brown eyes, tanned/olive skin)
Most likely in the **Autumn family** (Warm, Deep or Soft Autumn).

**Before the quiz [Proposed]:** use the **neutral-warm olive** palette below, with a "Provisional — take the undertone quiz" label.

| Role | Colours (editable) | Notes |
|---|---|---|
| **Core neutrals** | Navy, warm charcoal, espresso/chocolate, camel, stone/khaki, cream/ecru, olive | Navy + warm charcoal = office neutrals; cream instead of stark white near the face |
| **Best near face** | Olive/army green, forest green, deep teal, rust/terracotta, burgundy/oxblood, cognac, camel, chambray/indigo, cream | |
| **Accents** | Mustard/ochre, brick red, petrol blue, aubergine | One piece or accessory |
| **Care near face** | Stark optic white, pastels (baby pink, mint, lilac), neon, icy grey, cool fuchsia | Fine away from the face (trousers, sneakers) |
| **If quiz = cool-olive** | Swap rust/terracotta → berry, plum; cream → soft white | |

**Science caveat (shown in "About colour"):** seasonal colour analysis comes from the consultant tradition, not controlled research. Studies and data analyses have found weak agreement between systems and with expert classifications. The narrowest real evidence is that people tend to pick warmer clothing colours for tanned skin. → **The palette is a weighted preference, never a hard filter, and your ratings can override it.**

### 4.4 Rule priority [Proposed]
When rules conflict, higher wins:
1. **Hard filters** — availability (laundry/repair/stored), occasion bans (e.g. no denim in Flemington Members), weather safety (no suede in heavy rain), "never wear" colours.
2. **Occasion dress-code requirements** — e.g. a funeral or interview calls for a white/pale shirt even though stark white is "care near face".
3. **Weather fit.**
4. **Colour harmony & pattern rules.**
5. **Personal palette.**
6. **Trends & variety.**

---

## 5. Wardrobe management

### 5.1 Taxonomy (menswear)

| Slot | Categories |
|---|---|
| **Base top** | T-shirt (crew/V/pocket), long-sleeve tee, henley, polo, casual shirt (oxford, flannel, linen, chambray), dress shirt, camp/Cuban collar shirt, singlet, sports top |
| **Mid layer** | Knit (crew, V, rollneck, mock, quarter-zip, cardigan), sweatshirt, hoodie, vest/gilet, overshirt/shacket |
| **Outer layer** | Blazer/sports coat, suit jacket (linked), bomber, harrington, denim jacket, chore/field jacket, leather jacket, trench/mac, overcoat, puffer, rain shell, windbreaker |
| **Bottoms** | Jeans (black/indigo/light), chinos, tailored trousers, suit trousers (linked), wide-leg/pleated trousers, cargos, shorts (tailored, chino, swim, gym), track pants |
| **Footwear** | White leather sneakers, other sneakers, runners, loafers, derbies, oxfords, Chelsea boots, other boots, boat shoes, sandals/slides, thongs |
| **Formal sets** | Suit (jacket + trousers linked), dinner suit |
| **Accessories** | Belt, watch, sunglasses, hat (cap, bucket, wide-brim, panama, beanie), tie, bow tie, pocket square, scarf, bag, jewellery |
| **Activity-specific** | Gym kit, swimwear |

**Out of scope for v1 [Proposed]:** socks, underwear, sleepwear. Sock advice appears as a text tip only ("socks: match trousers").

### 5.2 Per-item metadata

| Field | Values | Used for |
|---|---|---|
| Photos | Front (required), back (optional), details (optional) | Display, colour |
| Name | Auto-suggested ("Navy oxford shirt") | Display |
| Slot / category | §5.1 | Generation |
| Colours | Primary, secondary, accent (hex, name, L*, chroma, hue, warm/cool) | Colour scoring |
| Pattern / scale | Solid, stripe, check/plaid, gingham, houndstooth, herringbone, graphic, floral, camo, texture-only / small–medium–large | Pattern rules |
| Back detail | None, print/graphic, pleat/yoke, vent, embroidery | Display, formality cap |
| Material / weight | Cotton, linen, wool, merino, cashmere, denim, leather, suede, technical… / light–mid–heavy | Weather, texture |
| Warmth | 0–5, auto from §7.2 defaults, editable | Temperature fit |
| Weather tolerance | Rain-OK, wind-resistant, avoid-rain (suede), breathable | Weather rules |
| Formality | 1–5 range (1 gym/lounge → 5 black tie) | Dress code |
| Seasons | Multi-select | Soft filter |
| Fit | Slim/regular/relaxed/oversized; designed-to-be-untucked flag | Styling rules |
| Leather colour / metal | Black, dark brown, mid brown, tan/cognac, burgundy, none / silver, gold, gunmetal | Leather & metal matching |
| Styling variants | §5.4 | Display + generation |
| Status (v2 laundry) | Clean, worn ×n, in wash, repair, stored | Availability |
| Last worn / times worn | Auto | Variety |
| Favourite / rating | ★, 1–5 | Preference |
| Price (optional) | AUD | Cost-per-wear (v2) |
| Needs ironing [Proposed] | Yes/no, guessed from material (linen and dress cotton → yes; knits and tees → no) | Rush mode, prep time |
| Comfort [Proposed] | Tags: itchy, tight collar, restrictive, sweaty, easy · score 1–5 | Comfort modifier |
| Location [Proposed, v2] | Home (default), work, gym bag, partner's, suitcase, custom | Hard filter |
| Condition [Proposed, v2] | New, good, worn, tired (+ optional damage photo) | Formality cap, retirement |
| Source [Proposed] | Photo, product-image, demo | Display, demo removal |
| Notes | Free text | Search |

### 5.3 Adding items
**Single item:**
1. **+** → Camera, Photo Library, or **Shop image** (screenshot/product photo, with a crop step; flagged `source: product-image`, with a later prompt for a real back photo).
2. Tip card: iOS Lift Subject / plain background / white paper for colour calibration.
3. **Front** photo → "Add back photo?" (Skip allowed).
4. Optional paper calibration tap; auto-extract colours; rule-based suggestions for category, warmth, formality and ironing.
5. Quick-confirm form with big tappable chips (no dropdowns).
6. Optional styling variants.
7. Save → back to grid, "Add another" shortcut.

**Wardrobe sprint (batch) [Proposed]:**
1. Choose many photos at once, or shoot front → back → next item in a loop.
2. Each item becomes a **draft** with colours extracted, stored in the **Inbox**.
3. The Inbox shows drafts as swipe cards: one tap confirms the category, optional chips for the rest, then the next card.
4. **Drafts are left out of generation** until confirmed. The Wardrobe header shows "42 ready · 18 in Inbox".
5. After a sprint, prompt "Back up these photos now?" (§10.1).

### 5.4 Front & back
- **Why:** back prints/graphics, pleats, yokes, vents; fit/length; outfits are seen from behind at events and nights out.
- **Display:** tap a card to flip (3D flip); "Show backs" toggle flips all pieces; desktop shows both side-by-side.
- **Logic:** a bold back print counts as a bold pattern and caps formality at ≤ 2 unless a jacket covers it.

### 5.5 Styling variants

| Garment | Variants | Default rule |
|---|---|---|
| Long-sleeve shirt | Sleeves down; forearm roll; **master roll** (cuff flipped to just below the elbow, sleeve folded over it); above-elbow roll | Down: formality ≥ 4, cool, interviews, funerals. Forearm/master roll: feels-like ≥ 20°C or smart-casual/casual; master roll = default polished roll. Above-elbow only for hot/hands-on |
| Shirt tuck | Tucked; half/French tuck; untucked | Tucked: tailored trousers + belt, formality ≥ 3. Untucked only if flagged "designed to be untucked". French tuck: casual with high-rise/wide-leg |
| Shirt buttons | All (with tie); top undone; two undone | Tie → all; no tie → top undone; two undone → casual, ≥ 24°C |
| Shirt as layer | Open over a tee | Casual, 17–24°C |
| Knit | Over collared shirt (collar out); alone | Over shirt: smart-casual, 10–17°C |
| Polo | Tucked / untucked | Tucked with tailored trousers; untucked with shorts |
| Trousers/jeans | Full; cuffed once; pinrolled | Cuffed: casual with sneakers/boots, warmer months; never with suits |
| Blazer/jacket | Buttoned (top of 2, middle of 3, never bottom); open; sleeves pushed (unstructured only) | Buttoned standing at formal events |
| Outerwear | Worn / **carry** ("bring for later") | Carry when evening feels-like is ≥ 6°C colder than the start |
| Tie | Four-in-hand, half-Windsor; tie bar | By collar & formality |
| Hat/sunglasses | Wear / bring | UV rules §7.4 |

Custom variants: name, formality change, warmth change, optional photo of you wearing it.

**How-to cards [Proposed]:** every variant instruction on an outfit card links to a 3–4-step illustrated guide (simple SVG line drawings, one line of text per step, bundled with the app and offline). v1 covers the top 5: **master roll, forearm roll, French tuck, collar out over a knit, cuffing jeans**; the rest come in v2. Your own photo of a variant on a specific item replaces the drawing.

---

## 6. Context inputs

### 6.1 Weather & time window
- Auto-fetch on open; summarise the **outfit window**: min/max feels-like, max rain %, max gusts, peak UV, whether it runs past sunset.
- Window picker: All day / Morning / Afternoon / Evening / Custom; "Coming home late?" adds evening hours.
- Toggles: Mostly indoors · Lots of walking/public transport · Driving · Outdoors all day.

### 6.2 Occasions

**v1 seed set [Proposed]:**

| Occasion | Formality (1–5) | Key rules |
|---|---|---|
| Office (**yours: business casual**) | 3–4 | Chinos/tailored trousers, collared shirt or fine knit, loafers/derbies/clean leather sneakers; no shorts/graphics |
| Office — corporate | 4 | Suit or trousers + blazer, collared shirt, leather shoes, tie optional |
| Uni / study | 2 | Comfort; layers for air-con |
| Casual day / errands | 1–2 | Weather-led |
| Brunch / café | 2–3 | Melbourne café smart-casual: elevated basics, layering, tonal/darker palette |
| Date night | 3 (3–4 nice restaurant) | One considered piece; darker evening palette; enclosed shoes |
| Bar / pub / club night | 2–3 | Enclosed shoes; no thongs/singlets/activewear; darker palette |
| Gym / sport | 1 | Activewear; palette mostly ignored; UV rules outdoors |
| Beach / pool | 1 | Swimwear + cover shirt + slides; hat + sunglasses when UV ≥ 3 |
| BBQ / backyard | 1–2 | Shorts/linen when warm; evening layer |
| Wedding | asks code | §7.5 |
| Races | asks Members/General | §7.5 |
| Funeral | 4 | Dark suit (charcoal/navy/black), white/pale shirt, dark plain tie, dark shoes; no bright colours |
| Job interview | 4 (or one above company norm) | Sleeves down, tucked, navy/charcoal/white/light blue, polished leather |

**Ready-made extras (add from a list):** formal dinner/gala, Christmas/work party, footy (AFL), concert/festival, travel day, family dinner, religious service, work from home, custom (name, formality range, required/banned items, palette mood).

**Multi-occasion days — v2:** pick 2–3 in order (e.g. Office → Date night); generator targets the highest formality and suggests swaps (remove tie, roll sleeves).

**Wedding party role [Proposed]:** the Wedding occasion asks "Guest or wedding party (groomsman/best man)?". Wedding party skips generation, since the couple decides the outfit, and just records what you wore. Hired suits are marked "hired" so they're not added to the wardrobe.

### 6.3 Daily-flow inputs [Proposed]
- **Smart default occasion:** count the occasions you pick by weekday and part of day (morning, afternoon, evening). On open, pre-select the most common for now and generate straight away. A "Not right? change" chip sits under it.
  - *Not using iOS Shortcuts/URL launch:* it would open Safari instead of the Home Screen app, and their storage is separate.
- **Night-before mode:** after 7pm (editable), Today offers "Plan tomorrow". It generates from tomorrow's forecast and saves the outfit plus a forecast snapshot. On the next morning's open, it compares with the fresh forecast. If the worst-case feels-like moved by 3°C or more, or the rain chance crossed 40% or 60%, it shows a "Forecast changed" banner with a one-tap fix (e.g. swap in the rain shell). Otherwise it shows "Your planned outfit ✓".
- **Mood chip (optional):** Sharp · Relaxed · Low-key · Confident · Cosy. Feeds the modifier framework (§7.12).
- **Rush toggle — "Running late":** penalises items that need ironing and aren't pressed (v2 pressed status), and favours simpler outfits (fewer pieces, no tie unless required). In normal mode the outfit shows a prep time, e.g. "~6 min: iron shirt".
- **Safe ↔ Surprise dial:** sets the randomness of the generator, how strongly palette and trend count, and a bonus for never-worn-together pairings. Formal occasions cap it at Safe. Defaults to Safe until there are about 10 preference signals (§7.13).
- **Melbourne events (`events.json`, editable):** Derby Day (black-and-white tradition), Melbourne Cup (first Tuesday of November; yellow rose), Oaks Day, Stakes Day, AFL Grand Final weekend, Christmas parties, Australian Open (January), Melbourne Fashion Festival. Each has a date rule, a preset occasion and dress code, and an optional palette override. A week out, Today shows a hint ("Derby Day Saturday: plan an outfit?"). The v2 planner adds these to the calendar. Confirm dates each year.

---

## 7. Outfit generation rules

### 7.1 Pipeline
1. **Required slots:** base top + bottom + shoes always. Mid/outer per temperature. Accessories optional (belt required if tucked into trousers with belt loops; hat/sunglasses by UV).
2. **Hard filters** (§4.4 level 1).
3. **Build candidates:** pick an anchor (locked item, else a high-scoring top or bottom), then fill other slots by sampling top-N candidates weighted by score (softmax "temperature" so rerolls vary).
4. **Score** whole outfits (§7.7); generate 30–100 candidates, show the best, keep 2 alternates ready.
5. **Explain:** top 3 reasons + warnings ("Rain 70% after 3pm — bring the shell").

### 7.2 Warmth: what counts [Proposed]
**Only clothing worn on the body counts toward the warmth total.** Shoes and most accessories count 0; scarf, beanie and gloves count +1 each.

Default warmth by category (editable per item):

| Warmth | Items |
|---|---|
| 0 | Singlet, all shorts, swimwear |
| 1 | T-shirt, polo, light shirt (linen/oxford/dress), jeans, chinos, trousers, track pants, rain shell |
| 2 | Flannel/heavy shirt, light knit, sweatshirt, overshirt, denim/chore/bomber/harrington jacket, blazer, trench/mac, heavy wool trousers |
| 3 | Heavy knit, hoodie, leather jacket, quilted jacket |
| 4 | Wool overcoat |
| 5 | Puffer |

### 7.3 Temperature bands (worst-case feels-like across the outfit window)
Melbourne context: January mean max ≈ 27°C, July mean max ≈ 14–15°C with lows ≈ 6–7°C; spring is most changeable, with 10–15°C swings within a day common.

| Feels-like °C | Target warmth total [Proposed, recalibrated] | Typical outfit |
|---|---|---|
| ≥ 30 | 1–2 | Linen/cotton short-sleeve or tee + shorts or linen trousers; light colours outdoors |
| 24–29 | 1–2 | Tee/polo/camp shirt; shorts OK casual; long-sleeve shirts rolled |
| 19–23 | 2–3 | Long-sleeve shirt (roll option), or tee + light overshirt; chinos/jeans |
| 14–18 (Melbourne default) | 3–5 | Shirt + light knit, or tee + jacket; carry layer |
| 9–13 | 5–7 | Knit + jacket/coat; heavier trousers; boots OK |
| 4–8 | 7–9 | Wool knit + overcoat/puffer; scarf optional |
| < 4 | 9+ | Layered base + knit + insulated coat; beanie/scarf/gloves |

**Modifiers:**
- **Day–evening swing:** feels-like range across window ≥ 6°C → add a removable "carry" layer; ≥ 10°C → required.
- **Rain:** max probability ≥ 40% → prefer rain-OK outerwear, avoid suede/light canvas sneakers; ≥ 60% → require water-resistant outer or umbrella reminder, hard-ban suede; ≥ 80% or > 2 mm/h → suggest boots/leather.
- **Wind:** gusts ≥ 40 km/h → prefer windproof outer; cap/beanie instead of wide-brim hat.
- **Mostly indoors [reworded]:** choose base top, mid layer and bottoms for an indoor 21°C; choose outerwear for the outdoor feels-like during the travel times at the start and end of the window.
- **Active day [reworded]:** with "lots of walking/public transport" on, treat feels-like as 3°C warmer (you'll heat up), so fewer/lighter layers are suggested.

### 7.4 Sun safety (SunSmart, Australia)
- Sun protection whenever **UV ≥ 3** (in Victoria typically mid-August to end of April), even cool/cloudy days.
- UV bands: Low 1–2, Moderate 3–5, High 6–7, Very High 8–10, Extreme 11+.
- UV ≥ 3 and > 15 min outdoors → sunglasses + "sunscreen" chip.
- UV ≥ 6 at outdoor occasions (beach, BBQ, races, sport, festival) → suggest wide-brim/bucket hat (caps don't cover ears/neck).
- UV ≥ 8 with long outdoor exposure → prefer lightweight long sleeves/collars.
- Show "sun protection times" (hours with UV ≥ 3) from hourly data.

### 7.5 Australian dress codes (editable data)

**Flemington (VRC) Spring Racing Carnival**
- **General admission:** no formal dress rules, but people dress up → default suit, or blazer + tailored trousers.
- **Members (men):** suit or tailored trousers (tailored chinos OK; tailored shorts at/below knee OK) + sports coat/blazer + collared dress shirt + **tie or bow tie** + dress shoes.
- **Banned in Members:** denim, runners, shorts above the knee, ripped clothing, casual jackets (parkas, windbreakers, denim jackets).
- **Summer Members code (Dec–Mar):** collared shirt (short sleeves OK), tie still required, jacket optional.
- **2026 trend notes:** double-breasted, roomier late-80s/early-90s silhouettes, pleated higher-waisted trousers; colour via tie/pocket square/shirt; yellow rose on Cup Day.
- Re-check the VRC "What to wear" page before each Carnival.

**Weddings (invitation wording)**

| Code | Men | Season notes |
|---|---|---|
| Black tie | Dinner suit, black bow tie, polished/patent black shoes | |
| Formal / lounge suit | Matching dark suit (navy/charcoal/grey) + shirt + tie | Daytime/outdoor: mid-grey, lighter blue, summer-weight wool |
| Cocktail | Suit, tie optional (lean tie for evening) | Summer: stone, pale grey, light blue, linen blends; loafers OK |
| Smart casual | Blazer optional, chinos/tailored trousers, collared shirt | Linen shirts in summer |
| Beach formal | Linen-blend tailoring, loafers, no tie | |
| No code stated | Default to cocktail | |

Universal guest rules: no white/cream suits; white shirt fine; avoid all-black at day weddings unless formal evening; don't outshine the wedding party; season changes the fabric, not the formality.

### 7.6 Colour harmony
**Neutrals [Proposed — explicit list replaces "chroma < ~12"]:** an item counts as neutral if its primary colour's *named swatch* is one of: black, white, off-white, cream/ecru, grey (light/mid), charcoal, navy, indigo/denim, chambray, khaki/stone, beige, camel, tan/cognac, brown, espresso, olive. Neutrals don't break harmonies. (Olive and navy still score in the personal palette — §7.7 — because that's a separate component.)

Harmony on hue angle (LCh) of non-neutral visible pieces:

| Harmony | Definition | Score |
|---|---|---|
| Neutral-only | All neutrals with value contrast | High (safe default) |
| Tonal/monochrome | One hue family (±15°) at ≥ 2 lightness levels (ΔL* ≥ 15) | High; Melbourne-friendly |
| Analogous | Hues within 30–60° | High |
| Complementary | ~180° ±25°, one dominant + one accent (navy + rust, olive + burgundy) | High if one is muted/dark; medium if both saturated |
| Split-complementary | Base + ~150°/210° | Medium-high |
| Triadic | ~120° apart | Medium; only if ≥ 2 muted |
| Clash | 60–150° apart, both high-chroma, no neutral buffer | Low |

- **Colour count:** ≤ 3 non-neutrals (target 1–2); penalty at 3, heavy at 4+.
- **One statement piece max** (high chroma); rest muted/neutral.
- **Value contrast:** top vs bottom ΔL* ≥ 15 unless intentional tonal. Medium-contrast default: avoid black + optic white near the face unless rated highly.
- **Light top / dark bottom:** small bonus.
- **Seasonal mood (soft):** summer lighter/brighter; winter deeper/earthier; the light ↔ dark slider sets the overall bias (default 35, leaning lighter).
- **Leather & metal:** belt matches shoes (same family, similar shade and finish); never black + brown in smart/formal; relaxed with sneakers/canvas; buckle metal matches watch; watch strap follows shoes/belt where possible.
- **Socks (tip only):** with tailoring match trousers; casual free/no-show.

### 7.7 Scoring (0–100, weights editable in Advanced)

| Component | Weight | How |
|---|---|---|
| Weather fit | 25 | Warmth total vs band; carry layer for swing; rain/wind/UV rules |
| Colour harmony | 25 | §7.6 |
| Personal palette | 15 | Near-face items (tops, knits, scarves, outer collars) ×2: + if "best", − if "care"; trousers/shoes ×0.5 |
| Formality coherence | 10 | All items within ±1 of target; penalise mixed extremes |
| Pattern & texture | 10 | §7.8 |
| Variety / recency | 10 | Penalise items worn recently (tops 5 days, bottoms 2, shoes 1, whole outfit 14); bonus for under-worn favourites |
| Learned preference | 5 → 15 | Grows with preference signals (full at ~50, see §7.13); boosts liked pairs/colour combos |

**Normalisation [Proposed]:** each component scores 0–1; final score = Σ(weight × component) ÷ Σ(weights) × 100. Weights can change (e.g. learned preference growing) without the total exceeding 100.

### 7.8 Pattern & texture
- Max **one bold pattern**. Two patterns only if they differ in **scale and type** and share a colour.
- Same type + same scale adjacent → strong penalty.
- Patterned shirt → solid/textured tie; plain shirt → patterned tie OK.
- Cool weather: ≥ 2 textures (knit + denim + suede) → bonus. Very shiny + very matte in tailoring → flag.
- Graphic tees and bold back prints count as bold patterns.

### 7.9 Melbourne / Australian style pack (editable, toggleable)
- **Baseline:** (weighted by the light ↔ dark slider; at your default of 35 it's a light influence) darker, layered, tonal palette (black/indigo denim, charcoal, navy, black tee under layers, trench/mac), café smart-casual, knitwear. (A style tendency, not a fact.)
- **2025–26 trend bonus (small, toggle):** relaxed/unstructured tailoring; wider-leg, pleated, higher-rise trousers; earth tones; Chelsea boots (black polished evening, chocolate suede weekend); minimal leather dress sneakers; boxy short-sleeve linen shirts in summer; double-breasted for races/events.
- **Summer norms:** linen, camp collars, shorts when casual, loafers/boat shoes; thongs for beach/very casual only.
- **Venue norms:** enclosed shoes for clubs/nice restaurants; activewear only for gym/post-gym café.

### 7.10 Reroll & lock behaviour [Proposed — defined]
- **Reroll one slot:** replaces the item with the best-scoring alternative for that slot **given the other pieces currently shown**, sampled from the top candidates so repeated rerolls vary. Items already shown in that slot this session are skipped until the list is exhausted.
- **Locked pieces never change** and are always part of the scoring context, so a reroll can't clash with them.
- **Back (undo):** each slot keeps its own history; swiping back steps through it.
- **Reroll all:** regenerates every unlocked slot.
- A reroll can change the **variant** (e.g. sleeves down → rolled) as well as the item.

### 7.11 When nothing fits [Proposed]
If hard filters + rules leave no complete outfit, relax in this order, stopping as soon as an outfit exists:
1. Ignore variety/recency.
2. Ignore trend bonus and personal palette.
3. Relax pattern rules.
4. Widen formality by ±1.
5. Show the best **partial** outfit with a "Missing" banner, e.g. "No rain-safe smart shoes — suggestion: dark leather derbies".

Hard filters (§4.4 level 1) are **never** relaxed automatically; a toggle "include worn/not-yet-washed items" lets you override laundry status.

### 7.12 Modifier framework [Proposed]
Every context tweak is a **modifier** in one shared format, so the scoring stays at 100 and every tweak can be explained:

```
modifier = {
  id, label,                          // shown in "Why this?"
  weightDeltas: { comfort:+10, variety:-10, ... },   // re-normalised to 100
  bandOffsetC: number,                // shifts the temperature band (e.g. active +3, cycle +5)
  hardFilters: [rule],                // extra exclusions (e.g. cycle: no light wide-leg trousers)
  itemBonuses: [{match, points}],     // e.g. mood Sharp: tucked variants +; formality +
  limits: { maxWeightDelta: 15, maxBandOffsetC: 6 }
}
```

- **Active modifiers are added together, then clamped.** The total band shift is clamped to ±8°C (including the personal temperature offset, §4.1), each weight to 0–40, and the score is always normalised to 100 (§7.7).
- **v1 modifiers:** Mostly indoors, Active day, Rush, Mood (×5), Safe ↔ Surprise, Comfort day.
- **v2 modifiers:** Commute (walk, tram/train, drive, cycle), Proportion, Who saw it (audience-aware recency).
- Modifiers are JSON in `rules`, so new ones need no code changes unless they introduce a new kind of rule.
- "Why this?" lists every active modifier and what it changed.

### 7.13 Preference-signal model [Proposed]
All taste feedback goes into one `signals` store and one learned model:

| Signal | Weight | Notes |
|---|---|---|
| 👍 on an outfit | +1.0 | |
| 👎 with a reason | −1.0, targeted | Reason sends it to colour, warmth (also nudges the temperature offset), formality or a specific item |
| "Wear this" | +0.5 | |
| Duel win / loss | +0.5 / −0.5 | Outfits in a duel differ in one factor, so that factor gets the credit |
| Ask-a-mate vote (v2) | +1.0 | |
| Guest pick (Later) | +0.5 | Optional, off by default |
| "Never with this" | Hard pair ban | |

- **What's learned:** scores for colour pairs, item pairs, harmony types, variant preferences (e.g. you like the master roll), and the mood → outfit-feature mapping. Use simple Elo-style updates, with older signals counting less over about 90 days.
- **Learned preference weight** (§7.7) = 5 + min(10, signals ÷ 5), so it reaches 15 at about 50 signals.
- **Cold start:** onboarding offers **5 quick outfit duels** built from the first items you add. Until there are about 10 signals, the dial stays at Safe and "Why this?" says "Still learning your taste".

---

## 8. Screens & interactions

### 8.1 Today (home)
- **Header:** Windsor, weather icon, actual/feels-like, mini hourly strip (temp, rain %, UV) for the window, sun-protection times.
- **Occasion chips** (recent + favourites), window selector; auto-generates on open with the last-used occasion.
- **Outfit stack** (v1 display): cards in body order — hat → outer → mid → top → belt → bottom → shoes → accessories. Each card: photo, name, **variant instruction** ("sleeves: master roll · tucked").
- **Per-card:** swipe left/right = reroll/back; tap = flip front/back; long-press = detail sheet (lock 🔒, pick a specific replacement, change variant, "not today", "never with this"); lock icon.
- **Global:** Reroll all (keeps locks), Undo, Save, **Wear this** (logs wear), 👍/👎 with optional reason (colour, too warm/cold, too formal/casual, don't like item).
- **"Why this?"** panel: harmony type, palette matches, warmth vs target, rules applied, warnings.
- **Alternates row:** 2–3 thumbnails. **"Bring" tray:** umbrella, carry jacket, sunglasses, hat.
- Reroll gives a **satisfying animation** (card slide/flip). *(iPhone web pages can't trigger vibration, so no haptics.)*

### 8.2 Screens list
| # | Screen | Phase |
|---|---|---|
| 1 | Onboarding: welcome → **Add to Home Screen** → profile → undertone quiz → palette preview → guided first 10 items (3 tops, 2 bottoms, 2 shoes, 1 mid layer, 1 jacket, 1 belt) | v1 |
| 2 | Today | v1 |
| 3 | Wardrobe: slot tabs, filters (category, colour, formality, season, status), search, sort, **Inbox** tab for drafts, backup risk indicator in header | v1 |
| 4 | Item detail/edit: flip, colours (edit/eyedropper), chips, variants, stats | v1 |
| 5 | Add item | v1 |
| 6 | Profile & colouring: attributes, quiz, palette editor (drag swatches between best/neutral/accent/care), "About colour" | v1 |
| 7 | Settings & data: location, units, storage usage, persist status, export/import ZIP, demo wardrobe, attribution, reset | v1 |
| 8 | Outfits: saved, history | v2 |
| 9 | Laundry | v2 |
| 10 | Planner / calendar | v2 |
| 11 | Insights | v2 |
| 12 | Rules & occasions editor | v2 (v1 edits occasions via JSON in Settings → Advanced) |

### 8.3 iPhone & desktop UX
- Bottom tab bar: Today · Wardrobe · Add · Profile · Settings (Outfits replaces Profile in tab bar at v2; Profile moves under Settings).
- ≥ 44 px touch targets; safe-area insets; `display: standalone`; apple-touch-icon & splash; dark mode; works offline.
- **Accessibility basics [Proposed]:** text labels on icon buttons, colour names shown next to swatches (not colour alone), respects reduced-motion.
- Desktop (light use: occasional basic edits): the same app in a responsive 2-column layout (list | detail) above ~900 px, with shortcuts R reroll, L lock, F flip. No drag-and-drop or bulk editor in v1 (the bulk editor is Later).

### 8.4 v2 details (summary)
- **Laundry:** wears-before-wash per category (tee 1, shirt 1–2, jeans 6–10, knit 3–5, jacket 10+); auto "needs wash"; bulk mark clean; excluded from generation.
- **History & favourites:** date, occasion, weather snapshot, outfit, rating, optional selfie; wear-again respecting variety.
- **Planner:** future events; uses forecast up to ~7–16 days, Melbourne monthly averages beyond, re-checks closer; warns on repeats or laundry conflicts.
- **Insights:** cost-per-wear, most/least worn, forgotten (60+ days), colour distribution vs palette, gaps, formality coverage.
- **Style this item:** generate around a chosen garment.
- **Weather memory:** a "From your history" row on Today shows up to 3 outfits rated 👍 at a similar feels-like (±2°C), with similar rain/wind and the same occasion type. All their pieces must be clean.
- **Laundry drying forecast:** a card on the Laundry screen scores the next 7 days for line-drying (low rain chance, sun, breeze, moderate humidity; add `relative_humidity_2m` to the request) and combines that with what's running low ("3 work shirts left · Thursday is dry and breezy").
- **Item location:** a "Where am I getting dressed?" selector, with items elsewhere excluded by a hard filter ("3 favourites are at work").
- **Condition & retirement:** tired items are capped at formality 2. Retiring archives the item and adds a "replace with…" entry (category, colour, outfit count) to a shopping list.
- **Ask a mate:** a canvas image of 2–3 outfits labelled A/B/C, sent via the Web Share API. You tap the winner in the app afterwards (a signal, §7.13).
- **Outfit duel game:** an optional 60-second "this or that" session, offered occasionally.

---

## 9. Data model
- `profile`: attributes, undertone {value, confidence, provisional}, contrast, palette {neutrals[], best[], accents[], careNearFace[], never[], love[]}, style sliders, weights, thresholds, home location.
- `items`: id, photos {front, back?, details[]}, thumbnails, §5.2 metadata, variants[], status, wear counters, timestamps.
- `outfits`: id, items[{itemId, variantId}], occasion, createdAt, source (generated/manual), score breakdown, saved, rating, tags.
- `wearLog`: date, outfitId, weather snapshot, occasion, rating, notes, photo?
- `occasions`: id, name, formality range, required/banned rules, palette mood, default window (seeded from §6.2).
- `rules`: dress codes (§7.5), harmony params (§7.6), warmth defaults & bands (§7.2–7.3), scoring weights (§7.7) — all JSON, editable.
- `weatherCache`: fetchedAt, payload.
- `settings`: units, theme, backup reminder, demo-data flag, attribution, `lastExportAt`, `changesSinceExport`, night-before start time, dial position.
- `profile` additions: `tempOffsetC`, drape-test answers, selfie (optional; deletable).
- `drafts`: Inbox items (same shape as `items`, `status: draft`).
- `signals`: id, type (§7.13), weight, target (outfit/item pair/colour pair/factor), timestamp.
- `modifiers`: §7.12 definitions (seeded JSON, part of `rules`).
- `events`: Melbourne event definitions (§6.3).
- `occasionStats`: counts by weekday × part of day (smart default).
- `plannedOutfit`: tomorrow's outfit + forecast snapshot (night-before mode).
- Setup marker in localStorage (for detecting wiped data, §3.7).
- `schemaVersion` + migration function (needed for ZIP imports).

### 9.1 Demo wardrobe for testing [Proposed]
A **"Load demo wardrobe"** button in Settings adds ~25 placeholder items (flat-colour SVG silhouettes with realistic metadata: navy oxford, white tee, olive overshirt, charcoal knit, indigo jeans, stone chinos, navy suit, tan Chelsea boots, white sneakers, black derbies, brown belt, etc.). Lets the generator, reroll and weather logic be tested before any photos exist. "Remove demo items" deletes only those flagged `demo: true`.

---

## 10. Privacy, security & backup

### 10.1 Backup risk meter [Proposed]
Settings and the Wardrobe header show something like "Last backup 34 days ago · 12 new items not backed up". It escalates gently: grey at 5+ changes, amber at 15+ changes or 30 days, red at 40+ changes or 60 days. One tap starts an export (§3.3). It replaces the plain monthly reminder.

### 10.2 Privacy
- No accounts, analytics or trackers; photos stay in IndexedDB.
- Network calls: Open-Meteo only in v1 (later: optional model downloads / GitHub sync), each listed in Settings.
- Export ZIP contains personal photos → reminder to keep it in private storage.
- Later GitHub sync: fine-grained token limited to one *private* data repo, stored locally, revocable; never commit to the public app repo.

---

## 11. What competitors do (and our edge)

| App | Worth copying | Gap we fill |
|---|---|---|
| Whering | Free unlimited items, shuffle, daily picks, planner, cost-per-wear | Its shuffle is criticised as near-random → our scoring + explanations |
| Acloset | Weather + schedule outfits, calendar | Free tier capped at 100 items → ours unlimited & local |
| Stylebook | Fast import, outfit canvas, stats, packing | Manual weather tags → live weather |
| Indyx | Analytics, AI tagging | Styling is manual/paid → automated |
| Cladwell | "One great outfit a day" simplicity | — |

**Our differentiators:** colouring-aware scoring with undertone quiz · per-garment styling variants in the output · front/back awareness · Australian dress-code tables (Flemington, wedding wording, SunSmart) · Melbourne day-to-evening swing logic · free, private, local-first.

---

## 12. Decisions made during refinement [Proposed defaults]
| Question | Default |
|---|---|
| Should palette/pattern rules block outfits? | **No** — they only rank. Only hard filters block (§4.4). |
| Track socks/underwear? | **No** in v1; sock tip text only. |
| Outfit display style? | **Stacked cards** in v1; flat-lay collage later. |
| Phone ↔ computer sync? | **ZIP export/import** in v1; GitHub sync later. |
| Background removal? | **iOS Lift Subject** tip in v1; in-app remover later. |
| AI auto-tagging in v1? | **No** — rules + manual chips. |
| Multi-occasion days? | **v2**, single outfit + swap suggestions. |
| Which ideation picks go into v1? | Synthesis picks 1–10: wardrobe sprint/Inbox, backup risk meter, night-before mode, smart default occasion, temperature offset, paper calibration, mood, how-to cards (top 5), Melbourne events data, selfie drape test (optional quiz step). Plus Safe ↔ Surprise dial, rush toggle, add from shop image. |
| How do context tweaks combine? | One modifier framework (§7.12), clamped and normalised. |
| How does the app learn taste? | One preference-signal model (§7.13), with 5 onboarding duels for cold start. |
| Groomsman / best man? | Log-only wedding-party mode (§6.2). |

## 13. Answers to the open questions
| Question | Answer | Effect on the build |
|---|---|---|
| Undertone | **Olive**, warm vs cool undecided | Start with the neutral-warm olive palette, marked provisional; the quiz and the selfie drape test settle warm-olive vs cool-olive |
| Workplace dress code | **Business casual** | Office occasion defaults to business casual (formality 3–4) |
| Wardrobe size | **About 60 items at most** | No AI tagging (manual chips are quick at this size); performance is easy; onboarding's first 10 items + wardrobe sprint covers it |
| Style lean | **Lighter, but wears both** | Light ↔ dark slider defaults to 35; Melbourne dark baseline has a light influence |
| Desktop use | **Occasional basic edits only** | Simple responsive layout; desktop bulk editor moved to Later; ZIP export/import moves data |
| App name | **OutfitPicker** | Used for the manifest, Home Screen icon label and page title. Theme colours can come from your palette (e.g. olive/cream/navy) |

---

## Caveats
- Colour analysis is a heuristic; palette defaults are informed guesses and must stay overridable. Several olive-skin palette sources are commercial colour-analysis sites.
- Open-Meteo free tier: non-commercial, no uptime guarantee → cache + manual override.
- Storage durability depends on Home Screen install **and** regular ZIP backups.
- Dress codes (VRC, venues) change — keep as editable data and re-check.
- Trend sources are mostly retailer/lifestyle blogs; keep the trend bonus small and switchable.
- Windsor coordinates are approximate; confirm in the build.

## Key sources
- Open-Meteo API docs — https://open-meteo.com/en/docs · BOM model status — https://open-meteo.com/en/docs/bom-api
- WebKit storage policy — https://webkit.org/blog/14403/updates-to-storage-policy/
- iOS Safari PWA notes — https://progressivewebapps.com/platforms/ios-safari/
- @imgly/background-removal — https://github.com/imgly/background-removal-js
- Transformers.js — https://huggingface.co/docs/transformers.js/index · Marqo fashionCLIP — https://huggingface.co/Marqo/marqo-fashionCLIP
- VRC What to Wear — https://www.vrc.com.au/visit-us/plan-your-visit/what-to-wear/ · VRC 2026 trends — https://www.vrc.com.au/latest-news/catwalk-to-carnival/
- Climate of Melbourne — https://en.wikipedia.org/wiki/Climate_of_Melbourne
- SunSmart — https://www.sunsmart.com.au/
- Colour analysis overview & critique — https://en.wikipedia.org/wiki/Color_analysis
- Olive-skin menswear palettes — https://www.palettehunt.com/colors/best-colors-for-men-olive-skin
- Wedding dress codes (AU) — https://suitsociety.com.au/blogs/news/lounge-suit-cocktail-smart-casual-dress-codes · https://whattowear.com.au/weddings/summer/
- Belt/shoe matching — https://myrqvist.com/en-us/blogs/journal/matching-belt-and-shoes
- Sleeve rolling — https://www.tailorstore.com/how-to-roll-up-your-sleeves
- Wardrobe app comparisons — https://drobestyle.com/blog/best-wardrobe-apps
