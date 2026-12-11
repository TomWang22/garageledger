import {readFileSync, writeFileSync} from 'node:fs';
import {refreshCatalogBlueprints} from '../src/catalog-blueprint-refresh.js';

const [backup, asec, a9, output] = process.argv.slice(2);
if (process.argv.length !== 6) {
  throw new Error('Usage: node tools/refresh_catalog_blueprints.mjs backup.json asec-normalized.json a9-normalized.json new-backup.json');
}
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const next = refreshCatalogBlueprints(read(backup), {asecDoc: read(asec), a9Doc: read(a9)});
writeFileSync(output, JSON.stringify(next), {flag: 'wx', mode: 0o600});
console.log(`Saved ${Object.values(next.catalog).filter(ref => ref.raw?.blueprint_schedule).length} catalog schedules in ${output}`);
