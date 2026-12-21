# Product boundaries and next milestones

Design rationale: [ENGINEERING.md](../ENGINEERING.md). Product overview: [README.md](../README.md).

GarageLedger complements A9Garage rather than reproducing its event tools or EVO simulator. Current stats, explicit stars, owned/equipped parts, cost accounting, data portability. Progressive disclosure through page-level navigation and tabs. No fabricated reference data.

## Infrastructure stance (v0.8.3+)
Isolated Postgres `gl-ci-accept-pg` on host port **5556** is the supported local database. Retired Compose **5545** stays down. Do not add Kubernetes, microservices or unrelated infrastructure for complexity. Keep Auction ETL **5544** isolated. Product focus remains reference integration, configuration-driven calculations, reconciliation, persistence, analytics and HCI.

## Current line (v1.0.0-rc.1)
Local-first **release candidate** with six workspaces, normalized personal persistence, DB RLS, A9 details-backed intermediate profiles, Playwright regression, and documented auth setup. See [RELEASE-ACCEPTANCE.md](RELEASE-ACCEPTANCE.md).

## Next implementation gate
- Independently validated slot-specific EIP effects (do not infer from totals alone).
- Broader identity coverage for vehicles absent from acquired A9 dumps; game-version labels when observed.
- Larger in-game OCR corpus; owned-star glyph recognition only with reliable samples.
- Live Supabase two-account acceptance when operator credentials exist ([AUTH-SETUP.md](AUTH-SETUP.md)).
- Accessibility depth (focus order, denser tables on mobile) and optional personal inventory quantities on Investment.
- Hosted/public deployment only after auth isolation, HTTPS, secrets, backups and redistribution review.
- Framework migration (e.g. Next.js) is **not** required for the local-first RC.
