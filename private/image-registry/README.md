# Private image registry

GarageLedger vehicle artwork stays out of git and out of workspace snapshots. The UI renders a branded placeholder until an operator explicitly authorizes local reuse. Authorization is not a license or a redistribution grant.

`VehicleArtwork` does not fetch this directory from the browser. The client bundle has no filesystem access, so a missing registry stays unauthorized and the page still renders. Callers that already loaded a registry in Node may pass it as the `registry` prop. Do not import `a9-lite-map.json` into the Vite build.

## Gate

Authorization is per asset. `loadImageRegistry` always reads `registry.json` and `a9-lite-map.json` (plus `reuse_authorized.json` for the legacy provider flag). It does not return a remote URL unless that asset is authorized.

An asset is authorized when its entry has `"authorized": true`. Legacy `a9-lite-map.json` rows (schema v1, or no schema) that omit `authorized` stay authorized only when either of these is true:

- `reuse_authorized.json` contains boolean `true` (`{"reuse_authorized": true}`)
- the environment variable `GL_IMAGE_REUSE_AUTHORIZED` is exactly `1`

The string `"true"`, a missing file, and a broken file do not open that legacy gate. Schema v2 rows require `"authorized": true` even when the legacy gate is open. `"authorized": false` never returns a URL. Optional `sources.<name>.authorized: false` suppresses that remote family (`asec`, `a9garage`, `licensed_external`, `original_illustration`) and does not block `operator_local` or `authorized_local`. Missing art resolves to `/silhouettes/generic-car.svg`.

`reuse_authorized.json` is gitignored. The generator creates it with `false` only when the file is absent, and never overwrites an existing flag.

## Map schema

`a9-lite-map.json` (gitignored):

```json
{
  "schema": "garageledger-image-registry/1",
  "source": "a9-lite",
  "byCarId": {
    "lotus-e-r9": {
      "remoteUrl": "https://example.invalid/lotus.jpg",
      "localOverride": "https://example.invalid/local.jpg",
      "editionNote": "optional slug note",
      "authorized": true
    }
  }
}
```

`localOverride`, `editionNote`, and `authorized` are optional on schema v1. A local override wins over `remoteUrl`. Keys are GarageLedger `car_id` values. When a reviewed alias maps a lite slug onto a different canonical id, both ids point at that existing lite image.

`registry.json` uses schema `garageledger-image-registry/2`. Each row names a `source` (`operator_local`, `authorized_local`, `asec`, `a9garage`, `licensed_external`, `original_illustration`) and sets `authorized`. `registry.json` overrides the same `carId` in `a9-lite-map.json`. Both files stay gitignored.

## Generate

```bash
node tools/build_private_image_map.mjs [liteJson] [garageExport]
```

Defaults: `private/api_cars_lite.json`, then `garage-2026-12-08.json` beside the realpath of that lite file. The tool calls `unpackA9Lite` from `src/a9-lite.js`. It writes:

- `private/image-registry/a9-lite-map.json`
- `private/image-registry/misses.md` (car ids and notes, no image URLs)
- `private/image-registry/reuse_authorized.json` only if that flag file is missing

Stdout is counts and car ids. It does not print URLs.

## Five unlocked identity misses

Source: `garage-2026-12-08.json`, 276 unlocked cars, 354 lite rows. 271 unlocked ids match a lite slug exactly. These five do not. Re-run the generator to refresh `misses.md`. Do not invent URLs.

Resolved from an existing lite row (reviewed alias; URL not invented):

- `mitsubishi-lancer-evolution-x` — lite slug `mitsubishi-lancer-x-evolution` (`Mitsubishi Lancer X Evolution`). The map key is the canonical id.

Unresolved — no lite row:

- `bentley-mulliner-batur` — absent from the acquired lite dump.
- `ferrari-849-testarossa` — absent from the acquired lite dump.
- `ferrari-f80` — absent from the acquired lite dump.
- `mitsubishi-lancer-evolution-x-tekken-ed` — distinct from the base Evo X. Do not reuse the base image.

A later local file for one of those four can be recorded as `localOverride` on that id only.

## Operator local import

Ordinary local artwork does not require editing these files by hand. In a local-development workspace (no signed-in account), each collection card has **Artwork…**. The operator checks “I have the rights to use this image in my local GarageLedger.”, then imports, changes, or removes that car’s image. The checkbox is the rights declaration. The local API rejects the upload when the declaration header is missing.

`importOperatorArtwork` stores the original bytes at `private/image-registry/assets/local/{carId}.webp`, `.png`, or `.jpg`. The car id must be a canonical slug (`bmw-i8-roadster`). Paths, extensions, `..`, and symlink escapes are rejected. The file is sniffed (WebP, PNG, or JPEG), the declared type must match the bytes, and the file must be non-empty and at most 5 MiB. There is no image transcoder in this repo, so the original file is kept and the card CSS crops it to 16/9.

The registry row is schema v2 with `authorized: true`, `source: operator_local`, `localOverride: /dev/artwork/{carId}`, and `rights.declaration: operator_affirms_rights`. An existing authorized remote URL is kept as `fallbackSource` and restored on remove. Import and remove rewrite only `registry.json`. They do not write workspace snapshots.

Local rows resolve while ASEC and A9 source flags are still false. A suppressed remote is not returned after the local file is removed; the card uses the silhouette instead.

## Dev serving

`private/` is not a static directory. The local API (`server/local.mjs`, loopback, `GL_AUTH_MODE=local`) exposes only:

- `GET /dev/artwork/:carId` — one managed file, canonical id, sniffed type, `nosniff`, no directory listing
- `PUT /dev/artwork/:carId` — raw image body plus `X-Artwork-Rights: affirmed`
- `DELETE /dev/artwork/:carId` — remove that car’s managed files and clear the override
- `GET /dev/artwork-manifest` — `{ "carIds": ["…"] }` only, no paths and no remote URLs

Account mode and any other path under `/dev/artwork` are rejected. The browser asks the manifest for ids, then loads `http://127.0.0.1:8787/dev/artwork/{carId}`. It does not read `private/`.

## VehicleArtwork

Props: `carId`, `size` (`thumb`, `card`, or `compare`), `alt`, optional `className`, optional `registry`.

The frame is 16/9. The image uses `loading="lazy"`. A module-level queue allows at most 6 loads at once. `onError` calls `handleArtworkError`, drops the url, and does not retry. Lookup never writes workspace state.

## Git

`private/` payloads stay ignored. This README is the tracked exception. `public/car-images/` is ignored so a public dump is not committed by accident. Do not commit the map, `misses.md`, `reuse_authorized.json`, or `api_cars_lite.json`.
