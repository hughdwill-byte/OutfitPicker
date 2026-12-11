# Decisions made while building v1

Where the spec was silent, ambiguous, or the build prompt and spec pulled different ways, I took the simplest reading and noted it here. `docs/SPEC.md` remains the source of truth.

## Structure & storage

- **Extra file `js/ui-common.js`.** Shared UI state and helpers (element builder, sheets, chips, toasts, lazy photos). Keeps the screen files from importing each other.
- **Drafts are items with `status: 'draft'`**, not a separate store. The Inbox is a filtered view. One table, one backup format.
- **One key–value table (`kv`)** holds settings, profile, the editable JSON data (`data:occasions`, `data:rules`, …), occasion stats, the planned outfit and the weather cache. Fewer tables, simpler migrations/backups.
- **Photos are a separate table** keyed by item + side (front/back/detail/variant), so the wardrobe grid never loads full images. Full image ≤1200 px JPEG q0.8, thumbnail 300 px.
- **Schema version 1 with an empty migration map** ready for v2 fields (laundry, location, condition). Unknown fields on items are kept on import.
- **Rules are copied into IndexedDB on first run** and edited there (Settings → Advanced). "Reset" re-fetches the shipped file. Shipped JSON changes don't overwrite local edits automatically — deliberate, so edits aren't silently lost.
- **Wiped-data detection:** a `localStorage` marker is written at setup; marker present + empty database ⇒ "wardrobe missing, import your backup" screen.

## Generator

- **Tag matching.** Rules refer to tags derived from each item (`cat:`, `slot:`, `mat:`, `pat:`, `col:`, plus `neutral`, `smart`, `rain-ok`, `leather-shoe`, …). Occasions/dress codes are pure data: `require` (any-of groups), `ban`, `slotOnly`, `onlyColours`, `preferColours`, `forceVariants`, seasonal overrides.
- **Score components** follow §7 with an added **`style`** component (weight 5) that carries trend, Melbourne-baseline and mood/modifier bonuses, and a **`comfort`** component at weight 0 by default that modifiers (comfort day, rush, active) raise. Totals are normalised to 0–100; the test suite checks this for all 4096 modifier combinations.
- **Relaxation:** if no candidate reaches `minAcceptableScore` (45, in `rules.json`), soft rules relax in four steps; hard filters (never-wear colours, banned items, dress-code bans) are never relaxed. If a slot still can't be filled, a partial outfit with a "Missing" banner and a shopping suggestion is shown.
- **`restrictedTags`:** swimwear only for beach, activewear only for gym/casual — stops swim shorts turning up at 12 °C.
- **Shorts** need feels-like ≥ 20 °C (`shortsMinFeels`) except where an occasion allows them at any temperature (beach, gym).
- **Carry layers:** a jacket/outer is "carry" (shown as *bring*) when the day swings but the wearing window doesn't need it, unless the dress code requires it to be worn.
- **Rain ≥ 60 %** forces a rain-OK outer when one exists; a utility shell on a dry, calm day is penalised.
- **Preference model:** simple Elo-style scores per item pair/outfit with 90-day decay; its weight grows with signals (5 + min(10, n/5)). The "classic ↔ adventurous" dial has no effect for formal codes or with fewer than 10 signals.
- **Reroll** remembers outfits already shown in this session so it doesn't repeat; locked slots are never changed (tested 50×).
- **Variants:** the generator picks built-in variants (sleeves, tuck, buttons, layer, cuff, jacket, knot) from thresholds in `rules.json`. Custom variants you add are shown on the item but not auto-picked.
- **Bags** are stored but not generated.
- **Glasses (optical)** are their own category; if you own any, a pair is included every day (chosen to suit the outfit). Sunglasses stay a separate "bring" item on sunny days.
- **Watch and jewellery** metals are matched to each other and the belt buckle; a leather watch strap is matched to the shoes' leather family. Mixed metals cost a few harmony points.
- **Short-sleeved tops** are a hard filter for occasions of formality 4+ or with forced sleeve variants (e.g. interview, funeral).
- **Rules updates:** on start-up, categories/slots added in a new app version are added to your saved `rules`; your edits are kept.
- **How-to cards** cover the top 5 variants: master roll, forearm roll, French tuck, collar out, cuffed trousers.

