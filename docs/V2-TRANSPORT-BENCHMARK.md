# v2 transport benchmark

Measured product-wide on the parallel origin `https://127.0.0.1:8444`.
Personal **5191 / 8791** stayed HTTP/1.1. Postgres stayed **5556**.
Machine-readable summary: [`v2-transport-benchmark.json`](v2-transport-benchmark.json).

This is a signed-out GET walk of the product surfaces: landing and app shells,
hashed assets, health, gated workspace reads, shared catalog, performance
releases **44** / **45**, and EVO rows. Signed-in `GET /workspace` for the
protected revision **81** owner stays unmeasured because the `tw5126`
credential freeze stays in effect.

Nearest-rank percentiles. No interpolation. p100 = max observed.
Warmup **2**, then **21** samples per route per protocol.
Single-sample walk times are not percentiles.

## Wire walk

Capture filter: `tcp port 8444 or udp port 8444` on `lo0`.
Idle 3 seconds: **0** packets. Forced Homebrew curl 8.19.0:
`--http1.1`, `--http2`, `--http3-only`. TLS verified. User-Agent `curl/8.19.0` only.
Pcaps and `SSLKEYLOGFILE` stay local.

| Capture | sha256 | Wire result |
| --- | --- | --- |
| Idle `idle-8444.pcap` | `80e3d59fb5fa0441dabbea52581eeade4168292e2d7752b08a5d7fc7c5457b08` | 0 packets on TCP/UDP **8444**. |
| Product walk `product-walk-8444.pcap` | `44059e26a0e3808a36258d0cec642feb680c9655b4234177cf2a96a2647368ce` | 75 GETs: 25 paths × HTTP/1.1, HTTP/2, HTTP/3. Each protocol **25/25**: 21×200 and 4×401 (`/auth/me`, `/workspace`, `/workspace/export`, `/artwork-manifest`). TLS 1.3. ALPN `http/1.1`, `h2`, `h3`. QUIC version `0x00000001`, Initial + Handshake. 0-RTT packets: 0 on this cold curl walk. Decrypted HTTP/1.1, HTTP/2, and HTTP/3 paths matched the walk. Frames outside **8444**: 0. |

Direct **8792** `/health` stayed `HTTP/1.1 200`. An HTTP/2 preface sent at **8792** stayed `HTTP/1.1 400`. HTTP/2 and HTTP/3 stop at Caddy.

## Sequential mixed latency

525 samples per protocol. Mixed p50 is the small shells and APIs. Mixed p90 and above are the catalog payloads: `/catalog` **8,482,838** bytes, ASEC release **44** **5,505,270** bytes, A9Garage release **45** **8,314,408** bytes.

| Protocol | n | min | p50 | p90 | p95 | p99 | p100 | mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| HTTP/1.1 | 525 | 8.669 | 9.436 | 149.751 | 242.804 | 557.702 | 590.03 | 46.783 |
| HTTP/2 | 525 | 8.733 | 9.574 | 152.455 | 248.683 | 566.902 | 581.462 | 47.417 |
| HTTP/3 | 525 | 9.125 | 10.643 | 176.167 | 277.323 | 601.63 | 680.377 | 52.674 |

Times are milliseconds. Sequential p50 stayed near **9–11 ms** for the small shells on all three protocols. HTTP/3 remains on the origin as the last browser protocol. The multiplexed batch below is the page-load measurement.

## Parallel mux

One curl `--parallel` batch of seven small product paths: `/health`, `/auth/me`, `/`, `/app/garage`, hashed CSS, `/catalog/evo-reference`, silhouette. **11** repeats. Catalog trees stayed out of this batch.

| Protocol | fails | version | wall p50 | wall p100 |
| --- | ---: | --- | ---: | ---: |
| HTTP/1.1 | 0 | 1.1 | 76.002 | 94.754 |
| HTTP/2 | 0 | 2 | 29.352 | 30.253 |
| HTTP/3 | 0 | 3 | 33.374 | 36.072 |

