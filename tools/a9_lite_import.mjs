import fs from 'node:fs';
import {unpackA9Lite} from '../src/a9-lite.js';
import {resolveIdentity} from '../src/identity-map.js';

const [input, out] = process.argv.slice(2);
if (!input || !out) throw Error('Usage: node tools/a9_lite_import.mjs private/api_cars_lite.json private/a9-lite-normalized.json');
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
const envelope = {
  provider: 'a9garage-lite',
  version: `observed-lite-v${doc.v}`,
  source_url: 'https://a9garage.pages.dev/',
  reuse_authorized: false,
  acquisition: {
    method: 'public JSON referenced by a9garage app.js fetchWithFallback(/api_cars_lite.json)',
    primary: 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_lite.json',
    backup: 'https://cdn.jsdelivr.net/gh/LostKnight-hz/a9garage-backup-data@main/api_cars_lite.json',
    redistribution: 'not established; keep raw payload private; do not commit',
  },
  cars,
};
fs.writeFileSync(out, JSON.stringify(envelope, null, 2));
console.log(JSON.stringify({
  cars: cars.length,
  resolved: cars.filter((c) => c.identity_method).length,
  unresolved: cars.filter((c) => !c.identity_method).length,
}, null, 2));
