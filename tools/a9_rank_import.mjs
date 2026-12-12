/**
 * Import A9Garage rank references into a normalized provider document.
 * Supports reviewed pipe-table manifests OR an api_rank.json + identity map.
 * Raw provider JSON must stay outside the public repo; pass paths explicitly.
 *
 * Usage (text tables):
 *   node tools/a9_rank_import.mjs manifest.json out.json
 * Usage (api_rank):
 *   node tools/a9_rank_import.mjs --api-rank=/path/api_rank.json --details=private/a9-details-normalized.json out.json
 */
import fs from 'node:fs';
import {parseRankTable} from '../src/rank-ingest.js';
import {parseA9RankRecord} from '../src/a9-rank.js';
import {resolveOwnedStarSlotLimits} from '../src/owned-star-slot-limits.js';

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

const apiRankPath = arg('api-rank');
const detailsPath = arg('details');
const positional = process.argv.slice(2).filter((a) => !a.startsWith('--'));

if (apiRankPath) {
  const out = positional[0];
  if (!out || !detailsPath) {
    throw new Error('Usage: node tools/a9_rank_import.mjs --api-rank=… --details=… out.json');
  }
  const rankDoc = JSON.parse(fs.readFileSync(apiRankPath, 'utf8'));
  const detailsDoc = JSON.parse(fs.readFileSync(detailsPath, 'utf8'));
  const rankMap = rankDoc?.d && typeof rankDoc.d === 'object' ? rankDoc.d : null;
  if (!rankMap) throw new Error('api_rank.json missing d map');
  const cars = [];
  for (const detail of detailsDoc.cars || []) {
    const pid = detail.provider_car_id;
    const rec = rankMap[String(pid)];
    if (!rec) continue;
    const maxStars = detail.max_stars;
    const caps = Number.isInteger(maxStars)
      ? resolveOwnedStarSlotLimits(detail, maxStars).limits
      : null;
    const maxEpicByAttr = caps
      ? Object.fromEntries(['top_speed', 'acceleration', 'handling', 'nitro'].map((a) => [a, caps[a].epic]))
      : null;
    const gold = Number.isInteger(maxStars) ? detail.star_profiles?.[maxStars]?.stats?.rank : null;
    cars.push(parseA9RankRecord(rec, {
      carId: detail.car_id,
      name: detail.name,
      sourceUrl: detail.source_url || `https://a9garage.pages.dev/car/${detail.car_id}`,
      providerCarId: pid,
      noEipRank: detail.no_eip_stats?.rank ?? null,
      goldRank: gold ?? null,
      maxEpicByAttr: maxEpicByAttr && Object.values(maxEpicByAttr).every((n) => Number.isInteger(n))
        ? maxEpicByAttr
        : null,
    }));
  }
  if (new Set(cars.map((c) => c.car_id)).size !== cars.length) throw new Error('Duplicate car ID');
  fs.writeFileSync(out, JSON.stringify({
    provider: 'a9garage-rank',
    version: 'api-rank-v1',
    source_url: 'https://a9garage.pages.dev/',
    reuse_authorized: false,
    redistribution_authorized: false,
    cars,
  }, null, 2));
  console.log(`wrote ${cars.length} cars → ${out}`);
} else {
  const [manifest, out] = positional;
  if (!manifest || !out) throw new Error('Usage: node tools/a9_rank_import.mjs manifest.json normalized.json');
  const m = JSON.parse(fs.readFileSync(manifest));
  const cars = m.captures.map((c) => parseRankTable(fs.readFileSync(c.file, 'utf8'), c));
  if (new Set(cars.map((c) => c.car_id)).size !== cars.length) throw new Error('Duplicate car ID');
  fs.writeFileSync(out, JSON.stringify({
    provider: 'a9garage-rank',
    version: m.version,
    source_url: 'https://a9garage.pages.dev/',
    reuse_authorized: false,
    cars,
  }, null, 2));
}
