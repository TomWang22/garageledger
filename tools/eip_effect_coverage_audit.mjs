import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {summarizeEipEffectCoverage} from '../src/eip-observation.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function defaultCatalog() {
  const candidates = [
    path.resolve('private/asec-cohort-normalized.json'),
    path.join(root, 'private/asec-cohort-normalized.json'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[candidates.length - 1];
}

const catalogPath = process.argv[2] ? path.resolve(process.argv[2]) : defaultCatalog();
const empty = {
  totalCars: 0,
  withEpicEffects: 0,
  validatedStat: 0,
  validatedRank: 0,
  eipBelowMax: 0,
  samples: {eipBelowMax: []},
};

if (!fs.existsSync(catalogPath)) {
  console.log(JSON.stringify({error: 'catalog not found', path: catalogPath, ...empty}, null, 2));
  process.exit(1);
}

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
console.log(JSON.stringify({source: catalogPath, ...summarizeEipEffectCoverage(catalog)}, null, 2));
