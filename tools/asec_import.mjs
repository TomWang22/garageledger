import fs from 'node:fs';
import {parseAsec} from '../src/reference-ingest.js';
import {normalizeAsecCaptureText} from '../src/asec-normalize.js';
const [manifest, out] = process.argv.slice(2);
if (!manifest || !out) throw Error('Usage: node tools/asec_import.mjs manifest.json normalized.json');
const m = JSON.parse(fs.readFileSync(manifest));
const cars = m.captures.map((c) => {
  const raw = fs.readFileSync(c.file, 'utf8');
  const text = c.normalize === false ? raw : normalizeAsecCaptureText(raw);
  return parseAsec(text, c);
});
if (new Set(cars.map((c) => c.car_id)).size !== cars.length) throw Error('Duplicate car ID');
fs.writeFileSync(out, JSON.stringify({provider: 'asec', version: m.version, source_url: 'https://asec.tools/', reuse_authorized: false, cars}, null, 2));
console.log(JSON.stringify(cars.map((c) => ({id: c.car_id, profiles: Object.keys(c.star_profiles).length, costComplete: c.upgrade_costs_complete, issues: c.issues})), null, 2));

