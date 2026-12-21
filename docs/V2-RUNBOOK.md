# v2 infra bug runbook

This is the operator record of bugs found while standing up the GarageLedger v2 origin and the isolated accept stack. Each entry has the symptom, the cause, how to check it, and the current status.

Related docs: [v2 infrastructure](V2-INFRA.md), [ADR 0001](adr/0001-http2-at-the-v2-origin.md), [ADR 0002](adr/0002-http3-at-the-v2-origin.md), [transport benchmark](V2-TRANSPORT-BENCHMARK.md), [backup and wake](BACKUP-AND-RECOVERY.md).

## Safety rails

Use these ports only:

| Role | Port |
|---|---|
| Personal v1 UI | **5191** |
| Personal v1 API | **8791** |
| Isolated Postgres | **5556** |
| v2 HTTPS origin | **8444** |
| v2 API | **8792** |

Never point boot, backup, restore, v2, or tests at retired Compose **5545** or Auction ETL **5544**. Do not reuse Auction Caddy **8501** / **8521**. Do not reset the `tw5126` password. Pins-only storage, EVO releases **42/43**, and workspace revision **81** stay as they are unless an operator explicitly authorizes a change.

```sh
make status
make v2-status
```

Healthy v2 looks like:

```text
v2_origin api=up:8792 https=up:8444
v1_kept ui_5191=200 api_8791=200
```

## Current expected v2 behavior

- Browser origin: `https://127.0.0.1:8444` over TLS HTTP/2 on TCP and HTTP/3 on UDP.
- HTTP/2 remains available if a client does not speak HTTP/3. HTTP/2 responses advertise `Alt-Svc: h3=":8444"`.
- Caddy talks HTTP/1.1 to `dist/` and to API **8792**.
- Session cookies on **8792** are `Secure`.
- `GET /workspace` returns the durable pins row. The client loads `/catalog/performance-release/:provider/:id` and expands locally.
- `GET /workspace/export` still returns the expanded recovery snapshot.
- Isolated `GET /catalog` merges verified Standard performance releases **44** / **45** when those trees exist.
- The loopback certificate is issued by the local mkcert CA when `mkcert` is present. Safari, Chrome, and Firefox **159** on this Mac trust that CA through the macOS keychain.

Personal **5191 / 8791** is still the accepted v1 URL. v2 is a parallel origin until an explicit cutover.

## Quick checks

```sh
# v2 API and origin
curl -sS -o /dev/null -w '8792 health %{http_code}\n' http://127.0.0.1:8792/health
curl -sS -o /dev/null -w '8444 health %{http_code} verify %{ssl_verify_result} http %{http_version}\n' --http2 https://127.0.0.1:8444/health
/opt/homebrew/opt/curl/bin/curl -sS -o /dev/null -w '8444 h3 %{http_code} verify %{ssl_verify_result} http %{http_version}\n' --http3-only https://127.0.0.1:8444/health

# Catalog and performance releases on v2
curl -sS http://127.0.0.1:8792/catalog | python3 -c 'import json,sys; d=json.load(sys.stdin); print(len(d), d[0]["car_id"] if d else None)'
curl -sS -o /dev/null -w 'asec/44 %{http_code} %{size_download}\n' http://127.0.0.1:8792/catalog/performance-release/asec/44
curl -sS -o /dev/null -w 'a9/45 %{http_code} %{size_download}\n' http://127.0.0.1:8792/catalog/performance-release/a9garage/45

# Unauthenticated workspace stays private
curl -sS -D - -o /dev/null http://127.0.0.1:8792/workspace | sed -n '1,8p'
```

A healthy isolated catalog on **8792** currently reports hundreds of cars, including real identities such as `hennessey-venom-f5`. A one-row `fixture-car` body means that API process is still on the old catalog path.

---

## 1. Keep-alive treated a healthy stack as down

**Symptom.** UI **5191** and API **8791** restarted about every 15 seconds even though the processes were already listening.

**Cause.** launchd’s default `PATH` omitted `/usr/sbin`, so `lsof` was missing. The supervisor then saw every port as DOWN.

**Check.**

```sh
./scripts/gl-boot.sh status
```

