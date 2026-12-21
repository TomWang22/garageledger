# Local infrastructure and GitHub handoff

## Primary path: one GarageLedger database

Kubernetes / K3s is **not** required for development or V1. GarageLedger PostgreSQL runs as `gl-ci-accept-pg` on the existing Colima Docker runtime. Personal v1 and the parallel v2 origin share that database.

| Component | Address | Port |
|---|---|---:|
| Personal Vite UI | 127.0.0.1 | 5191 |
| Personal Node API | 127.0.0.1 | 8791 |
| GarageLedger PostgreSQL | 127.0.0.1 | 5556 |
| v2 HTTPS origin | 127.0.0.1 | 8444 |
| v2 Node API | 127.0.0.1 | 8792 |

Auction ETL on **5544** stays untouched. Retired Compose GarageLedger on **5545** stays down. Do not restart Colima or touch other containers.

| Isolated resource | Name |
|---|---|
| Container | `gl-ci-accept-pg` |
| Database / user | `garageledger` / `garageledger` |
| Image | `postgres:17` |

```mermaid
flowchart LR
  UI[Vite 5191] --> API[Node 8791]
  Caddy[Caddy 8444 HTTP/2+HTTP/3] --> V2API[Node 8792]
  API --> DB[Postgres 127.0.0.1:5556]
  V2API --> DB
  subgraph Colima[Colima Docker runtime]
    GL[gl-ci-accept-pg :5556]
    ETL[Auction ETL postgres :5544]
  end
  DB --> GL
```

## Setup

```sh
colima status
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
make boot
make status
```

Never kill another application's listener. Do not restart, stop, reset or reconfigure Colima for GarageLedger. Do not start Compose project `garageledger` on **5545**.

Copy `.env.example` to `.env` and set a local password (file is gitignored):

```sh
cp .env.example .env
# edit GL_DB_PASSWORD and GL_BOOTSTRAP_TOKEN
./db/migrate.sh --target=isolated
```

Health check: `curl -fsS http://127.0.0.1:8791/health`. A successful health check does not establish production readiness.

Do not run a second GarageLedger Postgres on **5556**. Do not use `docker volume rm garageledger_pg`, global Docker prune, or commands that remove Auction ETL containers/volumes. The retired **5545** volume is kept only as a recovery copy.

v2 origin: `make v2` and `make v2-status`. See [v2 infrastructure](V2-INFRA.md).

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

Never commit `.env`, private exports, raw captures, HAR files, database dumps, tokens or third-party catalog dumps. Commit `package-lock.json`. CI uses `npm ci`, JavaScript tests, the Vite build and the Python normalization test; PostgreSQL integration tests use an isolated CI service database on **5556**, never Auction ETL.
