# Clean installation verification (local-first)

This procedure proves a **fresh** GarageLedger install without using the operator’s existing `garageledger` database on port **5545**.

## Isolation rules

| Resource | Port / name | Touched? |
|---|---|---|
| Auction ETL Postgres | 5544 / `auction-etl-db-1` | **Never** |
| Operator GarageLedger | 5545 / project `garageledger` | **Never** |
| Fresh install probe | **5546** / project `garageledger-fresh` | Temporary |

## Automated probe

```sh
# From repository root (Colima Docker already running)
./tools/fresh_install_verify.sh
# Private report (gitignored): private/fresh-install-v100rc1.json
```

The script:

1. Records Auction ETL `StartedAt`
2. Starts `compose.fresh-install.yaml` on `127.0.0.1:5546` (ephemeral loopback **trust** auth — no Compose password literals)
3. Applies `db/001*.sql` … `db/004*.sql` to an empty volume
4. Sets a process-local owner password and creates `garageledger_app` via `tools/setup_app_role.mjs`
5. Starts the API on `127.0.0.1:8797` in local dual-write mode
6. PUT/GET `/workspace`, restarts **only** the fresh DB, confirms persistence
7. Asserts Auction ETL start time unchanged
8. Tears down the fresh project and volume (`FRESH_CLEANUP=1` default)

## Manual operator install (day-to-day)

```sh
cp .env.example .env          # set GL_DB_PASSWORD and GL_BOOTSTRAP_TOKEN (openssl rand -hex 32); see docs/AUTH.md
lsof -nP -iTCP:5545 -sTCP:LISTEN
docker compose -p garageledger up -d db
./db/migrate.sh
node --env-file=.env tools/setup_app_role.mjs   # optional but recommended
npm ci
npm run api    # 127.0.0.1:8787
npm run dev    # 127.0.0.1:5173
```

Open http://127.0.0.1:5173 → **Open local workspace**.

### Synthetic demo (no A9Garage / Supabase / private dumps)

```sh
node tools/seed_demo_workspace.mjs
# Import fixtures/demo-workspace.json via Import & Review → File import
# Or start from fixtures/demo-garage.json + load fixtures/demo-catalog.json into catalog
```

Demo vehicles are labeled **Demo …** and `demo: true`.

## Backup and recovery

- UI: **↓ Backup JSON** / Import & Review → File import
- Settings: Save / Restore PostgreSQL snapshot (revision-checked)
- Never `docker compose down -v` on the operator `garageledger` project unless intentionally destroying data