## Profile & colour

- **"Brown" hair/eyes** read as *medium brown* for contrast estimation; the auto contrast level can be overridden.
- **Undertone quiz → palette** uses a simple weighted mapping to the three presets in `palettes.json` (warm olive, cool olive, neutral-warm olive); the palette editor lets you move any colour between roles.
- **Colour maths** uses CIEDE2000 and k-means on downscaled pixels; white-paper calibration scales channels from the paper patch.
- **Category guess** comes from the product name (keywords in `rules.json` → `categoryKeywords`, longest match wins), not from the photo's shape, which was usually wrong. The Inbox offers "Same as last" for runs of similar items.
- **Brand & product photo:** matching a photo to a brand's catalogue automatically would need a server or a paid image-search API, so it isn't done. Instead "Find online" opens a Google image search (a link the user taps; the app makes no request itself) and "Use product photo" takes a pasted or saved image as the main photo, re-reading colours from it. The user's own photo is kept as a detail photo.
- **Colour extraction:** background = up to 3 main colours of the photo's outer frame, compared in the same calibrated colour space as the garment (previously calibration made the background survive); centre pixels count double; clusters closer than ΔE 12 (folds/shadows) are merged.

## Weather & location

- **Windsor coordinates** (−37.856, 144.992) and the monthly climate averages used offline are approximate and marked `// verify`.
- **Offline without a cached forecast** falls back to Melbourne monthly averages for the date, clearly labelled, with a manual override.
- **°C only.** 60-minute cache. Open-Meteo is the only network call; the service worker never caches it.

## Events

- Event date rules are data (`data/events.json`): Melbourne Cup = first Tuesday of November, Derby Day = Cup −3 days, Oaks = +2, Stakes = +4, AFL Grand Final = last Saturday of September. **All marked "verify" — check each year** (the Grand Final in particular has moved before).

## Things deliberately left simple

- No HEIC decoder: iPhone Safari decodes HEIC itself when a photo is picked; other browsers may not.
- No background removal; the Add screen explains how to lift the subject in iOS Photos first.
- Service worker uses stale-while-revalidate for app files, so an update shows on the second launch.
- Desktop layout is a simple sidebar + two-column split, not a separate design.

## Women's wardrobe

- **Profile → Clothes: Men's / Women's.** Categories marked `"for": "men"` or `"for": "women"` in `rules.json` are hidden from the other list; unmarked ones (jeans, tees, coats, sneakers, necklaces…) are for everyone. Items you already own are never filtered out of outfits.
- **Dresses** are `top`-slot items tagged `dress`: a dress replaces top + bottoms. Whether today is a dress day or a separates day is decided up front, in proportion to how many of each suit the occasion; left to scoring, a one-piece outfit nearly always wins on colour harmony. Rerolling the top can switch between the two.
- **Women's dress codes** are a `women` block on occasions/codes in `occasions.json` (require/slotOnly/forceVariants replace, ban adds). They are simple defaults I wrote (e.g. black tie → a long dress + dress shoes; interview → tailored jacket + closed shoes; no short hems at formal events); **check and edit to taste**.
- **Short hems** (mini dress, short skirt) are left out below 14 °C feels-like (`shortHemMinFeels`), lower than shorts because of tights.
- **Jewellery:** earrings, necklace, bracelet, rings and "other" are separate slots; at most 3 pieces including the watch (`jewelleryMax`), all one metal. Watches, optical glasses and jewellery are exempt from dress-code colour lists (e.g. gold at a funeral is fine).
- **Bags** are now suggested when you own one: clutch for formal, handbag for most things, "bag / backpack" only up to smart casual.
- **Existing installs** get the new categories and women's dress codes added to their saved rules on start-up; their own edits are kept.

