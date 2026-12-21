# Release readiness notes (v0.9.3)

- Repository license file: **not present** — fan project; no third-party endorsement; redistribution of third-party catalogs not authorized. Add an explicit LICENSE before any public binary redistribution claim.
- No service-role or production secrets in tracked files; `.env` gitignored.
- Runtime: `garageledger` owns tables; `garageledger_app` has `rolbypassrls=false`; personal tables RLS-enabled.
- Local mode rejected in production profiles; default bind 127.0.0.1.
- Upload limit 20MB (API); Playwright + unit + integration in CI.
- Fresh install: `cp .env.example .env`, `make boot` for Postgres **5556**, `./db/migrate.sh --target=isolated`, `npm ci`. Accepted UI/API stay **5191 / 8791**.
- Backup: browser Backup JSON + Settings PostgreSQL save/export; never delete volume `garageledger_pg` or the live **5556** data.
- Auction ETL 5544 untouched. Retired Compose 5545 stays down.