**Fix.** Operator scripts now export `/usr/sbin` on `PATH` and fall back to a TCP probe if `lsof` is still unavailable.

**Status.** Fixed in the boot/status scripts.

---

## 2. Backup layout from another project did not match this database

**Symptom.** A copied backup script targeted host ports **5433–5443**.

**Cause.** GarageLedger’s accepted database is one Postgres on **5556**. Retired Compose **5545** and Auction ETL **5544** are different systems.

**Check.** `GL_DB_PORT` in the isolated env must be `5556`. Restore still requires `GL_RESTORE_CONFIRM=restore-5556`.

**Fix.** `make backup` dumps **5556** only. Restore refuses every other port.

**Status.** Fixed. Never retarget these scripts at **5545** or **5544**.

---

## 3. `kubectl` hung against disabled Colima Kubernetes

**Symptom.** An infra measurement run stalled on `kubectl cluster-info`.

**Cause.** Colima Kubernetes is disabled. The cluster is not part of the accepted stack.

**Check.** Do not use Kubernetes as a health probe for this app.

**Fix.** Measure loopback UI/API/DB only. Kubernetes, Redis, and a Colima size-up stay out of this overhaul.

**Status.** Avoided. The hung probe was stopped.

---

## 4. GitHub listed `cursoragent` as a contributor

**Symptom.** The repo homepage showed **Contributors (2)**: TomWang22 and cursoragent.

**Cause.** Two published commits carried `Co-authored-by: Grok Build <cursoragent@cursor.com>`. GitHub maps that email to the cursoragent account. The REST contributors API ignored co-authors, so it still listed only TomWang22.

**Check.**

```sh
git log --all --grep='cursoragent'
```

**Fix.** History was rewritten and `main` was force-pushed with `--force-with-lease`. A local `commit-msg` hook now strips those trailers. Install it with `make hooks`.

**Follow-on bug.** The first force-with-lease from the rewritten clone failed with `stale info` because `git-filter-repo` had removed `origin`, and `git remote add` does not fetch. Fetch `origin` before retrying `--force-with-lease`. Do not push from an unrebased local `main` after a history rewrite.

**Status.** Trailers are gone from published `main`. Keep the hook installed so they do not return.

---

## 5. There is no HTTP/1.2; 5191 and 8791 are HTTP/1.1

**Symptom.** Investigation asked whether **5191** / **8791** were speaking “HTTP/1.2”.

**Cause.** Those ports are Vite and Node `http.createServer`. Ordinary requests are `HTTP/1.1`. An HTTP/2 preface gets `HTTP/1.1 400`.

**Check.**

```sh
curl -sS -D - -o /dev/null http://127.0.0.1:5191/ | sed -n '1p'
curl -sS -D - -o /dev/null http://127.0.0.1:8791/health | sed -n '1p'
curl --http2-prior-knowledge -sS -D - -o /dev/null http://127.0.0.1:8791/health | sed -n '1p'
```

**Fix.** Leave Vite and Node on HTTP/1.1. Terminate HTTP/2 at Caddy. Packet proof is in the HTTP/2 evidence directory.

**Status.** Confirmed. There is no HTTP/1.2 hop in this stack.

---

## 6. `curl --http2` against 5191 hung and looked like HTTP/2

**Symptom.** `curl --http2 http://127.0.0.1:5191/` timed out. Client packets showed HTTP/2-looking upgrade headers.

**Cause.** Cleartext `curl --http2` sends `Upgrade: h2c`. Vite never completed that upgrade. Seeing client upgrade headers is not proof that the server speaks HTTP/2.

**Check.** Use packet capture and look for ALPN `h2` plus `PRI * HTTP/2.0` on the TLS origin. A `101 Switching Protocols` dance is the confound to exclude.

**Fix.** Prove HTTP/2 on `https://127.0.0.1:8444`. Do not treat a hung cleartext upgrade as a server protocol.

**Status.** Documented in the wire proof. The hung probe was stopped and is not part of the evidence.

---

## 7. HTTP/2 on Node would not shrink the workspace hydrate

**Symptom.** After Caddy HTTP/2 was up, the API on **8792** still answered HTTP/1.1, which looked unfinished.

