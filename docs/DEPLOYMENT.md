# Local infrastructure and GitHub handoff (v0.8.3)

## Primary path: Docker Compose on Colima Docker

Kubernetes / K3s is **not** required for development or V1. GarageLedger PostgreSQL runs as an isolated Compose project on the existing Colima Docker runtime.

| Component | Address | Port |
|---|---|---:|
| React/Vite | 127.0.0.1 | 5173 |
| Node API | 127.0.0.1 | 8787 |
| GarageLedger PostgreSQL (host) | 127.0.0.1 | 5545 |
| PostgreSQL (container) | db:5432 | 5432 |

Auction ETL and other workloads must remain untouched. Avoid host ports **5440** and **5544**. Availability of **5545** must still be checked on the Mac.

| Compose resource | Name |
|---|---|
| Project | `garageledger` |
| Container | `garageledger-db-1` |
| Network | `garageledger_net` |
| Volume | `garageledger_pg` |
| Database / user | `garageledger` / `garageledger` |
| Image | `postgres:17` |

```mermaid
flowchart LR
  UI[React 5173] --> API[Node 8787]
  API --> DB[Postgres 127.0.0.1:5545]
  subgraph Colima[Colima Docker runtime]
    GL[Compose project garageledger]
    ETL[Auction ETL postgres :5544]
  end
  DB --> GL
```

## Setup

```sh
colima status
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
lsof -nP -iTCP:5545 -sTCP:LISTEN
```

No output on the `lsof` check generally means 5545 is free. Never kill another application's listener. Do not restart, stop, reset or reconfigure Colima for GarageLedger.

Copy `.env.example` to `.env` and set a local password (file is gitignored):

```sh
cp .env.example .env
# edit GL_DB_PASSWORD
docker compose -p garageledger up -d db
./db/migrate.sh
```

In separate terminals:

```sh
npm ci
npm run api
npm run dev
```

Health check: `curl -fsS http://127.0.0.1:8787/health`. A successful health check does not establish production readiness. Personal persistence is still explicit JSON snapshot save/restore against the `workspaces` table — not normalized multi-tenant storage.

Do not run Compose and any optional Kubernetes Postgres on the same host port. Do not use `docker compose down -v`, global Docker prune, or commands that remove Auction ETL containers/volumes.

## Optional Kubernetes examples

The files under `k8s/` are **optional, untested examples**. They are unnecessary for V1. See `k8s/README.md`. Do not apply them unless the operator explicitly chooses that path.

## GitHub repository

Suggested name: `garageledger`. Start private while reviewing third-party permissions and personal data.

```sh
npm ci
npm test
npm run build
python3 tools/test_capture.py
git status --short
git diff --cached --stat
```

Never commit `.env`, private exports, raw captures, HAR files, database dumps, tokens or third-party catalog dumps. Commit `package-lock.json`. CI uses `npm ci`, JavaScript tests, the Vite build and the Python normalization test; PostgreSQL integration tests use an isolated CI service database, never Auction ETL.
