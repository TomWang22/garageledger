# Optional Kubernetes examples (not required for V1)

These manifests are **optional infrastructure examples** only.

- GarageLedger development and V1 deployment use **Docker Compose** on Colima Docker (`compose.yaml`, host port `5545`).
- Kubernetes / K3s is **not** a development or V1 dependency.
- These files are **untested** in the current environment and must not be treated as the supported path.
- Do not apply them against shared clusters without an explicit operator decision, and never share storage or networking with Auction ETL.
