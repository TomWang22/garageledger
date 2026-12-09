import fs from 'node:fs';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch} from '../src/batch-config.js';
import {preview} from '../src/quick-config.js';
import {mapGarageIdentities, REVIEWED_ALIASES} from '../src/identity-map.js';

const [garagePath, ...providerFiles] = process.argv.slice(2);
if (!garagePath) throw Error('Usage: node tools/coverage_audit.mjs garage.json [provider.json ...]');

const garage = JSON.parse(fs.readFileSync(garagePath, 'utf8'));
const state = ingest(empty(), garage);
const identityRows = mapGarageIdentities(garage.cars || []);
const docs = providerFiles.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const merged = docs.length
  ? mergeReferences(docs.flatMap((d) => d.cars.map((c) => ({
    ...c,
    raw: c,
    provider: d.provider,
    version: d.version,
    release_id: `${d.provider}:${d.version}`,
    source_url: d.source_url,
  }))))
  : [];
state.catalog = Object.fromEntries(merged.map((r) => [r.car_id, r]));
const plans = planBatch(state.cars, state.catalog);
const active = state.cars.filter((c) => c.active);

function hasProfiles(ref) {
  const p = ref?.raw?.star_profiles || ref?.star_profiles;
  return p && Object.keys(p).length > 0;
}
function hasCosts(ref) {
  return !!(ref?.raw?.upgrade_costs_complete || ref?.upgrade_costs_complete);
}
function hasEipReqs(ref) {
  const p = ref?.raw?.star_profiles || {};
  return Object.values(p).some((x) => x?.epic && Object.values(x.epic).some((n) => n > 0));
}
function hasStatEffects(ref) {
  const e = ref?.raw?.epic_effects || {};
  return Object.values(e).some((x) => x?.stat_validated === true);
}
function hasRankEffects(ref) {
  const e = ref?.raw?.epic_effects || ref?.rank_effects || {};
  return Object.values(e).some((x) => x?.rank_validated === true || (x?.epic != null));
}

const report = {
  garage: {
    totalRecords: (garage.cars || []).length,
    unlocked: active.length,
    locked: (garage.cars || []).length - active.length,
  },
  identity: {
    reviewedAliases: REVIEWED_ALIASES.length,
    exactMatches: identityRows.filter((r) => r.resolved && !r.locked).length,
    unresolvedUnlocked: identityRows.filter((r) => !r.resolved && !r.locked).length,
    asecOnlyInMap: REVIEWED_ALIASES.filter((e) => e.status === 'asec-only').map((e) => e.canonicalId),
  },
  catalog: {
    mergedCars: merged.length,
    conflicts: merged.filter((r) => r.raw?.conflicts?.length).length,
  },
  coverage: {
    completeStock: active.filter((c) => {
      const r = state.catalog[c.raw.carId];
      const s = r?.stock_stats || r?.raw?.stock_stats;
      return s && ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'].every((k) => typeof s[k] === 'number');
    }).length,
    starProfilesPresent: active.filter((c) => hasProfiles(state.catalog[c.raw.carId])).length,
    knownEipRequirements: active.filter((c) => hasEipReqs(state.catalog[c.raw.carId])).length,
    completeEipStatEffects: active.filter((c) => hasStatEffects(state.catalog[c.raw.carId])).length,
    completeEipRankEffects: active.filter((c) => hasRankEffects(state.catalog[c.raw.carId])).length,
    costSchedulesComplete: active.filter((c) => hasCosts(state.catalog[c.raw.carId])).length,
    automaticCandidatesEligible: plans.filter((p) => !p.reason).length,
    manualReviewRequired: plans.filter((p) => p.reason).length,
  },
  calculabilitySample: active.slice(0, 0),
  blockedReasons: {},
};

for (const p of plans) {
  if (p.reason) report.blockedReasons[p.reason] = (report.blockedReasons[p.reason] || 0) + 1;
}

report.quickConfigChecks = active.filter((c) => state.catalog[c.raw.carId]).slice(0, 25).map((c) => {
  const ref = state.catalog[c.raw.carId];
  const stock = preview(c, ref, 0, {});
  const owned = preview(c, ref, c.raw.upgStar, {});
  return {
    id: c.raw.carId,
    stockComplete: Object.values(stock.stats).every((x) => typeof x === 'number'),
    profileComplete: Object.values(owned.stats).every((x) => typeof x === 'number'),
    stockIssues: stock.issues,
    profileIssues: owned.issues,
  };
});

console.log(JSON.stringify(report, null, 2));
