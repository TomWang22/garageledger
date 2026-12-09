import fs from 'node:fs';
import {empty, ingest} from '../src/model.js';
import {mergeReferences} from '../src/catalog-merge.js';
import {planBatch} from '../src/batch-config.js';
import {preview} from '../src/quick-config.js';
import {mapGarageIdentities, REVIEWED_ALIASES} from '../src/identity-map.js';
import {planGarageCompletion, summarizeBlockers, REVIEW_CATEGORIES} from '../src/garage-completion.js';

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

const matched = active.filter((c) => state.catalog[c.raw.carId]);
report.calculability = {
  denominatorUnlocked: active.length,
  catalogMatched: matched.length,
  stockCalculable: 0,
  requestedProfileCalculable: 0,
  partialPerformanceOnly: 0,
  blocked: 0,
};
report.quickConfigChecks = matched.slice(0, 40).map((c) => {
  const ref = state.catalog[c.raw.carId];
  const stock = preview(c, ref, 0, {});
  const owned = preview(c, ref, c.raw.upgStar, {});
  const stockComplete = Object.values(stock.stats).every((x) => typeof x === 'number');
  const profileComplete = Object.values(owned.stats).every((x) => typeof x === 'number');
  const perfKeys = ['top_speed_mph', 'acceleration', 'handling', 'nitro'];
  const perfOnly = !profileComplete
    && perfKeys.every((k) => typeof owned.stats[k] === 'number')
    && owned.stats.rank == null;
  if (stockComplete) report.calculability.stockCalculable++;
  if (profileComplete) report.calculability.requestedProfileCalculable++;
  else if (perfOnly) report.calculability.partialPerformanceOnly++;
  else report.calculability.blocked++;
  return {
    id: c.raw.carId,
    stockComplete,
    profileComplete,
    perfOnly,
    lockedSlots: owned.lockedSlots,
    stockIssues: stock.issues,
    profileIssues: owned.issues,
  };
});
// Recount full matched set for denominators (not only sample).
report.calculability.stockCalculable = matched.filter((c) => {
  const s = preview(c, state.catalog[c.raw.carId], 0, {});
  return Object.values(s.stats).every((x) => typeof x === 'number');
}).length;
report.calculability.requestedProfileCalculable = matched.filter((c) => {
  const s = preview(c, state.catalog[c.raw.carId], c.raw.upgStar, {});
  return Object.values(s.stats).every((x) => typeof x === 'number');
}).length;
report.calculability.partialPerformanceOnly = matched.filter((c) => {
  const s = preview(c, state.catalog[c.raw.carId], c.raw.upgStar, {});
  const perfKeys = ['top_speed_mph', 'acceleration', 'handling', 'nitro'];
  return Object.values(s.stats).some((x) => x == null)
    && perfKeys.every((k) => typeof s.stats[k] === 'number')
    && s.stats.rank == null;
}).length;
report.calculability.blocked = matched.length
  - report.calculability.requestedProfileCalculable
  - report.calculability.partialPerformanceOnly;

