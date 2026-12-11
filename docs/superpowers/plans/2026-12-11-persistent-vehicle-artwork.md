# Persistent Vehicle Artwork (Workstream D) — Implementation Plan

> **For agentic workers:** Use subagent-driven-development or execute task-by-task. Checkbox steps for tracking.

**Goal:** Wire authenticated owner-scoped artwork into Collection Edit (Artwork tab) with durable server storage, consistent presentation across Collection/Compare/editor, backup coverage, and cross-account isolation — without rewriting Custom Build engine or acquiring unauthorized provider art.

**Architecture:** Reuse existing `PUT/GET/DELETE /artwork/:carId` + `GET /artwork-manifest` under `private/image-registry/owners/account-<uuid>/`. Fix signed-in UI to call owner routes (not `/dev/*`) with credentials + CSRF. Add Artwork tab in `ConfigurationEditor`; refresh manifest into Collection/Compare registries. Deny Vite static access to `private/`.

**Tech Stack:** Existing local_account session cookies, artwork-import module, React Collection/Compare, Playwright, PG 5556.

**Base:** cumulative main `c8e45d4` or later  
**Branch:** `feat/persistent-vehicle-artwork`  
**Expected PR:** actual GitHub number (likely #45)

## Global Constraints

- Isolated **5191 / 8791 / 5556** only; never 5545 / 5544
- tw5126 freeze: UUID / hash fp / `password_changed_at` 2026-12-11T09:34:55.687Z — no rotate/reset/CLI
- Disposable accounts for mutation tests
- No unauthorized A9Garage/ASEC artwork acquisition; synthetic fixtures only
- Do not rewrite configuration engine; Custom Build HCI follow-up is separate (`docs/superpowers/specs/2026-12-11-custom-build-hci-followup.md`)
- Kimera catalog class is **D** (not fixture S)
- No DDL / live 005 / claim claim; preserve 4/9/1, backups, Colima
- GitGuardian independent; open PR after acceptance; **do not merge**

## File map

| File | Role |
|---|---|
| `src/artwork-import.js` | Add `ownerArtworkAssetUrl`; keep owner dispatch; manifest URL helpers |
| `src/use-operator-artwork.js` | Authenticated manifest via `/artwork-manifest` + credentials; optional mode |
| `src/ArtworkEditorPanel.jsx` (new) | Preview, picker, drag/drop, save/replace/remove, guidance, errors |
| `src/ConfigurationEditor.jsx` | Artwork tab alongside Custom Build / Blueprint |
| `src/VehicleCard.jsx` | Owner URL + CSRF for controls when signed in |
| `src/main.jsx` | Pass `artworkApi=API` when authenticated; pass csrf |
| `src/CollectionTable.jsx` | Thumbnail when registry has localOverride |
| `vite.config.js` (new) | Deny serving `private/` |
| `scripts` / docs | Document artwork paths + restore; verify backup includes owners |
| Tests + e2e | Isolation, upload/replace/remove, persistence, screenshots |

## Tasks

### Task 1: Owner URL helpers + authenticated artwork hook

- [ ] `ownerArtworkAssetUrl(apiBase, carId)` → `${base}/artwork/${id}`
- [ ] `applyArtworkManifest` accepts route prefix or uses owner URLs when `mode: 'owner'`
- [ ] `useOwnerArtwork({apiBase, enabled})` fetches `/artwork-manifest` with `credentials: 'include'`; `refreshArtwork`
- [ ] Unit tests for URL helpers + manifest apply
- [ ] Commit

### Task 2: Artwork editor panel + ConfigurationEditor tab

- [ ] `ArtworkEditorPanel`: preview current, file input, drag/drop, preview before save, rights checkbox, save/replace/remove, format/size guidance (`webp/png/jpeg`, max 5MB), success/error
- [ ] PUT/DELETE with `credentials` + `X-CSRF-Token` + `X-Artwork-Rights: affirmed`
- [ ] Failed upload preserves prior artwork
- [ ] Tab in ConfigurationEditor: Custom Build | Artwork | Blueprint progression
- [ ] Commit

### Task 3: Wire Collection / Compare / table / signed-in API

- [ ] `main.jsx`: when `session` or `localSession`, set `artworkApi` to API (not undefined); pass csrf into artwork consumers
- [ ] Collection/Compare use owner manifest when signed in
- [ ] Table thumbnails where appropriate; consistent aspect ratio + placeholder fallback
- [ ] Remove/disable card-level Artwork… clutter if Edit Artwork tab is primary (or keep both calling same API)
- [ ] Commit

### Task 4: Vite private deny + backup docs

- [ ] `vite.config.js` `server.fs.deny` / middleware blocking `/private`
- [ ] Document storage path `private/image-registry/owners/account-<uuid>/` and restore via gl-backup private artifacts
- [ ] Isolated restore rehearsal note (do not overwrite sealed backups)
- [ ] Commit

### Task 5: Acceptance — tests, screenshots, PR

- [ ] Unit + integration: cross-account 403/401, invalid format, oversized, replace, remove
- [ ] Playwright: disposable account upload → refresh → logout/login → still visible; Collection + Compare screenshots with distinct synthetic images
- [ ] Confirm artwork ops do not stale unrelated candidates/observations/BP
- [ ] Full suites; freeze verify; open PR; do not merge
