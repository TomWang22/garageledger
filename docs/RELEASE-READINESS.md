# Release readiness notes (v0.9.3)

- Repository license file: **not present** — fan project; no third-party endorsement; redistribution of third-party catalogs not authorized. Add an explicit LICENSE before any public binary redistribution claim.
- No service-role or production secrets in tracked files; `.env` gitignored.
- Runtime: `garageledger` owns tables; `garageledger_app` has `rolbypassrls=false`; personal tables RLS-enabled.
- Local mode rejected in production profiles; default bind 127.0.0.1.
- Upload limit 20MB (API); Playwright + unit + integration in CI.
- Fresh install: `cp .env.example .env`, Compose db on 5545, `./db/migrate.sh`, `npm ci`, `npm run api`, `npm run dev`.
- Backup: browser Backup JSON + Settings PostgreSQL save/export; never `docker compose down -v`.
- Auction ETL 5544 untouched.
