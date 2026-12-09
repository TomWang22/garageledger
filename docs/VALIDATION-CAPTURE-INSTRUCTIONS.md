# Logged-in A9Garage capture — operator instructions

**Purpose:** Capture **tracker-displayed** garage card text from your own authorized A9Garage session.  
**Not:** passwords, cookies, tokens, auth headers, or independent in-game ground truth.

Recommended garage URL (scrollable full list):

`https://a9garage.pages.dev/cars?garage=1&unit=mph`

Keep evidence classes separate:

| Class | Meaning | Where to store |
|---|---|---|
| Public / acquired reference | ASEC / A9 catalogs | `private/` (gitignored) |
| Tracker-displayed | Logged-in A9Garage card values | `private/validation-rc1/tracker-captures/` |
| Independent in-game | Live game screenshots / manual obs | `private/validation-rc1/ground-truth/` |

## Why a single click only got ~19 cars (Class D)

The extension only reads **Edit** controls that currently have layout boxes (`getClientRects().length`). Cards off-screen are not in the accessible DOM set the collector uses. The garage page holds the full collection, but **you must scroll** (and/or change class filters) so additional cards render. This is a **viewport / on-demand render** limitation, not a 19-car garage.

Measured first shot: **19 / 276** captured, **257** missing, **0** duplicate IDs, **1** unmatched control, all **name-heuristic**, mixed **MPH (8)** and **KM/H (11)** labels on cards.

## Extension setup

1. Chrome profile already signed into A9Garage.
2. `chrome://extensions` → Developer mode → **Load unpacked** → `extension/` (use **Reload** after every pull; stale popups invalidate APIs).
3. Confirm version **0.10.3+** (service worker + page collectors that never call `chrome.storage`; strips **ELITE/EXPIRED** card status labels; exports deduped unmatched signatures + ownership content hash).
4. Ownership file: `private/garage-2026-12-08.json` (content-identical re-exports may differ in `exported_at`; sessions record `ownership_content_hash`).

### Runtime note (v0.10.0 bug)

`Cannot read properties of undefined (reading 'local')` meant `chrome.storage` was accessed from a context where it is undefined (typically page-injected live-capture code). **v0.10.1** keeps all `chrome.storage.local` access in the popup and background service worker; the A9Garage tab only uses `chrome.runtime.sendMessage`. Capture controls stay disabled until Load/resume succeeds.

## Live Start / Stop capture (preferred)

1. Open `https://a9garage.pages.dev/cars?garage=1&unit=mph` (MPH-first).
2. Reload unpacked `extension/` (v0.10.3+).
3. Extension → choose ownership JSON → **Load / resume** (wait for “Initialization OK” / “Session ready”). Do **not** Reset if 258 are already correct — resume merges targeted adds.
4. **Start Capture** — then scroll the garage normally (popup may close; session continues via the service worker).
5. Optionally **Pause** / **Resume**, or change class filters while live.
6. **Stop Capture** when done scrolling.
7. **Export session** → consolidated JSON with missing IDs, ownership content hash, and deduped `unmatched_details` (locked exclusions vs unresolved).
8. Save as `private/validation-rc1/tracker-captures/session-full.json`.

Manual **Add visible** remains available as a fallback pass.

**Reset session** clears extension storage (does not touch GarageLedger DB). Avoid Reset while recovering the missing 18.

Unit triad on each record: `requested_page_unit` (URL), `displayed_speed_unit` (card label), `resolved_numerical_unit` (filled at compare only when unambiguous).

## After each export

```bash
node tools/reconcile_tracker_capture.mjs private/validation-rc1/tracker-captures/session-full-2026-12-09-b.json
node tools/tracker_capture_compare.mjs private/validation-rc1/tracker-captures/session-full-2026-12-09-b.json
```

Do **not** treat tracker values as in-game ground truth. Multi-value RANK/SPEED rows are **endpoints**; position alone does not mean “current”. Speed units are resolved **per endpoint** against ASEC/A9 references (page may request MPH while cards still show KM/H).

### Identity / LEGO collision

Name-heuristic must use the **full** ownership list and edition markers. A locked LEGO Technic card must never overwrite the unlocked regular car id via substring match (demonstrated: `mclaren-senna-gtr` vs `lego-technic-mclaren-senna-gtr`). Reconciliation recovers the regular observation from conflict history without mutating the original export.

### Persistent 18-car gap (ELITE / EXPIRED)

Two independent full-garage captures produced the **same 258 IDs** and the **same 18 missing unlocked IDs**. Public A9Garage titles for that set insert **ELITE** or **EXPIRED** (e.g. `Lotus ELITE E-R9`, `Infiniti EXPIRED Project Black S`) while ownership names omit those tokens — substring match rejected them. Mid-list EXPIRED cars show this is **not** ordinary scroll-speed alone. Extension **0.10.3** strips those status labels before matching.

### Targeted recovery of missing unlocked cars

Do **not** re-scroll the full garage and do **not** manufacture placeholders. Reload **0.10.3**, keep the existing session, then for each missing id (start with Lotus E-R9, Lamborghini Temerario, Devel Sixteen, Kimera EVO37) open the A9Garage search URL with `unit=mph` while logged in, **Add visible** once, and Export.

## Parser notes (from real Class D cards)

- Two-value and three-value layouts (arrows `▸`).
- Extra speed numbers **without** arrows still extracted; flagged for review.
- Mixed MPH / KM/H labels preserved — **no silent unit conversion** of suspicious values.
- `[Stock Upg]`, `[manualRank]`, `★ MAXED`, `✓ OWNED` preserved as labels.
- EVO / multi-endpoint cards may show three ranks/speeds — compare to ASEC/A9 stock/profile/max separately.

## Class-by-class (optional)

If the full scroll is awkward, filter by class and run Add passes per class, still in the **same** cumulative session so IDs dedupe automatically.