**Cause.** The browser hop is Caddy. Node is a loopback upstream. The slow path was the expanded `GET /workspace` at about **36.8 MB**, not the Node protocol.

**Check.** Direct **8792** `/health` is `HTTP/1.1 200`. An HTTP/2 preface sent straight at **8792** is expected to fail.

**Fix.** Keep HTTP/2 at Caddy. Keep HTTP/1.1 on **8792**. Attack payload size and request fan-out instead of rewriting Node onto `http2`.

**Status.** Recorded in ADR 0001.

---

## 8. Two origins, Vite dev modules, and split cookies

**Symptom.** The personal UI on **5191** loaded about 170 Vite modules and called API **8791** on a second origin. Every credentialed call needed CORS.

**Cause.** v1 is a dev server plus a separate API port. That cannot carry one HTTPS cookie host or HTTP/2.

**Check.** v2 production `index.html` must reference hashed `/assets/` files and must not include `/@vite/client`.

**Fix.** v2 builds with empty `VITE_GL_API_URL`, serves `dist/` from Caddy, and proxies API paths on the same HTTPS host.

**Status.** Fixed on **8444**. Personal **5191** now serves the worktree Vite client and still talks to API **8791**.

---

## 9. Worktree UI changes did not appear on 5191

**Symptom.** Client edits in `/Users/tom/garageledger-rc-wt-i01` were invisible on `http://127.0.0.1:5191`.

**Cause.** Personal Vite **5191** is served from the main checkout `/Users/tom/garageledger-rc`, not this worktree. v2 serves this worktree’s `dist/`.

**Check.**

```sh
lsof -nP -iTCP:5191 -sTCP:LISTEN
# compare with
ls dist/assets
```

**Fix.** Point launchd and the isolated env file at the same repo root. Status now prints the live UI/API working directories. A healthy process whose cwd is the wrong checkout is restarted.

**Status.** Fixed. **5191** and **8791** now run from `/Users/tom/garageledger-rc-wt-i01`.

---

## 10. `HEAD /health` and `HEAD /catalog` returned 404

**Symptom.** Health and catalog probes that used `HEAD` failed even though `GET` succeeded.

**Cause.** The API only routed `GET` for those paths.

**Check.**

```sh
curl -sS -I http://127.0.0.1:8792/health | sed -n '1p'
curl -sS -I http://127.0.0.1:8792/catalog | sed -n '1p'
```

**Fix.** `HEAD` is mapped to `GET`, and the JSON body is omitted.

**Status.** Fixed on the v2 API process.

---

## 11. `local_account` cannot run as a production profile

**Symptom.** Putting the HTTPS origin into `GL_ENV=production` was rejected.

**Cause.** `local_account` is a loopback development auth mode. Production profile refuses it.

**Check.** v2 API logs should show `mode=local_account`. Cookies still need `Secure` because the browser origin is HTTPS.

**Fix.** v2 keeps `GL_ENV=development` and sets `GL_COOKIE_SECURE=true`.

**Status.** Intentional. Do not flip v2 to a production profile while auth stays `local_account`.

---

## 12. HTTPS origin needed Secure cookies and CORS allow-list

**Symptom.** A browser on `https://127.0.0.1:8444` would drop a non-Secure session cookie, and a missing origin allow-list would 403 credentialed calls.

**Cause.** v1 allowed `http://127.0.0.1:5191`. v2’s browser origin is HTTPS on **8444**.

**Check.** v2 start env includes:

```text
GL_ALLOWED_ORIGINS=https://127.0.0.1:8444,https://localhost:8444
GL_COOKIE_SECURE=true
```

**Fix.** `scripts/gl-v2-origin.sh` sets those values for **8792** only.

**Status.** Fixed on v2. Personal **8791** still uses the v1 HTTP origin list.

---

## 13. Self-signed certificate blocked the browser

**Symptom.** Chrome/Safari failed `https://127.0.0.1:8444` with `ERR_CERT_AUTHORITY_INVALID`. Strict curl reported `SSL certificate problem: self signed certificate`.

**Cause.** The first v2 cert was an openssl self-signed file for `CN=127.0.0.1`. `ensure_tls` also reused any existing cert, so a later trusted issuer would never replace it.

