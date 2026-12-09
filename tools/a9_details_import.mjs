import fs from 'node:fs';
import {unpackA9Details} from '../src/a9-details.js';
import {validateCatalogEnvelope, withReleaseDefaults} from '../src/catalog-release.js';

const [litePath, detailsPath, out, flag] = process.argv.slice(2);
if (!litePath || !detailsPath || !out) {
  throw Error('Usage: node tools/a9_details_import.mjs private/api_cars_lite.json private/api_cars_details.json private/a9-details-normalized.json [--attest-local]');
}
const lite = JSON.parse(fs.readFileSync(litePath, 'utf8'));
const details = JSON.parse(fs.readFileSync(detailsPath, 'utf8'));
const cars = unpackA9Details(details, lite);
const acquiredAt = new Date().toISOString();
const envelope = withReleaseDefaults({
  provider: 'a9garage-details',
  version: `observed-details-v${lite.v}`,
  source_url: 'https://a9garage.pages.dev/',
  acquired_at: acquiredAt,
  game_version: 'unknown',
  game_version_compatible: false,
  reuse_authorized: flag === '--attest-local',
  redistribution_authorized: false,
  acquisition: {
    method: 'public JSON referenced by a9garage app.js fetchWithFallback(/api_cars_details.json) joined to api_cars_lite.json',
    primary: 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_details.json',
    lite: 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_lite.json',
    redistribution: 'not established; keep raw payload private; do not commit',
    units: 'km/h converted with /1.609344',
    note: 'Intermediate star_profiles and upgrade costs taken from details; EIP slot effects remain unvalidated',
    acquired_at: acquiredAt,
  },
  cars,
});
validateCatalogEnvelope(envelope, {requireAttestation: flag === '--attest-local'});
fs.writeFileSync(out, JSON.stringify(envelope, null, 2));
const withProfiles = cars.filter((c) => Object.keys(c.star_profiles || {}).length > 0).length;
const costComplete = cars.filter((c) => c.upgrade_costs_complete).length;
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
  withStarProfiles: withProfiles,
  upgradeCostsComplete: costComplete,
  issuesCars: cars.filter((c) => c.issues?.length).length,
}, null, 2));
