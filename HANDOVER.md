# SnackPilot – Handover

This handover is for the next AI model or developer taking over. It is written so you can re-check everything from scratch. Sections 1–10 describe commit `c8b9cde` (Clean Glass redesign) as of December 2026. **§11 describes version 3.1** (sign-in, reconciliation, review), which changes the file list, data model, tests and cache name.

---

## 1. What this is

**SnackPilot** is an offline PWA cash register (POS) for a school kiosk in Germany.

- **Owner:** a 10th-grade student. They speak German and casual English; answer in German unless they write English.
- **Admin:** a teacher, **"Herr Putz"**. The UI label says "Herr Putz", not "Lehrer".
- **Staff:** 8th and 10th graders run the kiosk during breaks.
- **Target device:** an **old pre-Covid iPad on iOS 12 (Safari, added to the Home Screen)**. It also has to work on the owner's phone (Galaxy S26+, Chrome).
- **Hard requirement:** "es darf nicht ruckeln". No lag on the old iPad.
- **Hosting:** free on GitHub Pages. There is no backend. **All data stays on the device** (localStorage + IndexedDB). Phone and iPad data are separate by design. "Niemand anderes soll es sehen können."

| | |
|---|---|
| Live URL | https://chickenwingandmacoroni.github.io/SnackPilot/ |
| GitHub repo | `ChickenWingAndMacoroni/SnackPilot` (public; renamed from `Aoi-2.0`, and the old name still redirects) |
| Pages source branch | **`ccr-c3c48a93-uehtq5`** (this is the production branch!) |
| Rollback branch | `version-2` (pre-v3 app, commit 2254e72 + safe SW, cache `kiosk-v2-backup`) |
| `main` | **Outdated** (at 55aed27). Not used by Pages. Don't assume it's current. |
| Start PIN | `1234` (the user is told to change it) |

---

## 2. Rules the owner set (keep following them)

1. **No lag on iOS 12.** Animate only `transform` and `opacity`. Test the performance impact of every visual change.
2. **Data never leaves the device.** No analytics, no cloud sync, no external fonts or CDNs. The only network call is the optional Open Food Facts photo search.
3. **Keep a rollback path for big updates.** The owner asked for it ("create a waypoint to the old stuff"). `version-2` exists. See §9 for the open question about `version-3`.
4. Git: push only to `ccr-c3c48a93-uehtq5` unless the owner explicitly allows another branch. **No PRs** unless asked.
5. The owner's email is private. Never put it in commits, requests or files.
6. Paid web tools (Composio): report the cost after each use.
7. The owner prefers short answers ("answer concisely", "just yes or no" when they say so).

---

## 3. Files

```
index.html      Shell: #ambient (3 glow orbs), #coach, #app, #modal, #toast, #fx, 2 hidden file inputs.
                Loads logic.js → fx.js → app.js (plain <script>, no modules, no build step).
styles.css      ~535 lines, "Clean Glass" dark theme (tokens on :root). iOS-12-safe CSS.
logic.js        ~300 lines. Pure calculation functions, UMD → window.SnackLogic (app calls it `L`).
                The only file with unit tests.
app.js          ~2270 lines. The whole UI in one IIFE: state, render functions, actions, admin, stats,
                practice mode, backups. String-built HTML + event delegation via data-a="action".
fx.js           ~235 lines. window.SnackFX, all visual effects, fully optional (see §6).
sw.js           Service worker: cache 'kiosk-v7', 22 files, atomic install with cache:'reload', cache-first.
manifest.json   PWA manifest, colors #06070d.
icons/          180/192/512 PNG.
images/         9 product photos (Open Food Facts CC BY-SA; aqua-mia-* supplied by the owner).
fonts/          Outfit 400/600/800 woff2 (self-hosted, OFL).
tests/logic.test.js   31 node:test unit tests for logic.js.
handover/e2e/   Playwright end-to-end scripts from the previous session (see §8).
handover/screens-clean-glass.png   Contact sheet of the current design.
```

