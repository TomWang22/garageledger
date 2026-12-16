# Stage I4a — Portable backup / restore (pins-v1)

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Export/backup always emit expanded trees + `reference_pins` + `catalog_overlays`; restore remaps by verified sha or registers embedded trees (disposable only); never consult default pointers; sealed backups unchanged.

**Out of scope:** I4b/I4c/I5, operator conversion, tw5126, sealed rewrite, `garageledger-export-1` analysis format.

## Files

- Create: `src/workspace-reference-restore.js` (pure helpers + error codes)
- Create: `server/workspace-reference-restore.mjs` (DB register-or-pin)
- Modify: `server/performance-catalog-store.mjs` (lookup by sha)
- Modify: `server/personal-store.mjs` (legacy_payload pins; call restore before pin validate)
- Modify: `server/local.mjs` (map restore error codes)
- Tests: unit + disposable integration round-trip

## Tasks

1. Dual-store: persist/restore `reference_pins`, `catalog_overlays`, `workspace_storage`, `meta`
2. `findPerformanceCatalogReleaseBySha` + `resolveWorkspaceReferencesForRestore`
3. Wire into `savePersonalState` (same TX as CAS; no partial activation)
4. Disposable tests: sha remap, register-from-trees, missing/corrupt/conflict, Venom overlay parity
5. PR; CI/GG/review; stop before merge
