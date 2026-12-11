# Compare usability acceptance

The [Compare browser tests](../e2e/compare-usability.spec.js) use a synthetic
six-car garage and intercept the account API. They verify the Collection
“Compare selected” handoff, adding cars by keyboard, the fifth-car switch to
Table, Heatmap and imported rank, changing and removing the baseline, and no
page-wide overflow. The [owner artwork test](../e2e/persistent-artwork.spec.js)
uploads and decodes synthetic PNG, JPEG, and WebP files in Compare using a
disposable account on PG 5556.

## Capture screenshots

Start the feature UI with `npm run dev -- --port 5194`, then run:

```sh
sha="$(git rev-parse --short HEAD)"
GL_APP_URL=http://127.0.0.1:5194 GL_E2E_EXTERNAL_SERVER=1 GL_DB_PORT=5556 \
  GL_COMPARE_SCREENSHOTS="$HOME/GarageLedger-Backups/compare-usability-visual-$sha" \
  node --env-file="$HOME/GarageLedger-Backups/ops/isolated-accept-stack.env" \
  node_modules/@playwright/test/cli.js test e2e/compare-usability.spec.js e2e/persistent-artwork.spec.js
```

The 2026-12-11 captures are in
`~/GarageLedger-Backups/compare-usability-visual-0725f0f/` (`0725f0f` is the
last Compare UI commit in the capture). Both `desktop-` (1440×900 viewport)
and `mobile-` (390×844 viewport) have these files:

- `01-collection-compare-selected.png`
- `02-two-cards.png`
- `03-three-cards.png`
- `04-four-cards.png`
- `05-baseline-deltas.png`
- `06-five-table.png`
- `07-six-heatmap.png`
- `08-owner-artwork.png`

The screenshots contain synthetic data and stay out of git. For the archive
recovery rehearsal, see [Artwork storage](ARTWORK-STORAGE.md#isolated-end-to-end-recovery-rehearsal).