**Code style (keep it):**
- **ES5 only** (iOS 12 Safari): `var`, `function`, no arrow functions, template literals, classes, `let`/`const`, spread or optional chaining.
- Check ES5 syntax with acorn: `acorn --ecma5 file.js`, or `require('acorn').parse(src,{ecmaVersion:5})`.
- Comments and UI strings are in German.
- Money is always integer **cents**. `eur(c)` formats it, `parseMoney(str)` parses it.

---

## 4. Data model (app.js `defaultState()`)

| Storage | Key | Contents |
|---|---|---|
| localStorage | `kiosk-data-v1` | The main `state` JSON (below) |
| localStorage | `kiosk-cart` | In-progress cart `{s: shiftId, c, o}`. Restored or logged as cancelled on reload (`checkLostCart`) |
| localStorage | `kiosk-img-<productId>` | Product photos as data URLs (kept out of the main JSON) |
| localStorage | `kiosk-fx-auto` | Measured effect level for this device `{l, ms}`. Not in backups |
| IndexedDB | `snackpilot` v1 | Automatic snapshots: daily and before every delete, last 7 days (`snapshot`, `pruneSnaps`) |

The `state` object:
- `v`, `pin`
- `settings`: `requireStockCount`, `showDiffToSellers`, `lowStock`, `coverDays`, `fx` (`'auto'|'full'|'lite'|'off'`), `breaks` (`[{name, from, to}]`)
- `seed` (`SEED_VERSION` = 3)
- `products` (`id`, `name`, `price`, `stock`, `active`, `deleted`, `pic`, `color`, purchase `cost`, `pack`, …)
- `shift` (the current one or `null`), `shifts`, `sales`, `moves` (capped at 3000), `cancels`
- `cashExpected`
- `sec` (PIN lockout: `fails`, `until`, `log`)
- `lastBackup`, `lastSnap`, `setup` (the "Erste Schritte" checklist)

`normalize()` fills in missing keys for older saved data. If the user has never sold anything, it replaces the old seed products with the new seed set. **Migration matters:** real data may already exist on the iPad. Never rename keys without migration code. Test with `handover/e2e/migrate.js`.

UI-only state is in the `ui` object: `view`, `adminTab`, `cart`/`cartOrder`, `flow`, `modals` stack, `practice`, `statRange`, …

Test hook: `window.__kiosk.state()` and `window.__kiosk.snaps()`.

---

## 5. Features (all shipped)

- **Selling:** tap tiles, set quantities with the numpad, pay, change calculation. The cart floats on the right (bottom on phones).
- **Shifts:** cash count by denomination at start and end, stock count at end, comparison with sales, missing money or goods shown.
- **Spot check** of the cash during a shift.
- **Cancelled sales** log: emptied carts, reduced quantities, carts lost by reload.
- **Admin (PIN):**
  - Overview with the "Erste Schritte" checklist, Shifts and shift detail.
  - Products & prices, with the catalog picker, camera photo and Open Food Facts photo search.
  - Stock, Sales (cancel/void), Stats, Shopping list, Settings.
- **Stats:** revenue per day, per weekday and per break; bestsellers; profit (purchase price per item, pack calculator); "Klau-Trend" (loss per week). Every chart has a table view.
- **Shopping list:** from the last 4 weeks of sales, enough for 5 selling days + 20 % reserve, in whole packs. Can be shared via WhatsApp or mail. Slow sellers are flagged.
- **Security:**
  - Auto-lock after 2 min idle.
  - 5 wrong PINs → 5 min lockout; the failed attempts are shown at the next login.
- **Backups:** weekly reminder, JSON export/import, automatic IndexedDB snapshots, "Alles löschen" (danger zone).
- **Practice mode** with a step-by-step coach overlay for people with zero experience. Nothing is saved in it.
- **Help** and **Datenschutz** (privacy overview) screens.
- **Update banner:** when a new SW takes control, "🔄 Neue Version laden" appears. It is only shown when no shift is open and the admin area isn't in use.

---

## 6. Design & effects (latest work, commit c8b9cde)

The owner asked for "clean glass … interactive effects … very tuff, something like cova.help".