**Check.**

```sh
openssl x509 -in "/Users/tom/GarageLedger-Backups/ops/v2-tls/gl-v2-cert.pem" -noout -issuer
curl -sS -o /dev/null -w '%{ssl_verify_result}\n' https://127.0.0.1:8444/health
```

The issuer should contain `mkcert`. Strict curl should print `0`.

**Fix.** If `mkcert` is present, replace a non-mkcert cert with one covering `127.0.0.1` and `localhost`, then restart Caddy. The local mkcert CA was already in the macOS trust store.

**Status.** Fixed for Safari/Chrome and strict curl. Firefox **159** on this Mac also trusts the same mkcert CA, because it imports third-party roots from the macOS system keychain by default. `certutil` is not required for that path. Copies of both live Firefox profiles opened `https://127.0.0.1:8444/` without a certificate warning.

---

## 14. `make v2` did not restart a healthy 8792

**Symptom.** Server edits were live in the worktree, but **8792** still served old routes. `/catalog/performance-release/asec/44` returned **404**.

**Cause.** `gl-v2-origin.sh ensure` started the API only when `/health` was down. A healthy old process kept running.

**Check.** Compare the **8792** process start time with the code stamp in `~/Library/Application Support/GarageLedger/v2-api-8792.code`. After a server change, a mismatched stamp or **404** on the performance-release route means the old process is still up.

**Fix.** `make v2` hashes `server/` and `src/` and restarts only **8792** when that stamp differs. Unchanged code keeps the healthy process. **8791** and **5191** stay up.

```sh
make v2
make v2-status
```

**Status.** Fixed on the v2 ensure path. Live check: restored API code restarted **8792** `26432` → `28133` and served **359** catalog cars; a second `make v2` kept pid `28133`.

---

## 15. Artwork and EVO reads still used an HTTP/1.1 fan-out cap

**Symptom.** A 276-car garage queued artwork at 6 in-flight images. EVO rows fired unbounded per-car GETs.

**Cause.** Those queues were written for HTTP/1.1 browser connection limits.

**Check.** On v2 HTTP/2 the client cap is 24. On HTTP/1.1 it stays 6.

**Fix.** Shared request queues in the worktree client. HTTP/2 raises the cap; EVO fetches wait on the same budget.

**Status.** Fixed in the v2 bundle and on personal **5191**, which now serves the worktree client.

---

## 16. Pins-only storage still expanded `GET /workspace` to ~36.8 MB

**Symptom.** The durable row for the allowlisted isolated owner was about **0.90 MB**, but hydrate downloaded about **36.8 MB**. Browser localStorage skipped the cache because of the 2 MiB budget.

**Cause.** `readPersonalState` expanded performance trees on every GET. Pins-only persistence was already on; the wire body was still the expanded snapshot.

**Check.** Isolated **5556**, owner `account:fdd44f8b-123a-4997-b455-e47e9743ed88`, revision **81**:

```sql
SELECT octet_length(state::text),
       state ? 'catalog',
       state->>'workspace_storage'
  FROM workspaces
 WHERE id = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
```

The stored row should be pins-only. After the fix, authenticated `GET /workspace` should stay near that stored size. Live signed-in measurement still needs a login; the credential freeze means operators should not reset `tw5126` just to take that measurement. Disposable integration tests on **5556** cover the thin GET.

**Fix.** `GET /workspace` now reads with `{expand:false}`. The client loads `/catalog/performance-release/:provider/:id` and expands before ingest. Export still expands.

**Status.** Fixed on **8792** and personal **8791**. Unsigned expand of the revision **81** pins row reconstructed **300** cars from public releases **44** / **45**. A disposable signed-in account received a **548** byte pins-v1 `GET /workspace`. The protected `tw5126` row is still unmeasured because of the credential freeze.

---

## 17. Thin GET broke rollback tests that reused the GET body

**Symptom.** Pins-only integration failed with `400 Invalid backup` on rollback.

**Cause.** The test built a legacy PUT from the GET body. After GET became thin, that body no longer contained a catalog.

**Check.** `tests/integration/workspace-pins-only-flag.test.js` must expand the thin GET before stripping pins fields.

