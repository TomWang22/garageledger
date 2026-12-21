# GarageLedger engineering

This document explains why GarageLedger is built the way it is. The short product overview is in [README.md](README.md). Runbooks stay in `docs/`.

## The job

A player needs one private record of a garage: which cars are owned, what is confirmed in the game, what a catalog suggests, and what an upgrade would cost. Those facts arrive from different places, at different times, with different trust.

GarageLedger is the reconciliation layer. It stores evidence, proposes candidates, and waits for a person before a number becomes a verified observation.

The Asphalt Legends domain is specific. The engineering problems are the ones that appear whenever a system has to join incomplete vendor data with human judgment:

| Industry problem | How it shows up here |
|---|---|
| Incomplete source extracts | Ownership JSON lists cars and progression, and omits current performance |
| Schema drift | Tracker cards, OCR text, and catalog dumps change layout and field names |
| Identity collision | The same vehicle can appear under display names, provider IDs, and local IDs |
| Ambiguous keys | Rank does not uniquely identify an upgrade configuration |
| Source-of-truth confusion | Catalog, website, and game can disagree |
| Silent imputation | Filling a blank with a catalog guess looks complete and is wrong |
| Lost lineage | A later edit can hide whether a stat was typed, captured, or calculated |
| Oversized working copies | Expanding every catalog tree into the personal row makes save, cache, and reload expensive |
| Browser origin cost | A garage page load is many hashed assets plus a handful of API calls |
| Private multi-tenant data | One person's garage must never be addressed by a client-supplied owner id |

## Design rules

1. **Keep evidence classes separate.** Ownership, public reference, tracker/OCR capture, calculated candidate, and verified observation are different kinds of fact.
2. **Unknown stays unknown.** Parsers retain raw input. Unsupported layouts are rejected or kept raw.
3. **Candidates never overwrite verified values.** Quick Config, batch enrichment, and catalog refresh write candidates. Verify is a human step.
4. **Provenance is per metric.** Top speed and handling can come from different sources on the same car.
5. **Owned stars and upgrade profile are independent.** A car can be owned at 3 stars and still be discussed against a 6-star reference profile.
6. **Fail closed.** Compare does not substitute gold-max for a missing current stat. Investment shows exact remaining cost only when the schedule is complete.
7. **Identity is server-derived.** The browser does not choose the workspace owner key.
8. **Local-first until a later gate is proven.** Loopback APIs, one Postgres database, no public bind in local modes.

## Evidence flow

```mermaid
flowchart TB
  subgraph Sources
    JSON[Ownership JSON]
    Shot[Screenshot / tracker capture]
    Cat[Authorized catalog release]
    Game[In-game check]
  end
  JSON --> Parse[Strict parse / identity reconcile]
  Shot --> Parse
  Cat --> Ref[Versioned reference store]
  Parse --> Queue[Review queue]
  Ref --> Queue
  Queue --> Draft[Draft candidate]
  Game --> Verify[Verified observation]
  Draft --> Verify
  Verify --> WS[Personal workspace]
  WS --> Views[Collection / Compare / Investment]
```

Import is preview-then-apply. Capture tools run in the user's browser, keep raw card text, and make no hidden network calls. OCR is local. A tracker value can be loaded as a draft. It becomes verified only after the operator confirms it against the game.

Catalog publication is a separate path. Raw provider dumps stay private. A release is versioned, hashed, and published only after review. `reuse_authorized` is a local-use attestation. Redistribution stays a separate flag and defaults to false. Unknown game versions are never marked compatible.

## Why the product is split into these workspaces

Six primary surfaces keep review, editing, and analysis from collapsing into one screen:

- **Home / Overview** — roster health and coverage, without editing
- **My Garage** — collection, bulk edit, completion, quick config, parts
- **Compare** — current, stock, gold-max, and reference modes with labels
- **Investment** — remaining cost where the schedule is exact
- **Import & Review** — acquire, parse, reject, history
- **Settings** — account, backup, save/restore

Progressive disclosure matters because a 300-car garage cannot be a single spreadsheet. Completion exists to show what is still unconfirmed, rather than painting every catalog number as if it were observed.

## Persistence

PostgreSQL **5556** is the one GarageLedger database. JSONB `workspaces` snapshots remain the compatibility record. Normalized personal tables were added beside that snapshot so cars, revisions, metric observations, slot states, and evidence can be queried without throwing the snapshot away.

The durable personal row is pins-only. `GET /workspace` returns the pins and overlays. The client then loads shared `/catalog/performance-release/:provider/:id` trees and expands locally. That split exists because an expanded garage once downloaded about 36.8 MB for a stored row of about 0.90 MB, and the browser cache has a 2 MiB budget. Shared catalog trees are the same cars every account reopens; the pins row is the private part.

`GET /workspace/export` still returns the expanded recovery snapshot. Browser cache stores the pins row. After expand, PostgreSQL wins unless the user already edited.