- **Tokens:**
  - `--bg #06070d`, translucent glass panels.
  - `--brand #8b5cf6`, `--cyan #22d3ee`, `--ok #34d399`, `--bad #fb7185`.
  - `--grad` violet→indigo→cyan, radius 20.
- **`<html>` class decides the effect level:**
  - `fx-full fx-anim`, `fx-lite fx-anim` or `fx-off`.
  - CSS animations are scoped under `.fx-anim`; full-only extras (backdrop blur on modals, orb drift, word blur-in) under `.fx-full`.
- **Auto detection** (fx.js `init`):
  - On the first start, 300 ms after init, it measures 30 rAF frames.
  - `L.frameMedian` → `L.fxLevel('auto', ms, reducedMotion)`: ≤20 ms → full, otherwise lite; `prefers-reduced-motion` → off.
  - The result is stored in `kiosk-fx-auto`.
  - **Safety net:** during full-mode effects it measures 24 frames. Two slow bursts in a row → switches to lite permanently.
  - Tapping "Automatisch" again calls `remeasure()`.
- **Isolation:** app.js calls effects only via `fx(name, a, b)`, which is wrapped in try/catch. If fx.js is missing or throws, the register still works. This is tested.
- **Effects:**
  - Touch-position press glow (`--x`/`--y` + `.press`).
  - Product "fly to cart" (full) or "+1" (lite).
  - Cart row slide-in and quantity bump; total roll (`replay` alternates two classes).
  - Success check with ring and particles after a sale (`.celebrate` hides the empty-cart hint).
  - Sliding tab indicators (`[data-ind]` + `<i class="ind">`).
  - Growing chart bars; staggered tile and page enter (`afterRender` adds `enter`/`enter-full` only on a *new* screen key).
  - Toast pop.
- **Settings:** Admin → Einstellungen → "✨ Effekte" card (`fxCard()`) with Automatisch / Voll / Sparsam / Aus.
- **Not supported on iOS 12, don't use:**
  - `inset`, flex `gap`, `aspect-ratio`, `:is`/`:where`, `conic-gradient`.
  - Unprefixed `backdrop-filter` alone (also use `-webkit-backdrop-filter`); `background-clip:text` needs the `-webkit-` prefix too.
