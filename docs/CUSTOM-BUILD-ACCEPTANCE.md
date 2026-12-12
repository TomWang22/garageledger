# Custom Build acceptance

The [Custom Build browser tests](../e2e/custom-build-eip.spec.js) use a synthetic
three-car garage: an asymmetric mid-star car (3★ of 5, acceleration has no EIP
slots at 3★, handling has two), a 5★ max-star car, and a car with no reference.

Three offline tests intercept the account API and fail on any write. They check
the configuration-first order (owned stars, upgrade status, EIPs, build
performance, cost, collapsed observations), the owned-star draft and star-cap
conflicts, upgrade-status chips and their gates, `installed/max` rows with
unknown counts and zero-slot N/A, the Option A confirmation with the explicit
freshness attestation, the Advanced reference profile, Cancel/Escape without
writes, and mobile layout.

The fourth test signs up a disposable account in a disposable schema on PG 5556.
It saves a star-up with fresh observations, then a parts-only save that marks
the observation stale, reloads the browser, saves to PostgreSQL, checks the
server copy, and hydrates it into a clean browser. It skips without
`GL_DB_PASSWORD`.

## Capture screenshots

```sh
tools/custom-build-player-visual.sh
```

The script reads `GL_DB_PASSWORD` from
`~/GarageLedger-Backups/ops/isolated-accept-stack.env`, runs the spec, and writes
screenshots to `~/GarageLedger-Backups/custom-build-player-visual-<sha>/`.
Desktop captures use a 1440×1000 viewport and mobile captures use 390×844; the
`00-*-full-hierarchy` images briefly grow the viewport to show the whole sheet.
The screenshots contain synthetic data and stay out of git.