HTTP/2 wall p50 **29.352 ms** and HTTP/3 wall p50 **33.374 ms** against HTTP/1.1 **76.002 ms**. That is the multiplexed origin, not a health check.

## Per-route sequential p50 / p100

| Path | bytes | h1 p50 | h1 p100 | h2 p50 | h2 p100 | h3 p50 | h3 p100 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 698 | 9.152 | 9.427 | 9.212 | 11.372 | 10.26 | 10.694 |
| `/login` | 698 | 9.078 | 9.487 | 9.113 | 10.1 | 10.258 | 15.388 |
| `/setup` | 698 | 9.312 | 10.176 | 9.35 | 10.791 | 10.54 | 11.827 |
| `/app` | 698 | 9.092 | 9.999 | 9.231 | 9.674 | 10.134 | 10.853 |
| `/app/overview` | 698 | 8.815 | 9.308 | 9.007 | 9.623 | 10.066 | 10.716 |
| `/app/garage` | 698 | 8.796 | 9.222 | 8.916 | 9.258 | 10.057 | 10.73 |
| `/app/compare` | 698 | 9.096 | 10.15 | 9.209 | 9.546 | 10.27 | 10.784 |
| `/app/investment` | 698 | 9.017 | 9.589 | 9.054 | 9.414 | 10.191 | 10.734 |
| `/app/import` | 698 | 9.462 | 12.428 | 9.567 | 10.528 | 9.892 | 19.364 |
| `/app/settings` | 698 | 9.031 | 9.641 | 9.253 | 9.608 | 10.326 | 10.975 |
| `/assets/index-CDKTJ0CE.js` | 1,074,907 | 9.952 | 13.119 | 10.793 | 11.681 | 22.094 | 24.128 |
| `/assets/index-C1P95gce.css` | 75,152 | 10.004 | 16.31 | 10.061 | 42.892 | 15.843 | 29.81 |
| `/assets/index-o4BwogN_.js` | 17,418 | 9.157 | 9.683 | 9.277 | 9.998 | 11.791 | 12.521 |
| `/favicon.ico` | 698 | 9.337 | 11.498 | 9.338 | 10.085 | 10.391 | 13.493 |
| `/silhouettes/generic-car.svg` | 1,001 | 9.221 | 11.767 | 9.411 | 10.001 | 10.426 | 11.31 |
| `/health` | 228 | 11.194 | 12.969 | 11.65 | 12.68 | 12.194 | 14.703 |
| `/auth/me` | 49 | 10.847 | 17.135 | 11.057 | 11.982 | 12.152 | 32.765 |
| `/workspace` | 35 | 9.475 | 11.113 | 9.693 | 10.472 | 10.071 | 11.325 |
| `/workspace/export` | 35 | 9.555 | 10.783 | 9.819 | 16.982 | 10.272 | 16.486 |
| `/artwork-manifest` | 35 | 9.358 | 10.264 | 9.556 | 11.092 | 10.581 | 11.496 |
| `/catalog` | 8,482,838 | 547.43 | 590.03 | 557.626 | 581.462 | 593.616 | 680.377 |
| `/catalog/performance-release/asec/44` | 5,505,270 | 149.751 | 165.343 | 152.455 | 172.909 | 176.167 | 203.068 |
| `/catalog/performance-release/a9garage/45` | 8,314,408 | 239.347 | 260.312 | 244.492 | 253.872 | 272.628 | 290.233 |
| `/catalog/evo-reference` | 794 | 12.431 | 13.828 | 12.066 | 13.524 | 13.416 | 15.642 |
| `/catalog/evo-reference/acura-2017-nsx` | 62,970 | 19.383 | 25.784 | 19.49 | 25.727 | 24.705 | 29.665 |

## Replay

```sh
make v2
node tools/run_transport_benchmark.mjs --walk-only --out-dir /tmp/gl-transport-bench
node tools/run_transport_benchmark.mjs --out-dir /tmp/gl-transport-bench
```

Do not point this walk at **5191**, **8791**, **5545**, **5544**, **8501**, or **8521**.
