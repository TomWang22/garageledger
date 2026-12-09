# Logged-in A9Garage capture — operator instructions (RC1 validation)

**Purpose:** Capture **tracker-displayed** garage card text from your own authorized A9Garage session.  
**Not:** passwords, cookies, tokens, auth headers, or independent in-game ground truth.

Keep three evidence classes separate:

| Class | Meaning | Where to store |
|---|---|---|
| Public / acquired reference | ASEC / A9 lite & details catalogs | already under `private/` (gitignored) |
| Tracker-displayed | Logged-in A9Garage card values | `private/validation-rc1/tracker-captures/` |
| Independent in-game | Live game client screenshots / manual obs | `private/validation-rc1/ground-truth/` and `in-game-screenshots/` |

## Prerequisites

1. Open Chrome/Chromium (the profile that is **already signed into** A9Garage).
2. Go to `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select this repo’s `extension/` folder (`/Users/tom/garageledger-rc/extension`).
3. Confirm the extension card shows “GarageLedger Capture” and no optional host permissions beyond `activeTab` / `scripting`.
4. Have the ownership file ready: `private/garage-2026-12-08.json` (must match the garage shown in A9Garage).
5. Do **not** paste passwords, export cookies, or share auth headers with the agent or into git.

## Subset first (required)

Start with these representative IDs (scroll so each card’s Edit control and performance block are visible):

1. Lotus E-R9 (`lotus-e-r9`)
2. Lamborghini Temerario (`lamborghini-temerario`)
3. Mitsubishi Lancer Evolution X (`mitsubishi-lancer-evolution-x`)
4. Devel Sixteen (`devel-sixteen`)
5. Lamborghini Sesto Elemento (`lamborghini-sesto-elemento`)
6. Acura NSX GT3 Evo (`acura-nsx-gt3-evo`)
7. Chevrolet Camaro LT (`chevrolet-camaro-lt`)
8. One catalog `noEip` vehicle from `vehicle-validation-queue.csv`

### Steps

1. Open `https://a9garage.pages.dev/` in the signed-in session.
2. Navigate to your garage list so the subset cars are on-screen (extension only sees **visible** DOM).
3. Click the GarageLedger Capture extension icon.
4. Choose the matching ownership file (`garage-2026-12-08.json`).
5. Click **Capture**.
6. Save the downloaded `garageledger-display-capture.json` as:

   `private/validation-rc1/tracker-captures/subset-01.json`

7. Record in a short note (private): matched count, missing IDs, unmatched controls.

### Pass criteria for expansion

Expand toward the full garage only if:

- Matched records ≥ subset cars you made visible
- No cookie/token fields appear in the JSON (schema should be `garageledger-display-capture-1` with `raw_visible_text` only)
- Identities resolve via `carId` / public car links as designed

Then repeat in batches (e.g. by class), saving `subset-02.json`, … or `full-pass-N.json` under `tracker-captures/`.

## After capture

- Do **not** treat tracker JSON as ground truth.
- To score independent in-game evidence, fill `ground-truth-template.csv` or drop per-car JSON under `ground-truth/`, then run:

```bash
node tools/validation_ground_truth_score.mjs
```

## What the extension does / does not do

- **Does:** Read visible card text in the active tab; match to your local ownership export; download JSON locally.
- **Does not:** Transmit data; collect passwords, cookies, headers, or tokens; open hidden cards off-screen without scrolling.
