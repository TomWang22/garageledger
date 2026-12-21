# ADR 0002: Offer HTTP/3 at the v2 origin

- Status: Accepted
- Date: 2026-12-20
- Deciders: GarageLedger operators

## Context

[ADR 0001](0001-http2-at-the-v2-origin.md) terminates TLS HTTP/2 at Caddy on `https://127.0.0.1:8444`. The Caddyfile then pinned `protocols h1 h2`, so HTTP/3 stayed off even though Caddy can speak it. HTTP/3 is the last browser hop in this protocol stack: QUIC over UDP, with HTTP/2 remaining available on TCP.

Personal **5191 / 8791** stay HTTP/1.1. Node **8792** stays HTTP/1.1 behind Caddy.

## Decision

Caddy **8444** offers HTTP/1.1, HTTP/2, and HTTP/3.

```text
Browser  -- TLS HTTP/2 (TCP) -->  Caddy :8444
Browser  -- QUIC HTTP/3 (UDP) -->  Caddy :8444
Caddy    -- HTTP/1.1          -->  dist/ hashed files
Caddy    -- HTTP/1.1          -->  Node API :8792
```

1. HTTP/2 remains the TCP fallback. A client that does not speak HTTP/3 still gets HTTP/2.
2. HTTP/3 is proven on the wire: UDP **8444**, QUIC version 1, and decrypted HTTP/3 requests for GarageLedger paths. curl `--http3-only` is not enough by itself. The product-wide measurement is [docs/V2-TRANSPORT-BENCHMARK.md](../V2-TRANSPORT-BENCHMARK.md).
3. Packet captures for this origin filter to port **8444** only. Personal **5191 / 8791**, leftover proof **8443**, API **8792**, and Auction Caddy **8501 / 8521** stay out of that capture.
4. Vite, Node, Postgres **5556**, and the personal URL are unchanged. No cutover from **5191** to **8444**.

## Consequences

- `Alt-Svc: h3=":8444"` is advertised on HTTP/2 responses.
- A browser may keep using HTTP/2 on the first visits and switch later. Seeing HTTP/2 in one browser session does not mean HTTP/3 is off.
- Direct **8792** remains HTTP/1.1. UDP **8444** is the HTTP/3 listener; TCP **8444** remains the HTTP/2 listener.
- Retired Compose **5545**, Auction ETL **5544**, and Auction Caddy **8501 / 8521** stay untouched.