- **Bugs fixed in that work (don't reintroduce):**
  - `overflow:hidden` on flex-item buttons clipped phone tab labels. Only `.btn.big` has overflow hidden plus `min-width:min-content`.
  - The live-dot glow was clipped. The dot sits outside `.info`.
  - The toast blocked the Pay button. Fixed with `.toast { pointer-events:none }`.
  - The scroll position jumped after a sale. `render()` saves and restores `.page`/`.grid-scroll` scrollTop and `.tabs` scrollLeft.

---

## 7. Service worker & updates

- Bump `CACHE` in `sw.js` (`kiosk-v7` → `kiosk-v8`) on **every** release, and add any new file to `FILES`. Otherwise iPads keep the old version forever.
- Install is atomic: all files are fetched with `cache:'reload'` before activation. Activation deletes the other caches.
- Updating on the iPad: open the app, wait a few seconds, close it fully and reopen. Or tap "🔄 Neue Version laden". The data is kept.
- **Rollback procedure (documented in the README):** GitHub Settings → Pages → Branch → `version-2`. A rollback branch needs its own unique cache name so the versions never mix.

---

## 8. Testing

**Unit tests** (Node 22):
```
node --test                       # NOT "node --test tests/" (that fails)
TZ=Europe/Berlin node --test      # also run in Berlin time, the date logic depends on it
```
At handover: 31/31 pass in UTC and in Berlin time.

**E2E (Playwright + Chromium)** are in `handover/e2e/`:
- Run `npm i` there for acorn. Playwright is preinstalled in the cloud container; elsewhere, install it.
- The scripts contain **hard-coded paths** from the old session (`/tmp/claude-0/s/588565996808/scratchpad/...` and `/home/user/Aoi-2.0`). Fix those first.
- Most need a local server: `python3 -m http.server 8765` in the repo root.
- Python's server answers 304 based on mtime, so `touch` the files after extracting old revisions.

| Script | What it checks | Last result |
|---|---|---|
| `test4.js` | Effects: levels, sale effects, admin tabs, settings, off/lite, reduced motion, phone, simulated jank → auto-downgrade, fx.js blocked or throwing | 62/62 |
| `test3.js` (+`test3-seed.js`) | v3 features: practice, security, stats, shopping, backup, privacy | 64/64 |
| `basic.js` | Basic flow, tap latency (0.094 ms/tap), phone overflow, screenshots | OK |
| `migrate.js` | Old data (2254e72) → HEAD on the same origin | 13/13 |
| `update.js` | SW update path, old version → new (`FROM` defaults to 67e1f18; cache names read via `git show rev:sw.js`) | OK from 67e1f18 and 2254e72 |
| `rollback.js` | HEAD → `version-2` branch → HEAD with the SW, data must survive | 10/10 |
| `live7.js` | Against the live Pages site: SW, 22 cached files, offline start, no JS errors | 8/8 |
| `final-shots.js`, `review.js` | Screenshots for visual review | — |

**Playwright pitfall:** `waitForFunction` with an async predicate always passes. Use poll loops (see `poll()` in test4.js).

**Untested:** a real iPad with iOS 12 Safari. Only Chromium was available (no WebKit). The owner planned to stress-test on the iPad. The remedy if it lags: Effekte → Sparsam/Aus, then report.

---

## 9. Open items / what to do next

1. **Waiting for the owner:** should a `version-3` rollback branch be created?
   - It would hold the pre-redesign app 67e1f18 + a safe sw.js with its own cache name, e.g. `kiosk-v3-backup`.
   - Test it with `rollback.js` and add it to the README, like `version-2`.
   - It was asked, but no answer came yet. **Don't push it without a yes.**
2. **iPad stress test feedback** from the owner (lag, bugs).
3. **Teams/Profiles**, deferred by the owner. It needs from them:
   - the names of the 8th-grade students,
   - the Verkaufsplan (who sells when),
   - the real break times. The defaults `09:30–09:50` and `11:20–11:40` are **guesses**.
4. Purchase prices (`cost`) for the products are not entered yet. Profit stats need them.
5. Product facts: Aqua Mia Medium is 0.5 L; the price was already right. The catalog prices are suggestions.
6. `main` is stale. Leave it alone unless the owner wants it cleaned up.

**Decided, don't revisit:**
- Rust rewrite: not worth it.
- Native .ipa app: not possible without paid Apple accounts, so it's a Home-Screen PWA.
- Paid hosting: no.

---

## 10. How to re-verify from scratch (checklist)

1. `git log --oneline` should show `c8b9cde` (plus this handover commit) on `ccr-c3c48a93-uehtq5`.
2. Run `node --test` and `TZ=Europe/Berlin node --test` → 31 pass.
3. Run the ES5 parse check on app.js, logic.js, fx.js and sw.js.
4. Check that every file in `sw.js` `FILES` exists, and every runtime file is listed.
5. Serve the repo and run `handover/e2e/test4.js` and `test3.js` (after fixing the paths).
6. Open the live URL and compare it with `handover/screens-clean-glass.png`. Test offline (DevTools → Offline → reload).
7. Read app.js top to bottom once: it's one IIFE, and the render functions are grouped by screen (sell, start/end shift, admin tabs, stats, practice, snapshots, actions map at `var actions = {`).

---

## 11. Version 3.1: sign-in, reconciliation, review and student tutorial

Release from `morphy-work`: `kiosk-v8` with `auth.js` and `tutorial.js` in `FILES` (24 entries). The immediate predecessor is `7e279e1` (local tag `pre-v3.1-7e279e1`, verified ZIP). The older `version-2` branch in §7 is not the previous release. For rollback, close shifts and back up each device, then restore the previous code in a new commit with a fresh cache name. Never force-push.

**Deine erste Schicht** opens on the home screen and from Hilfe. The lesson examples run entirely inside the dialog, including the sample PIN, change and failed saves. Chapters adapt to sign-in and stock-count settings. Closing the dialog discards progress. The separate practice register is offered at the end only when there is no shift or cart and products are available.

**Files:** `auth.js` (window.SnackAuth: PBKDF2-SHA-256 via Web Crypto, 16-byte salt, 100k–600k rounds picked per device and stored with each hash). `logic.js` got `stockRow`, `reconcile`, `shiftIssues`, `reviewState`, `repeatDiffs`, `activity`; `theftTrend` is now `diffTrend`.

**Off by default.** Until Herr Putz turns it on (Admin → Team), shifts with free-text names work as before. An open old shift finishes the old way.

**New data (no key was renamed):**

| Where | What |
|---|---|
| `adminCred` `{s,n,h}` | Hash of the admin PIN. Once it exists, `pin` is deleted. A readable old PIN is converted at the first correct login. |
| `team` | `{on, list:[{id,name,active,cred}], sec:{profileId: lockout}}` |
| `settings.openCount` | Count goods at shift start too (default true) |
| `shift.acc/crew/ses/open` | Signed-in shift: `crew [[profile,name,time]]`, `ses [{p,n,a,b,w,tk}]` = who was at the register from–to (`w`: x handover, l lock, r reload, e end, d deactivated; `tk` = took over a cart), `open [[product, app stock, counted or null, active]]` |
| `sale.o`, `cancel.o`, `move.o` | Index into `shift.ses`, or `'a'` = admin. Missing = not recorded; never guess. |
| `cancel.h`, `cancel.by` | `h: 1` = someone else's cart was cleared (handover, or admin ending the shift). Then `o` is the owner of the cart and `by` is who cleared it (session index or `'a'`). `h` without `by` = the person was not recorded. |
| `shift.fix` | Manual stock corrections during the shift: `[[product, name, how often, pieces down, pieces up]]`, written by `L.addFix`. Its own reason for a review, even if the final count fits. Never added to missing goods. Restocks, write-offs and the automatic `back` entries after a void do not count. |
| `cancel.i`, `move.s`, `move.sale` | Items, shift and sale references |
| `shifts[].stock` rows | First 3 values unchanged (old versions can read them), then name, price, opening, app opening, counted?, in, corrections, write-offs, sold. Always read them with `L.stockRow`. |
| `shifts[].rev` | Append-only reviews. Missing = report from before 3.1 (not flagged automatically). |
| `product.cnt` | Time of the last physical count. Voiding an older sale then leaves the stock alone (no double counting). |
| `shift.countedVoids` | Optional list of [product ID, name, quantity] for items counted after sale and then voided within the same shift. These trigger a review separate from manual corrections and missing goods. Closing the shift preserves this list. |

**Rules to keep:**
- Every important change goes through `commit(fn)`: on a failed write it reloads the last saved state. Look things up by ID *inside* `fn`, because old object references are stale after a failure. Exceptions: `completeSale` and `logCancel` undo by hand (no reload on the hot path), and PIN failure counters always stay.
- Clearing someone else's cart at a handover goes through `startSession(pid, null, drop)`: new session and cancellation are one save. Only then does the cart change.
- `ui.op` (who is signed in) is never saved, so a reload always locks.
- Never show expected numbers on student screens in a signed-in shift (tiles, warnings, public shopping list, practice mode).
- Discrepancies belong to the shift. No per-person totals or rankings.
- PIN hashes never go into backup files. `keepAuth()` keeps this device's PINs and sign-in setting on restore.

**Tests:** `node --test` (89 tests in 5 files; `tests/fake-browser.js` is the shared stand-in for the browser). Chrome checks under `handover/e2e/` need only `npm i playwright-core`: `accountability.js` (three screen sizes, screenshots, offline, update from an old version), `cart.js` (incremental updates), `tutorial.js` (offline phone and tablet, Help with an open cart) and `bench.js` (speed old vs. new). The older scripts in §8 still have fixed paths; `test3.js` looks for the old chart id `theft`, which is now `diffs`.

**Known limits:** not tested on a real iPad with iOS 12. No automatic lock for sellers (only the lock button and reload). `moves` and `cancels` are capped at 3000 entries, so the detailed activity of very old shifts gets shorter. Shift report figures stay. Earlier reports without correction or void markers are not flagged retroactively. Going back to an older version resets the admin PIN to `1234` there.
