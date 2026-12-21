# GarageLedger

**Import. Reconcile. Compare. Preserve.**

GarageLedger is a local-first ledger for an Asphalt Legends garage. It keeps ownership, public reference data, tracker captures, and in-game observations as separate evidence, then lets a person confirm values before they become facts.

The game is niche. The problem is not. Incomplete exports, drifting schemas, colliding identities, and guessed numbers show up in finance, inventory, healthcare, and any system that mixes vendor files with human review.

Design rationale lives in [ENGINEERING.md](ENGINEERING.md). Operator commands live in the docs linked below.

## Why this exists

An ownership export can say which cars you have. It does not reliably say current performance, max stars, class, installed parts, or remaining cost. A public catalog can describe a stock or gold-max profile. A tracker card can show what a website rendered. None of those is proof of the car sitting in the game.

GarageLedger keeps those sources apart. Candidates stay candidates until someone checks the game. Unknown stays unknown. Rank is not treated as a unique upgrade configuration.

That is the same discipline used for:

- **ETL and schema drift** — vendor files change shape; parsers keep raw input and reject unknown layouts
- **Identity resolution** — the same car can appear under different names and IDs
- **Human-in-the-loop validation** — automation proposes, a person confirms
- **Data lineage** — every metric keeps its source and confirmation state
- **Fail-closed analytics** — Compare and Investment leave blanks blank
- **Local-first private data** — the garage stays on this machine until a later hosted gate is actually proven

## How the pieces connect

```mermaid
flowchart LR
  Own[Ownership export] --> Review[Import and Review]
  Capture[Tracker / screenshot capture] --> Review
  Catalog[Versioned public catalog] --> Review
  Review --> Confirm[Human check against the game]
  Confirm --> Garage[Personal garage]
  Garage --> Compare[Compare]
  Garage --> Invest[Investment]
  Garage --> Backup[JSON backup / Postgres]
```

```mermaid
flowchart TB
  Browser[Browser] --> V1[Personal UI 5191]
  Browser --> V2[v2 origin 8444 HTTP/2 or HTTP/3]
  V1 --> API1[API 8791]
  V2 --> API2[API 8792]
  API1 --> DB[(Postgres 5556)]
  API2 --> DB
```

Personal use stays on **http://127.0.0.1:5191**. The v2 origin is parallel: **https://127.0.0.1:8444**. Both talk to Postgres **5556**.

## User flows

**Open a garage.** Sign in, land on Home, then My Garage. Collection shows class, stars, and whether each stat is verified, tracker, or estimate.

**Bring in cars.** Import & Review accepts an ownership JSON, a screenshot, or a catalog pick. Preview the parse. Apply only after the counts look right. Unsupported rows stay raw.

**Confirm a value.** In Bulk edit or Completion, load a candidate as a draft, check the game, then Verify. Calculated and catalog numbers do not overwrite a confirmed observation.

**Compare two cars.** Compare uses verified current stats by default. Stock, gold-max, and reference modes stay labeled. A missing current value stays blank.

**Plan upgrades.** Investment shows remaining cost only when the schedule is complete. Partial coverage is labeled as a bound.

**Keep a copy.** Backup JSON from the shell, or save/export in Settings. Reload should restore the same garage.

## Run

```sh
cp .env.example .env   # set GL_DB_PASSWORD and GL_BOOTSTRAP_TOKEN
make boot
make status
npm ci
```

Open http://127.0.0.1:5191. API health: http://127.0.0.1:8791/health.

```sh
make v2
make v2-status
```

v2 serves the production UI at https://127.0.0.1:8444. API **8792** stays HTTP/1.1 behind Caddy.

## Docs

| Need | Read |
|---|---|
| Why the design is like this | [ENGINEERING.md](ENGINEERING.md) |
| Boot, backup, restore | [docs/BACKUP-AND-RECOVERY.md](docs/BACKUP-AND-RECOVERY.md) |
| Accounts and password recovery | [docs/AUTH.md](docs/AUTH.md) |
| Catalog publication | [docs/CATALOG.md](docs/CATALOG.md) |
| Import and capture | [docs/EXTRACTION.md](docs/EXTRACTION.md), [docs/PERSONAL-ACQUISITION.md](docs/PERSONAL-ACQUISITION.md) |
| v2 origin, HTTP/2, HTTP/3 | [docs/V2-INFRA.md](docs/V2-INFRA.md), [ADR 0001](docs/adr/0001-http2-at-the-v2-origin.md), [ADR 0002](docs/adr/0002-http3-at-the-v2-origin.md) |
| Product-wide transport benchmark | [docs/V2-TRANSPORT-BENCHMARK.md](docs/V2-TRANSPORT-BENCHMARK.md) |
| Operator checklist | [docs/OPERATOR-WALKTHROUGH.md](docs/OPERATOR-WALKTHROUGH.md) |

## Boundaries

Local modes bind to loopback. Hosted multi-user production is unclaimed until live isolation acceptance exists. A9Garage and ASEC are independent sources. GarageLedger is not affiliated with Gameloft or A9Garage. No game images or third-party catalog dumps are bundled.
