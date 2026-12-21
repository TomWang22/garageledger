# GarageLedger v2 infrastructure

Why this origin exists: [ENGINEERING.md](../ENGINEERING.md).

v1 remains the accepted personal stack: Vite dev **5191**, API **8791**, Postgres **5556**. Those app ports speak HTTP/1.1.

v2 puts a TLS origin in front of a production UI and a dedicated API process. Browsers get one HTTPS host, hashed assets, and multiplexed requests over HTTP/2 or HTTP/3. Caddy then talks HTTP/1.1 to the production files and to API **8792**. That split is the design: HTTP/2 and HTTP/3 are the browser protocols; HTTP/1.1 is the loopback upstream protocol.

See [ADR 0001](adr/0001-http2-at-the-v2-origin.md), [ADR 0002](adr/0002-http3-at-the-v2-origin.md), the [product-wide transport benchmark](V2-TRANSPORT-BENCHMARK.md), and the [v2 bug runbook](V2-RUNBOOK.md).

| Piece | v1 | v2 |
|---|---|---|
| Browser origin | `http://127.0.0.1:5191` | `https://127.0.0.1:8444` |
| UI | Vite dev server | `dist/` hashed production build |
| API | `127.0.0.1:8791` | `127.0.0.1:8792` |
| Database | `5556` | `5556` |
| Protocol at the browser | HTTP/1.1 | HTTP/2 on TCP **8444**, HTTP/3 on UDP **8444** |
| Protocol behind Caddy | n/a | HTTP/1.1 to files and **8792** |

```sh
make v2
make v2-status
```

`/workspace` and `/auth` stay uncached. Hashed `/assets/*` files are immutable. Shared `/catalog` and `/catalog/evo-reference` responses may be cached briefly; they are the same car data every account reopens. Caddy compresses responses. The v2 API sets `Secure` session cookies because the browser origin is HTTPS. `local_account` still runs as loopback development; production profile remains rejected for that auth mode.

`make v2` restarts API **8792** when `server/` or `src/` hashes differ from the last healthy start. A healthy process with unchanged code stays up. Personal **5191** and **8791** keep their ports. The isolated boot path restarts them when the live cwd is the wrong checkout or **8791** server code is stale.

The loopback certificate is issued by the already-installed mkcert local CA when `mkcert` is available, covering `127.0.0.1` and `localhost`. That lets a browser open `https://127.0.0.1:8444` without a self-signed warning. Safari and Chrome use the macOS trust store. Firefox **159** on this Mac also imports those third-party roots, so the mkcert warning about missing `certutil` does not block this origin.

On the isolated database, `GET /catalog` serves the latest verified Standard performance releases when those trees exist, and falls back to `car_versions` otherwise. EVO rows stay on `/catalog/evo-reference`. Pins-only `GET /workspace` returns the durable pins row. The client then loads `/catalog/performance-release/:provider/:id` and expands locally. Browser cache stores that pins row after hydrate and after local edits, so a ~0.90 MB garage stays under the 2 MiB localStorage budget. A signed-in reload expands that pins cache and adopts the PostgreSQL garage unless the user already edited. `GET /workspace/export` still returns the expanded recovery snapshot.

Never point v2 at retired Compose **5545** or Auction ETL **5544**. Do not reuse Auction Caddy **8501** / **8521**.
