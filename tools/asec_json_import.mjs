import fs from 'node:fs';
import path from 'node:path';
import {parseAsecCarSingle} from '../src/asec-json.js';

const [dirOrFiles, out, flag] = process.argv.slice(2);
if (!dirOrFiles || !out) {
  throw Error('Usage: node tools/asec_json_import.mjs private/asec/carSingle-170.json[,more.json|dir] out.json [--attest-local]');
}
const inputs = fs.statSync(dirOrFiles).isDirectory()
  ? fs.readdirSync(dirOrFiles).filter((f) => f.startsWith('carSingle-') && f.endsWith('.json')).map((f) => path.join(dirOrFiles, f))
  : dirOrFiles.split(',');
const cars = inputs.map((file) => {
  const asecId = Number(path.basename(file).match(/carSingle-(\d+)/)?.[1]);
  return parseAsecCarSingle(JSON.parse(fs.readFileSync(file, 'utf8')), {asecId});
});
if (new Set(cars.map((c) => c.car_id)).size !== cars.length) throw Error('Duplicate canonical IDs');
const envelope = {
  provider: 'asec',
  version: 'live-netlify-carSingle-2026-12-09',
  source_url: 'https://asec.tools/',
  reuse_authorized: flag === '--attest-local',
  acquisition: {
    method: 'GET https://asec.tools/.netlify/functions/carSingle?carID=<id> (observed from public page network activity)',
    list: 'GET https://asec.tools/.netlify/functions/carsList',
    units: 'km/h converted with /1.609344',
    redistribution: 'not established; operator attestation required for local catalog only',
    part_pattern: '[stage,u0,u1,r0,r1,e0,e1] expands to palindrome attribute counts',
  },
  cars,
};
fs.writeFileSync(out, JSON.stringify(envelope, null, 2));
console.log(JSON.stringify(cars.map((c) => ({
  id: c.car_id,
  asec_id: c.asec_id,
  profiles: Object.keys(c.star_profiles).length,
  costComplete: c.upgrade_costs_complete,
  issues: c.issues,
})), null, 2));