**Fix.** Rollback now hydrates first, the same way a client does.

**Status.** Fixed in the integration test. Product rollback still re-embeds trees when a save omits pins.

---

## 18. Isolated `GET /catalog` returned one fixture car

**Symptom.** `GET /catalog` on the isolated stack returned **729** bytes and `fixture-car`. “Load reference catalog” could not see the real garage trees.

**Cause.** Standard performance releases **44** / **45** live in `performance_catalog_payloads`. `GET /catalog` only read `car_versions`, which still held the fixture row. EVO rows correctly stayed out of `/catalog`.

**Check.**

```sh
curl -sS http://127.0.0.1:8792/catalog | python3 -c 'import json,sys; d=json.load(sys.stdin); print(len(d))'
```

v2 should report hundreds of cars. `fixture-car` should be absent when verified performance releases exist.

**Fix.** Prefer the latest verified `asec` / `a9garage` performance trees. Fall back to `car_versions` when those tables are missing or empty. Keep EVO on `/catalog/evo-reference`.

**Status.** Fixed on **8792** / **8444** and, after the worktree restart, on personal **8791**: **359** cars.

---

## 19. Catalog cache-header test missed the escaped route

**Symptom.** `tests/catalog-cache-headers.test.js` failed after the performance-release route was added.

**Cause.** The test searched for an unescaped `/catalog/performance-release` string. The source stores an escaped regex on `PERFORMANCE_RELEASE_ROUTE`.

**Fix.** Assert on `PERFORMANCE_RELEASE_ROUTE` and the shared cache header.

**Status.** Fixed.

---

## 20. `main.jsx` line-count guard counted the trailing newline

**Symptom.** `tests/workspace-reference-fingerprint.test.js` failed with `main.jsx grew to 48` even though the file was unchanged at 47 lines.

**Cause.** `split('\n').length` counted the empty string after the final newline.

**Fix.** Drop a trailing newline before counting. The cap remains 47.

**Status.** Fixed.

---

## 21. Unrelated unit failure: missing `/tmp/a9-rank-backup.json`

**Symptom.** `npm test` failed `25-case parity: legal configs match; illegal originals withhold` with `ENOENT` for `/tmp/a9-rank-backup.json`.

**Cause.** That regression reads a local `/tmp` artifact. The skip path only checks the backup-dir parity files, then still opens the `/tmp` rank file.

**Check.** If `/tmp/a9-rank-backup.json` is absent, this failure is independent of the v2 origin.

**Fix.** Restore that local artifact before relying on the full unit suite, or teach the test to skip when the rank file is missing. Do not invent rank data.

**Status.** The parity test now skips when `/tmp/a9-rank-backup.json` is missing. Rank data was not invented.

---

## 22. Local edits wrote the expanded garage back into browser cache

**Symptom.** After pins-only hydrate, a local upgrade edit could replace the under-budget pins cache with a ~44 MB expanded snapshot. The browser then stored the over-budget sentinel, so the next reopen lost the cached garage.

**Cause.** Hydrate already cached the thin GET body, but `commit()` still wrote the in-memory expanded state.

**Check.** Isolated revision **81**: durable/pins projection is about **0.83–0.90 MB**; expanded in-memory JSON is about **44.0 MB**. The 2 MiB cache budget accepts the pins row and rejects the expanded snapshot.

**Fix.** Hydrate and `commit()` both cache `browserCacheWorkspaceState()`, which keeps pins, cars, and overlays and drops catalog trees. Cold start still paints with `allowPinsOnly`, then expands from `/catalog/performance-release`.

**Status.** Fixed in the worktree client served by **8444** and personal **5191**.

---

## 23. Personal 5191 / 8791 stayed on the main checkout

**Symptom.** Worktree API and client fixes never appeared on the personal URL. **8791** kept serving `fixture-car`, and status still printed the worktree path.

**Cause.** launchd exported `GL_ISOLATED_REPO_ROOT=/Users/tom/garageledger-rc`, and the boot script chose that root before reading the env file. `ensure` also left a healthy stale process running. The env file already named the worktree.

**Check.**

