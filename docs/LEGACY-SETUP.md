# GarageLedger 0.1 — React local alpha

Historical setup notes. The current accepted stack is UI **5191**, API **8791**, Postgres **5556**. Retired Compose **5545** and the older **5173 / 8787** lab defaults below are not the current path.

Independent personal garage companion for Asphalt Legends. This is a new React/Vite frontend and local data model, not a deployed SaaS. The existing Python V2 backend is preserved in `legacy/` for reference; it is not used by the React application.

## Run
Requires Node.js 20.19+ or 22.12+ and npm. In this folder run `npm install`, then `npm run dev`. Open the URL printed by Vite. `npm run build` builds the static application. `npm test` runs dependency-free model tests.

## Workflow
Open local workspace, then Import / Export; choose an A9Garage JSON or V2 exported snapshot, review and apply. In My Garage, use Bulk edit to assign classes, maximum stars and current stats; verify only after checking the game. Unknown class and max stars are deliberately blank. Select cars in Collection or Compare, choose a baseline, and switch between Cards, Table, Charts and Heatmap. Cards fall back to a table above four selections. Edit regular parts or equipped EVO component text separately; this invalidates current stats. Download a full backup regularly. Backup import replaces local state; original A9 imports reconcile the active roster. V2 modes are preserved as legacy metadata, with the selected legacy observation carried over as a draft, not verified. V2 snapshots do not contain full historical SQLite data; retain your V2 database separately.

## Boundaries
Browser localStorage only; use one tab. Storage quota and browser deletion can lose data, so keep JSON backups. No cloud identity, OAuth, PostgreSQL, catalog ingestion, reference effects or costs. No images bundled, no screenshot automation. The original-format export only contains supported original fields; compatibility with the external website has not been tested. Comparisons only display verified current values. Imported manual ranks are hints. Import changes invalidate observations, but invisible in-game changes require manually updating parts or recording new observations. Draft edits are not included in downloaded backups until saved. Current/max stars and classes are manual until reference catalog integration. This release does not yet support multiple active build configurations or owned EVO inventory. The user must manually record the current equipped state. No production claims.

## Verification
Six Node model tests passed, including the actual November 20 A9Garage export (274 unlocked, 24 locked). npm registry was unreachable in the build environment, so dependencies could not be installed and the JSX build and browser behavior remain untested. No lockfile was generated. Run npm install, npm run build and browser smoke tests before relying on this release.

## 0.2 database development milestone (supersedes storage/catalog limitations above)
Requires Docker Compose, Node 22 and npm. Copy `.env.example` to `.env`, choose a local password. Run `docker compose up -d db`, wait until `docker compose ps` reports healthy, then `./db/migrate.sh`. Run `npm install`. In separate terminals run `npm run api` and `npm run dev`. Frontend 5173, API 8787, host PostgreSQL 5545 (container 5432). Change GL_DB_PORT or GL_API_PORT in .env if busy; for API changes set VITE_GL_API_URL in .env too. Vite fails rather than silently choosing another port. The services bind to loopback. Do not deploy this unauthenticated local API or share its port.

Settings > Local PostgreSQL offers explicit connect, save snapshot, restore snapshot and catalog load. Browser persistence remains the primary editing store. Revision conflicts prevent blind simultaneous writes; inspect again and reconcile manually. Export JSON before restoring/replacing. The schema normalizes reference tables but personal state is currently a JSONB snapshot, NOT a normalized multi-tenant database. OAuth, account isolation, automated sync, reference cost UI and EVO part selectors are future milestones. See docs/CATALOG.md for reference acquisition and publishing. Docker, PostgreSQL, npm dependency installation, SQL execution and browser integration could not be tested here. Model tests and JS syntax checks were run; do not treat this as production ready.

## v0.3 — Colima/K3s and data investigation

Use your existing Colima context. No Docker Compose database is needed for this path. Do not run both databases on host port 5545.

```sh
kubectl config get-contexts
export GL_KUBE_CONTEXT=colima # substitute your actual context name
kubectl --context "$GL_KUBE_CONTEXT" get nodes
kubectl --context "$GL_KUBE_CONTEXT" get storageclass
kubectl --context "$GL_KUBE_CONTEXT" create namespace garageledger --dry-run=client -o yaml | kubectl --context "$GL_KUBE_CONTEXT" apply -f -
# Generate a fresh secret only for a new DB. Keep the same password in .env.
GL_PASS=$(openssl rand -hex 24)
kubectl --context "$GL_KUBE_CONTEXT" -n garageledger create secret generic postgres-credentials --from-literal=password="$GL_PASS"
printf 'GL_DB_PASSWORD=%s\nGL_DB_PORT=5545\nGL_API_PORT=8787\n' "$GL_PASS" > .env
unset GL_PASS
kubectl --context "$GL_KUBE_CONTEXT" apply -f k8s/postgres.yaml
./k8s/migrate.sh
kubectl --context "$GL_KUBE_CONTEXT" -n garageledger port-forward --address 127.0.0.1 svc/postgres 5545:5432
```

Keep port-forward running. In separate terminals use `npm install`, `npm run api`, `npm run dev`. If 5545 is occupied, select another free port in both .env and port-forward. Default StorageClass required. PVC is independent of any previous Compose volume; export/restore data before switching. Do not recreate the secret for an initialized database without coordinated password rotation. This is local development only; the API has no account authentication.

### Data investigation

`python3 tools/audit_export.py path/to/export.json` reports missing-data review queues. `tools/capture_garage.js` is an experimental DevTools script for the user's own visible garage: open the garage, show all unlocked cars, inspect the script, run it, choose the corresponding export. It matches visible Edit controls and names conservatively, saves raw visible card text plus missing IDs; it does not parse values as actual stats. Split names, virtualized cards, or changed markup can prevent matches. Do not bypass browser paste warnings; use a reviewed DevTools snippet. No live-browser test performed.

`tools/capture_public.js` captures visible tables on one public car page (after confirming applicable reuse terms). Save captures in a directory; `python3 tools/normalize_capture.py captures --version local-001 > normalized.json` validates exact stock/max table layout. It intentionally rejects unfamiliar layouts. `node tools/catalog.mjs normalized.json` previews; publication requires authorization. Reference values do not equal personal observed stats. No bulk automated scraping enabled. Costs and EVO effects still require source investigation. No captured user data is bundled in this release.
