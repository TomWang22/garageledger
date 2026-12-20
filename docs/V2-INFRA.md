# GarageLedger v2 infrastructure

v1 remains the accepted personal stack: Vite dev **5191**, API **8791**, Postgres **5556**. Those app ports speak HTTP/1.1. Rewriting Vite or Node to speak HTTP/2 is the wrong overhaul.

v2 puts a TLS HTTP/2 origin in front of a production UI and a dedicated API process. Browsers get one HTTPS host, hashed assets, and multiplexed requests. The API and UI processes stay HTTP/1.1 backends.

| Piece | v1 | v2 |
|---|---|---|
| Browser origin | `http://127.0.0.1:5191` | `https://127.0.0.1:8444` |
| UI | Vite dev server | `dist/` hashed production build |
| API | `127.0.0.1:8791` | `127.0.0.1:8792` |
| Database | `5556` | `5556` |
| Protocol at the browser | HTTP/1.1 | HTTP/2 via Caddy TLS |

```sh
make v2
make v2-status
```

`/workspace` and `/auth` stay uncached. Hashed `/assets/*` files are immutable. Shared `/catalog` and `/catalog/evo-reference` responses may be cached briefly; they are the same car data every account reopens.

Never point v2 at live Compose **5545** or Auction ETL **5544**. Do not reuse Auction Caddy **8501** / **8521**.
