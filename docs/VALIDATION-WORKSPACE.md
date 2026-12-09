# Validation workspace — startup and selection

Use this when working with the populated **276-car** garage without touching the operator `local` workspace.

## Why a separate profile is not enough

In local API mode the default PostgreSQL owner is always `local`. A second browser profile that still calls `GET/PUT /workspace` will read and write that same server-side snapshot. Named validation slots solve that.

## Procedure

1. Ensure GarageLedger Postgres is up on **127.0.0.1:5545** and the API on **8787** (`npm run api` with `.env`).
2. Ensure the frontend is up (`npm run dev` → **127.0.0.1:5173**).
3. Open the validation garage with an explicit query param:

   `http://127.0.0.1:5173/?workspace=validation-rc1-276`

4. Confirm the sidebar shows `VALIDATION · validation-rc1-276` and the banner states that `local` is not overwritten.
5. If the dedicated browser key is empty, the app loads once from `GET /dev/workspace/validation-rc1-276`.
6. Browser storage key: `garageledger-v01:ws:validation-rc1-276` (never `garageledger-v01`).
7. **Settings → Connect / inspect** and **Save to PostgreSQL** use `/dev/workspace/validation-rc1-276` only.
8. Open `http://127.0.0.1:5173/` (no query) for the separate `local` workspace.

## Save / reload / export / revision

| Action | Behavior |
|---|---|
| Local save (`commit`) | Writes only the validation browser key |
| Save to PostgreSQL | `PUT /dev/workspace/validation-rc1-276` with optimistic revision; response includes `local_untouched: true` |
| Reload page with same query | Rehydrates from validation browser key |
| ↓ Backup JSON | Downloads `garageledger-validation-rc1-276.json` |
| Parts / draft / verify | Bump car `revision` as usual; quick/tracker candidates invalidate when revision diverges |

## Allowed ids

Local-dev API allows only `validation-rc1` or `validation-rc1-<slug>` under `/dev/workspace/...`. Account mode rejects these routes.

## Do not

- Serve private workspace JSON through an open CORS static server.
- `PUT /workspace` while the validation query is active (UI routes to the named path).
- Reset Docker, Colima, or Auction ETL (**5544**).
