# A9 Local Garage V2

A local-first manual garage audit tool. Requires Python 3.10+ with SQLite JSON functions (standard modern Python distributions). No pip packages, internet connection, OCR, or game access needed.

## Launch on macOS
Extract the ZIP, open Terminal in the extracted `a9-local-v2` folder, then run:

```sh
python3 garage.py
```

Open http://127.0.0.1:8765 in your browser. Keep Terminal running; Ctrl+C stops the server. Data persists in `garage.sqlite3` beside the script. Optional `--port 8766` or `--db /path/to/garage.sqlite3`.

If upgrading from V1, stop V1 and copy its `garage.sqlite3` into this folder (keep a backup). V2 uses the existing cars and observations tables and adds revision tracking. V1 observations are treated as verified because V1 required confirmation to save. Do not run V1 and V2 against the same database concurrently.

## Workflow
1. Import the latest original A9Garage JSON. Import replaces the active roster; absent and locked cars are excluded, but history remains.
2. Select a car; choose Normal, EVO, Overclock or EVO + Overclock. Read the actual values from the phone. Enter rank and four stats (mph for speed), optionally class, build and notes. Check confirmation only after checking all five values. Save & next advances through the currently filtered/sorted queue. Use Save / update to stay on the car. Without confirmation, saves are drafts.
3. The dashboard tracks Normal-mode coverage, review status and imported rank hints. Search, class/status filters and review-priority ordering help navigate the roster. Class and build are manually assigned; the original export does not supply them.
4. Download corrected JSON at any point. The output includes unlocked cars, original metadata, latest per-mode observations/status, and `actual` containing only currently verified observations. Unknown modes are absent; draft/stale values appear only under `modes`. This is local schema 2, not an A9Garage-compatible import or a restorable SQLite backup. Copy the database while the server is stopped to back up full history.
5. Importing changed configuration fields marks prior observations stale. Use Mark all modes stale after a game upgrade that is not visible in the export. Re-enter or confirm current numbers. Identical imported fields cannot establish identical in-game parts. Risk ordering is heuristic, not discrepancy detection.

No guessed stats, reference catalog, OCR, per-part calculator, or automatic discrepancy comparison. The JSON export is a snapshot, not an automatic sync with the website. Run locally in a single browser tab; multi-tab editing is not supported.

## Tests
`python3 -m unittest -v` exercises import, locked filtering, draft/verified records, mode separation, revision invalidation (including changing away and back), and invalid data rejection. The original November 20 export was also imported successfully (274 unlocked, 24 locked).
