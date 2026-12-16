# Stage I — Catalog storage separation evidence

**Mode:** disposable synthetic fixtures only. No personal workspace writes. No 5545/5544.

| File | Contents |
|---|---|
| `disposable-fixture-bench.json` | Payload size, cold parse, save serialize p50/p95 proxies for approaches A–D |

**Caveat:** C/D stub sizes (~0.03 MB) measure pin/hash payloads only and **omit** a realistic `cars` slice (~0.78 MB at rev 78). “Fits 2 MiB LS” still holds for stub+cars, but C/D parse/serialize figures are optimistic vs expanded runtime memory after hydrate.

See design: `../../specs/2026-12-15-catalog-storage-separation-design.md`.