Saves use revision checks. Dual-write keeps JSONB and normalized tables in one transaction. Incremental sync keeps stable vehicle IDs and soft-removes absent cars.

## Identity and auth

`local_account` is the product login on this machine: username and password in Postgres, HttpOnly session cookie, CSRF on mutating requests. The workspace key is `account:<uuid>` from the server session.

`local` remains an offline lab mode. `account` / Supabase adapters exist and stay dormant until live two-account acceptance is possible.

Local modes refuse a production profile and a non-loopback bind. Passwords are argon2id. Session tokens are stored hashed. Bootstrap works only while zero accounts exist.

This is the same isolation pattern used by any private ledger: authenticate the caller, derive the tenant on the server, and keep personal reads behind that tenant.

## Runtime

```mermaid
flowchart LR
  subgraph Personal
    B1[Browser] --> UI[Vite 5191 HTTP/1.1]
    B1 --> A1[API 8791 HTTP/1.1]
  end
  subgraph V2
    B2[Browser] -->|TLS HTTP/2 TCP or HTTP/3 UDP| Caddy[Caddy 8444]
    Caddy -->|HTTP/1.1| Dist[dist hashed files]
    Caddy -->|HTTP/1.1| A2[API 8792]
  end
  A1 --> PG[(Postgres 5556)]
  A2 --> PG
```

v1 is the accepted personal stack. Vite and Node speak HTTP/1.1 on loopback. That is enough for one operator on this Mac.

v2 exists because the product use is repeated garage opens: many hashed assets, shared catalog reads, and small private workspace calls. HTTP/1.1 connection limits and repeated setup sit on the browser hop. Caddy terminates TLS and offers HTTP/2 and HTTP/3 there. Node stays HTTP/1.1 behind Caddy. Rewriting the API to speak HTTP/2 would spend the work on the wrong hop.

Hashed `/assets/*` are immutable. HTML is `no-cache`. `/workspace` and `/auth` stay uncached. Shared catalog reads may be cached briefly. The v2 cookie is `Secure` because the browser origin is HTTPS.

HTTP/3 is the last browser protocol on that origin. HTTP/2 remains the TCP fallback and advertises `Alt-Svc`. Proof is on the wire: UDP **8444**, QUIC, and the actual app paths. The product-wide walk is 25 paths on HTTP/1.1, HTTP/2, and HTTP/3. Measured tables: [docs/V2-TRANSPORT-BENCHMARK.md](docs/V2-TRANSPORT-BENCHMARK.md). Personal **5191 / 8791** stay up. There is no cutover unless an operator asks for one.

Retired Compose **5545** stays down. Auction ETL **5544** and Auction Caddy **8501 / 8521** stay out of this stack. Kubernetes is not a development dependency.

## Why verification looks like this

A green unit test is not operator approval. Capture coverage, parser rejects, and in-game confirmation are measured separately. Synthetic fixtures can prove parser shape. They cannot prove a live garage.

Packet captures for the v2 origin filter to the requests under test. A browser also fetches Google Fonts and other background traffic; those hops are not GarageLedger origin traffic.

Health endpoints prove a process is up. Using the app means the landing page, hashed assets, `/health`, `/auth/me`, then the signed-in hydrate path: `/workspace`, performance releases, catalog, artwork, and EVO rows as the UI actually requests them.

## What this repo refuses to claim

- Validated slot-specific EIP effects, until independent evidence exists
- General OCR reliability beyond measured samples
- Hosted multi-user production, until live isolation acceptance exists
- Redistribution rights for third-party catalogs
- Affiliation with Gameloft or A9Garage

## Where the details live

| Topic | Document |
|---|---|
| Boot and recovery | [docs/BACKUP-AND-RECOVERY.md](docs/BACKUP-AND-RECOVERY.md) |
| Auth | [docs/AUTH.md](docs/AUTH.md) |
| Catalog | [docs/CATALOG.md](docs/CATALOG.md) |
| Personal acquisition | [docs/PERSONAL-ACQUISITION.md](docs/PERSONAL-ACQUISITION.md) |
| Normalized store | [docs/NORMALIZED-PERSISTENCE.md](docs/NORMALIZED-PERSISTENCE.md) |
| v2 origin | [docs/V2-INFRA.md](docs/V2-INFRA.md) |
| HTTP/2 decision | [docs/adr/0001-http2-at-the-v2-origin.md](docs/adr/0001-http2-at-the-v2-origin.md) |
| HTTP/3 decision | [docs/adr/0002-http3-at-the-v2-origin.md](docs/adr/0002-http3-at-the-v2-origin.md) |
| Transport benchmark | [docs/V2-TRANSPORT-BENCHMARK.md](docs/V2-TRANSPORT-BENCHMARK.md) |
| Infra bugs | [docs/V2-RUNBOOK.md](docs/V2-RUNBOOK.md) |
| Remaining product gates | [docs/ROADMAP.md](docs/ROADMAP.md) |