// Explicit calculation-blocker taxonomy (Phase 2 / Phase 9).
const blockerBuckets = {
  missingIdentities: 0,
  missingStockReferences: 0,
  missingIntermediateProfiles: 0,
  unknownVersionCompatibility: 0,
  missingEipRequirements: 0,
  missingValidatedEipEffects: 0,
  manualRankOverrides: 0,
  evoOrOverclock: 0,
  referenceConflicts: 0,
  otherInvalidOrAmbiguous: 0,
};
for (const c of active) {
  const ref = state.catalog[c.raw.carId];
  if (!ref) {
    blockerBuckets.missingIdentities++;
    continue;
  }
  if ((ref.raw?.conflicts || []).length || ref.raw?.calculation_blocked) {
    blockerBuckets.referenceConflicts++;
    continue;
  }
  if (c.raw.evo || c.raw.oc) {
    blockerBuckets.evoOrOverclock++;
    continue;
  }
  if (c.raw.manualRank != null) blockerBuckets.manualRankOverrides++;
  const stock = ref.stock_stats || ref.raw?.stock_stats;
  const stockOk = stock && ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'].every((k) => typeof stock[k] === 'number');
  if (!stockOk) blockerBuckets.missingStockReferences++;
  const profile = Number.isInteger(c.raw.upgStar) ? c.raw.upgStar : 0;
  const profiles = ref.raw?.star_profiles || ref.star_profiles || {};
  if (profile > 0 && !profiles[profile]) blockerBuckets.missingIntermediateProfiles++;
  if (ref.raw?.game_version_compatible !== true) blockerBuckets.unknownVersionCompatibility++;
  const slots = profiles[profile]?.epic;
  const eipNeeded = profile > 0 && slots && Object.values(slots).some((n) => n > 0);
  if (eipNeeded) {
    if (!slots || Object.values(slots).some((n) => !Number.isInteger(n))) blockerBuckets.missingEipRequirements++;
    else if (!hasStatEffects(ref) && !hasRankEffects(ref) && c.raw.noEip) blockerBuckets.missingValidatedEipEffects++;
  }
  const owned = preview(c, ref, profile, c.raw.noEip && slots ? {...slots} : {});
  if (!Object.values(owned.stats).every((x) => typeof x === 'number') && Object.values(blockerBuckets).every((v) => typeof v === 'number')) {
    if (owned.issues?.length && !blockerBuckets.otherInvalidOrAmbiguous) {
      /* counted below via issues */
    }
    if (
      !stockOk
      || (profile > 0 && !profiles[profile])
      || (eipNeeded && (!slots || Object.values(slots).some((n) => !Number.isInteger(n))))
      || c.raw.evo
      || c.raw.oc
      || (ref.raw?.conflicts || []).length
    ) {
      /* already bucketed */
    } else if (owned.issues?.length) {
      blockerBuckets.otherInvalidOrAmbiguous++;
    }
  }
}
report.calculationBlockers = blockerBuckets;

// Mutually exclusive primary reason for requested-profile calculability (first match wins).
const primaryExclusive = {};
for (const c of active) {
  const ref = state.catalog[c.raw.carId];
  const plan = plans.find((p) => p.id === c.raw.carId);
  let reason;
  if (!ref) reason = 'missing_identity';
  else if (c.raw.evo || c.raw.oc) reason = 'evo_or_overclock_modifier';
  else if ((ref.raw?.conflicts || []).length) reason = 'reference_conflict';
  else if (c.raw.manualRank != null) {
    reason = plan?.performanceOnly
      ? 'manual_rank_performance_candidate'
      : 'manual_rank_override';
  } else {
    const profile = Number.isInteger(c.raw.upgStar) ? c.raw.upgStar : 0;
    const missing = c.raw.noEip ? {...(ref.raw?.star_profiles?.[profile]?.epic || {})} : {};
    const owned = preview(c, ref, profile, missing);
    if (Object.values(owned.stats).every((x) => typeof x === 'number')) reason = 'calculable_requested_profile';
    else if (plan?.reason === 'Unknown EIP limits') reason = 'missing_eip_slot_counts';
    else if (plan?.reason === 'Incomplete reference') reason = 'incomplete_reference_or_inputs';
    else reason = 'other_incomplete';
  }
  primaryExclusive[reason] = (primaryExclusive[reason] || 0) + 1;
}
report.primaryExclusiveBlockers = primaryExclusive;
report.overlappingSecondaryBlockers = blockerBuckets;

const completion = planGarageCompletion(active, state.catalog);
report.garageCompletion = {
  counts: completion.counts,
  summary: completion.summary,
  blockerFrequency: summarizeBlockers(completion.rows),
  categories: REVIEW_CATEGORIES,
};

console.log(JSON.stringify(report, null, 2));
