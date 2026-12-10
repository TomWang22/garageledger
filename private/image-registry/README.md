# Private image registry

GarageLedger vehicle artwork stays out of git and out of workspace snapshots. The UI renders a branded placeholder until an operator explicitly authorizes local reuse. Authorization is not a license or a redistribution grant.

`VehicleArtwork` does not fetch this directory from the browser. The client bundle has no filesystem access, so a missing registry stays unauthorized and the page still renders. Callers that already loaded a registry in Node may pass it as the `registry` prop. Do not import `a9-lite-map.json` into the Vite build.

## Gate

`loadImageRegistry` reads `reuse_authorized.json` and opens `a9-lite-map.json` only when either of these is true:

- `reuse_authorized.json` contains boolean `true` (`{"reuse_authorized": true}`)
- the environment variable `GL_IMAGE_REUSE_AUTHORIZED` is exactly `1`

The string `"true"`, a missing file, and a broken file all stay unauthorized. While unauthorized, the map is not read. A missing or unreadable map, after the gate is open, returns an empty table and does not throw. Per-car `"authorized": false` forces a placeholder even when the gate is open.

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

`localOverride`, `editionNote`, and `authorized` are optional. A local override wins over `remoteUrl`. Keys are GarageLedger `car_id` values. When a reviewed alias maps a lite slug onto a different canonical id, both ids point at that existing lite image.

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

## VehicleArtwork

Props: `carId`, `size` (`thumb`, `card`, or `compare`), `alt`, optional `className`, optional `registry`.

The frame is 16/9. The image uses `loading="lazy"`. A module-level queue allows at most 6 loads at once. `onError` calls `handleArtworkError`, drops the url, and does not retry. Lookup never writes workspace state.

## Git

`private/` payloads stay ignored. This README is the tracked exception. `public/car-images/` is ignored so a public dump is not committed by accident. Do not commit the map, `misses.md`, `reuse_authorized.json`, or `api_cars_lite.json`.
