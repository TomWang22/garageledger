import fs from 'node:fs';
import {unpackA9Lite} from '../src/a9-lite.js';
import {resolveIdentity} from '../src/identity-map.js';
import {validateCatalogEnvelope, withReleaseDefaults} from '../src/catalog-release.js';

const [input, out, flag] = process.argv.slice(2);
if (!input || !out) throw Error('Usage: node tools/a9_lite_import.mjs private/api_cars_lite.json private/a9-lite-normalized.json [--attest-local]');
const doc = JSON.parse(fs.readFileSync(input, 'utf8'));
const cars = unpackA9Lite(doc).map((c) => {
  const resolved = resolveIdentity({a9Slug: c.car_id, name: c.name, asecId: null});
  if (resolved.match) {
    return {
      ...c,
      car_id: resolved.match.canonicalId,
      name: resolved.match.displayName,
      identity_method: resolved.method,
      asec_id: resolved.match.asecId ?? null,
    };
  }
  // Keep provider slug as provisional identity; fuzzy suggestions stay non-binding.
  return {
    ...c,
    identity_method: 'a9-slug',
    asec_id: null,
    identity_review: 'provisional-slug',
  };
});
const acquiredAt = new Date().toISOString();
const envelope = withReleaseDefaults({
  provider: 'a9garage-lite',
  version: `observed-lite-v${doc.v}`,
  source_url: 'https://a9garage.pages.dev/',
  acquired_at: acquiredAt,
  game_version: 'unknown',
  game_version_compatible: false,
  reuse_authorized: flag === '--attest-local',
  redistribution_authorized: false,
  acquisition: {
    method: 'public JSON referenced by a9garage app.js fetchWithFallback(/api_cars_lite.json)',
    primary: 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_lite.json',
    backup: 'https://cdn.jsdelivr.net/gh/LostKnight-hz/a9garage-backup-data@main/api_cars_lite.json',
    redistribution: 'not established; keep raw payload private; do not commit',
    acquired_at: acquiredAt,
  },
  cars,
});
validateCatalogEnvelope(envelope, {requireAttestation: flag === '--attest-local'});
fs.writeFileSync(out, JSON.stringify(envelope, null, 2));
console.log(JSON.stringify({
  release: {
    provider: envelope.provider,
    version: envelope.version,
    acquired_at: envelope.acquired_at,
    game_version_compatible: envelope.game_version_compatible,
    reuse_authorized: envelope.reuse_authorized,
    redistribution_authorized: envelope.redistribution_authorized,
  },
  cars: cars.length,
  resolved: cars.filter((c) => c.asec_id != null || c.identity_method === 'a9Slug' || c.identity_method === 'alias').length,
  provisional: cars.filter((c) => c.identity_review === 'provisional-slug').length,
}, null, 2));
