# Optional Kubernetes examples (not required for V1)

These manifests are **optional infrastructure examples** only.

- GarageLedger uses isolated Postgres `gl-ci-accept-pg` on host port `5556`. Compose `5545` is retired.
- Kubernetes / K3s is **not** a development or V1 dependency.
- These files are **untested** in the current environment and must not be treated as the supported path.
- Do not apply them against shared clusters without an explicit operator decision, and never share storage or networking with Auction ETL.