```sh
./scripts/gl-isolated-accept-stack.sh status
# api_cwd and ui_cwd should match repo=
curl -sS http://127.0.0.1:8791/catalog | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))'
```

**Fix.** Load the env file first, restart UI before API when cwd or server code is stale, and point launchd at the worktree. Personal URL stays **5191 / 8791**.

**Status.** Fixed. Live check: **5191** and **8791** cwd is the worktree; personal catalog is **359** cars; performance-release **44** returns **200**.

---

## 24. Signed-in reopen treated the pins cache as unsaved work

**Symptom.** The first signed-in hydrate finished, but a reload kept the browser copy, marked the garage unsaved, and left catalog-backed views without expanded trees.

**Cause.** Browser cache now stores the pins-only row. Cold start paints that row with `allowPinsOnly`, so the in-memory garage has cars and no catalog. Hydrate then compared that incomplete copy with the expanded PostgreSQL garage and kept the local copy because the strings differed.

**Check.** Sign in with a disposable account, wait for `Saved to PostgreSQL`, then reload. The chip should return to saved, and Compare gold-max should still show catalog ranks. Do not use the protected `tw5126` login for this check.

**Fix.** If the local copy still needs a pins expand and the user has not edited, adopt the expanded PostgreSQL garage. Dirty local work is still kept, after the same expand so catalog trees are present. The release loader memoizes each pin so the server row and cache copy share one fetch.

**Status.** Fixed in the worktree client. A disposable 300-car signed-in garage on **5191** and **8444** reloaded to **Saved**, `GET /workspace` stayed **73,731** bytes, and each performance release was fetched once. The protected row stayed revision **81**, **901,896** bytes, pins-v1.

---

## 25. Two GarageLedger databases made the live copy unclear

**Symptom.** Postgres was listening on both **5545** and **5556**. It was unclear which database the app used, and which copy was newer.

**Cause.** **5545** was the original Compose operator database, created 2026-12-09. **5556** was created 2026-12-11 as the isolated accept database and later became the authenticated personal database. The signed-in app on **8791** and **8792** already used **5556**. **5545** last changed on 2026-12-11, had no accounts, and stopped at migration `006`. **5556** holds `tw5126` revision **81**, migrations through `008`, and the performance catalog releases.

**Check.** `docker ps` should show `gl-ci-accept-pg` on **5556**. Port **5545** should not listen. Both APIs should have an established connection to **5556**.

**Fix.** Dump **5545**, restore-rehearse that dump, then stop and remove container `garageledger-db-1`. Keep volume `garageledger_pg` and the dump under `~/GarageLedger-Backups/pg-5545-retire-<ts>/`. The API refuses **5545** and **5544**. `make boot` wakes **5556** only.

**Status.** Fixed. GarageLedger has one live database: **5556**.

---

## Open leftovers

These are known and still true:

1. Personal URL is still **5191 / 8791**. v2 on **8444** is parallel until an explicit cutover.
2. Signed-in `GET /workspace` for the protected revision **81** owner is still unmeasured, because the `tw5126` credential freeze stays in effect. A disposable signed-in 300-car garage hydrated on **5191** and **8444** from a **73,731** byte pins-v1 body. The protected row remains revision **81**.
3. Operator notes under `docs/superpowers/` stay local and unpublished.
4. Retired Compose volume `garageledger_pg` is kept offline as a recovery copy. It is not a second live database.

## After a server or cert change

```sh
# 1. Confirm you are not touching 5545/5544
make v2-status

# 2. Rebuild the origin. ensure restarts 8792 only when server/src code changed:
make v2

# 3. Recheck
curl -sS -o /dev/null -w 'tls %{ssl_verify_result} http %{http_version}\n' --http2 https://127.0.0.1:8444/health
/opt/homebrew/opt/curl/bin/curl -sS -o /dev/null -w 'h3 %{ssl_verify_result} http %{http_version}\n' --http3-only https://127.0.0.1:8444/health
curl -sS http://127.0.0.1:8792/catalog | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))'
```

If the browser warns, inspect the cert issuer before changing trust settings. If `/catalog` is one fixture car, the API process is stale or the performance releases are missing. If `GET /workspace` is tens of megabytes, that API is still expanding on read.
