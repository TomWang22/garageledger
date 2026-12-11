# Task 8 — Star & Blueprint Progression acceptance

Status: **authenticated acceptance blocked at login**. The requested command reached the worktree API on 8791 but received HTTP 401 before any workspace write. The supplied owner-only credential file is dated 05:14 UTC; its password does not match the isolated `tw5126` account, updated at 07:51 UTC. No credentials were changed. Supply the current password via the same private file, then rerun the command below.

Acceptance commit: `784fc2e`. No product fixes were needed. No PR was opened or merged.

## What passed

- Unit suite: **631 passed**, none skipped. Two Chromium layout tests could not start a browser in the initial sandboxed run; the full run with Chromium available passed.
- `npm run build`: **passed** with the existing Vite chunk-size advisory.
- Full PostgreSQL integration suite on **5556**: **20 passed**, none skipped, including wallet persistence in JSONB, dual and normalized modes.
- Explicit offline Playwright rehearsal: **2 passed** on a private copy read from the real `tw5126` workspace on 5556. UI served by this worktree on 5191. This mode serves the snapshot to a browser-only validation slot; it does **not** substitute a successful authentication or PostgreSQL API write. The normal invocation never falls back to this mode.
- The browser imported a backup upgraded with the existing private ASEC/A9 acquisitions. Ares Panther showed unknown, explicit zero, partial (29/30), sufficient (30/30) and surplus (37/30) without changing stars. A change from 1 to 2 stars marked that wallet stale without consuming it. Ford GT showed maximum stars. Arash Imperium remained locked at 50/50 BP; only recording the key produced “Ready to unlock.” The browser exported and reloaded the edited snapshot, then restored the original one and compared its complete hash.

## Data and restoration

- Actual isolated baseline: **300 records; 276 unlocked, 24 locked; 226 unlocked at maximum, 50 below maximum; 0 personal BP balances; 13 recorded EVO; 227 pending confirmations; ASEC-only Auto 227 exact reference endpoints + 49 tracker**.
- Original saved catalog had no blueprint schedules. In the refreshed copy, strict source availability over the 300 cars was ASEC 276, A9 296, tracker 276. Complete applicable-slot evidence: 299; conflict-free: 299. Two unresolved unlocks (Bentley Mulliner Batur and Ford GT); no unresolved higher-star transitions. Ford GT retained 18/24/36 despite its disputed unlock. The refresh did not change car records or candidate metadata.
- After the run the actual `tw5126` workspace remained at **revision 1**, **zero personal BP balances**, and the same SHA-256 of PostgreSQL `state::text`: `37746ac11d7a85aff6af7cc189498f4a59d7ee2153b242f628093c36b77fbd03`. It never received the synthetic observations. The private temporary input to the offline run was removed.
- Live **5545 was not contacted**, including for reads. The existing live audit (`docs/superpowers/specs/2026-12-11-collection-usability-design.md`) records `personal-garage=4`, `validation-rc1-276=9`, `local=1`, no `public.accounts`; the sealed backup fingerprints independently match the three revisions. This is documentary evidence, not a fresh live query.
- Branch diff against `main`: no `src/LocalAccountForm.jsx` changes; all `src/style.css` changes concern progression or inventory, not password Show/Hide.

## Screenshots

Private offline-copy evidence for `784fc2e`, under `/Users/tom/GarageLedger-Backups/star-blueprint-visual-784fc2e/offline-copy/`:

1. `01-collection-stars-progression.png`
2. `02-stock-upgrade-reference.png`
3. `03-locked-progression.png`
4. `04-editor-inventory.png`
5. `05-below-max-filter.png`

## Remaining authenticated gate

```sh
GL_APP_URL=http://127.0.0.1:5191 GL_API_URL=http://127.0.0.1:8791 \
GL_E2E_EXTERNAL_SERVER=1 \
GL_VISUAL_CREDENTIALS_FILE=/Users/tom/GarageLedger-Backups/isolated-visual-tw5126-credentials.txt \
npx playwright test e2e/blueprint-progression.spec.js
```

The authenticated path verifies the account identity, loads the real workspace, saves only after checking the synthetic backup, reloads through the application, and restores the original state with revision checks. Its screenshots go directly into `star-blueprint-visual-<HEAD>/`, separate from `offline-copy/`.
