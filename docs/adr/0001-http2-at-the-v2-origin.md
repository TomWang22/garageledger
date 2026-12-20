# ADR 0001: Terminate HTTP/2 at the v2 origin

- Status: Accepted
- Date: 2026-12-19
- Deciders: GarageLedger operators

## Context

GarageLedger v1 is the accepted personal stack: Vite **5191**, Node API **8791**, Postgres **5556**. A browser talking to those ports uses HTTP/1.1. There is no HTTP/1.2.

The product use is multi-user: many people reopen the same cars, rarely re-export from A9Garage, and edit upgrades. That traffic is a page load of many hashed assets plus a handful of API calls, then later small workspace saves. The expensive hop is the browser origin, where HTTP/1.1 connection limits and repeated TLS/TCP setup show up. The Node and Vite processes sit on loopback behind that origin.

v2 therefore needs a production UI, one HTTPS host, HTTP/2 at the browser, and cache rules that match shared car data versus private workspaces. Rewriting Vite or `http.createServer` to speak HTTP/2 would spend the overhaul on the wrong hop.

## Decision

HTTP/2 is terminated at Caddy on `https://127.0.0.1:8444`.

```text
Browser  -- TLS HTTP/2 -->  Caddy :8444
Caddy    -- HTTP/1.1    -->  dist/ hashed files
Caddy    -- HTTP/1.1    -->  Node API :8792
API      -------------->  Postgres :5556
```

1. The browser speaks TLS HTTP/2 to Caddy. ALPN selects `h2`. There is no `Upgrade` / `101` dance.
2. Caddy serves the production `dist/` build and reverse-proxies API paths to **8792** over HTTP/1.1.
3. Vite **5191** and API **8791** stay HTTP/1.1 and stay up. They remain the personal v1 URL until an explicit cutover.
4. The v2 API stays `local_account` on loopback with `GL_ENV=development`. Session cookies on the HTTPS origin are `Secure`.
5. Hashed `/assets/*` are immutable. HTML is `no-cache`. Shared `/catalog` and EVO reference reads may be cached briefly. `/workspace` and `/auth` stay `no-store`.
6. Caddy compresses responses. gRPC, Redis, Kubernetes, and an HTTP/2 Node rewrite stay out of this overhaul.

HTTP/1.1 on **8792** is the upstream protocol. HTTP/2 is the browser protocol. Caddy multiplexes browser streams onto reused HTTP/1.1 upstream connections on loopback.

Operator bugs and checks from this overhaul are in the [v2 bug runbook](../V2-RUNBOOK.md).

## Consequences

- curl and packet capture against **8444** must show HTTP/2. Direct probes of **8792** must show HTTP/1.1. An HTTP/2 preface sent straight at Node is expected to fail.
- The production UI uses same-origin API paths, so cookies and CSRF stay on the HTTPS host.
- The loopback certificate is issued by the local mkcert CA when that tool is present, so the browser can open `https://127.0.0.1:8444` without a self-signed warning.
- Isolated `/catalog` serves the latest verified Standard performance trees when they exist. Garage hydrate still loads the pinned `/catalog/performance-release/:provider/:id` bodies after a thin pins-only `GET /workspace`.
- Pins-only `GET /workspace` returns the durable pins row so hydrate is no longer a ~36.8 MB expanded snapshot. Export still expands. HTTP/2 helps the follow-on release and asset fetches more than one giant workspace stream.
- Retired Compose **5545**, Auction ETL **5544**, and Auction Caddy **8501** / **8521** stay untouched.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Rewrite Vite and Node to HTTP/2 | The browser origin is the hop that needs multiplexing. Loopback HTTP/1.1 upstreams are enough. |
| Speak HTTP/2 from the browser all the way to Node (`h2c`) | Node's current server does not speak HTTP/2. Caddy already terminates TLS and HTTP/2. |
| Keep Vite **5191** as the product URL and add HTTP/2 there | Vite dev is HTTP/1.1, serves unhashed modules, and splits UI and API across two origins. |
| Cache `/workspace` at the edge | Workspace bodies are per-account and change when upgrades are saved. |
| Add Redis, gRPC, or Kubernetes now | The current bottlenecks are origin protocol, payload size, and cache scope. Those can be fixed without a new runtime. |
