# Product boundaries and next milestones

GarageLedger complements A9Garage rather than reproducing its event tools or EVO simulator. Current stats, explicit stars, owned/equipped parts, cost accounting, data portability. Progressive disclosure through page-level navigation and tabs. No fabricated reference data.

## Infrastructure stance (v0.8.3+)
Docker Compose on the existing Colima Docker runtime is the supported local PostgreSQL path. Do not add Kubernetes, microservices or unrelated infrastructure for complexity. Keep Auction ETL isolated. Product focus remains reference integration, configuration-driven calculations, reconciliation, persistence, analytics and HCI.

## Next implementation gate
- Live ASEC/A9Garage acquisition, cross-source identity mapping, catalog coverage, slot-specific EIP effects, quick configuration/batch enrichment and observation preservation.
- Browser smoke testing, accessible keyboard navigation, mobile layouts, unsaved-change handling, table sorting and clipboard paste.
- Move to Next.js App Router/TypeScript if server-side rendering and unified auth routes are desired. Keep model tests and component contracts. Alternatively retain React/Vite with a Supabase backend; no need to rewrite solely for branding.
- Configure Supabase Auth with email confirmation, password recovery and Google OAuth. Require actual project credentials and approved callback URLs. Never request game credentials. Implement RLS and cross-user tests for every personal table. No localStorage as cloud source of truth.
- PostgreSQL: shared versioned car catalog, versioned upgrade costs and part definitions; user-scoped garage rows, installed parts, build snapshots, observations, imports and saved comparison lists. Unique user/car identity; index user IDs; transaction-based merges and optimistic concurrency.
- Authorized reference acquisition: inspect public source loading and licensing, request official exports if available, map car/part IDs, preserve original fields and units, version and validate costs and effects. Do not assume additive effects. New catalog releases must not erase personal observations.
- Cost page: distinguish standard installed value, actual recorded expenditure and remaining cost. Coverage indicators where data is incomplete.
- EVO: owned inventory, equipped slots, explicit stock vs unknown, source effects, no simulation. Preserve historical builds. Current-stat comparison remains the default.
- Production acceptance: import/export restoration, multiple users isolated, full 300+ row editing, unknowns remain unknown, and no loss of verified observations on repeat import.
