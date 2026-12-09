import fs from 'node:fs';
import path from 'node:path';
import {parseAsecCarSingle} from '../src/asec-json.js';
import {REVIEWED_ALIASES} from '../src/identity-map.js';
import {validateCatalogEnvelope, withReleaseDefaults} from '../src/catalog-release.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const [dirOrFiles, out] = args;
const flag = flags.includes('--attest-local') ? '--attest-local' : undefined;
const identitiesFlag = flags.find((a) => a.startsWith('--identities='));
if (!dirOrFiles || !out) {
  throw Error('Usage: node tools/asec_json_import.mjs private/asec/carSingle-170.json[,more.json|dir] out.json [--attest-local] [--identities=private/validation-rc1/garage-reviewed-identities.json]');
}
let identityEntries = REVIEWED_ALIASES;
if (identitiesFlag) {
  const overlayPath = identitiesFlag.split('=')[1];
  const overlay = JSON.parse(fs.readFileSync(overlayPath, 'utf8'));
  const extra = overlay.entries || overlay;
  if (!Array.isArray(extra)) throw Error('Identity overlay must contain entries[]');
  identityEntries = [...REVIEWED_ALIASES, ...extra];
}
const inputs = fs.statSync(dirOrFiles).isDirectory()
  ? fs.readdirSync(dirOrFiles).filter((f) => f.startsWith('carSingle-') && f.endsWith('.json')).map((f) => path.join(dirOrFiles, f))
  : dirOrFiles.split(',');
const cars = inputs.map((file) => {
  const asecId = Number(path.basename(file).match(/carSingle-(\d+)/)?.[1]);
  return parseAsecCarSingle(JSON.parse(fs.readFileSync(file, 'utf8')), {asecId, identityEntries});
});
if (new Set(cars.map((c) => c.car_id)).size !== cars.length) throw Error('Duplicate canonical IDs');
const acquiredAt = new Date().toISOString();
const envelope = withReleaseDefaults({
  provider: 'asec',
  version: `live-netlify-carSingle-${acquiredAt.slice(0, 10)}`,
  source_url: 'https://asec.tools/',
  acquired_at: acquiredAt,
  game_version: 'unknown',
  game_version_compatible: false,
  reuse_authorized: flag === '--attest-local',
  redistribution_authorized: false,
  acquisition: {
    method: 'GET https://asec.tools/.netlify/functions/carSingle?carID=<id> (observed from public page network activity)',
    list: 'GET https://asec.tools/.netlify/functions/carsList',
    units: 'km/h converted with /1.609344',
    redistribution: 'not established; operator attestation required for local catalog only',
    part_pattern: '[stage,u0,u1,r0,r1,e0,e1] expands to palindrome attribute counts',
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
    game_version: envelope.game_version,
    game_version_compatible: envelope.game_version_compatible,
    reuse_authorized: envelope.reuse_authorized,
    redistribution_authorized: envelope.redistribution_authorized,
  },
  cars: cars.map((c) => ({
    id: c.car_id,
    asec_id: c.asec_id,
    profiles: Object.keys(c.star_profiles).length,
    costComplete: c.upgrade_costs_complete,
    issues: c.issues,
  })),
}, null, 2));
