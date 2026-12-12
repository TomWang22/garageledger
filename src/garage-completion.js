/**
 * Garage completion / review prioritization.
 * Success metric: usable current-stat coverage and actionable review effort — not identity matches alone.
 */
import {actual, metrics} from './model.js';
import {preview, attributes} from './quick-config.js';
import {resolveIdentity} from './identity-map.js';
import {makeAcquisitionCandidate} from './acquisition-reconcile.js';
import {
  stockConfigurationEligibility,
  isStockPartsConfirmedZero,
  STOCK_PROVENANCE_KINDS,
} from './stock-config.js';
import {
  goldMaxConfigurationEligibility,
  isGoldMaxPartsMatch,
  GOLD_MAX_PROVENANCE_KINDS,
} from './gold-max-config.js';
import {
  noEipConfigurationEligibility,
  isNoEipPartsMatch,
  NO_EIP_PROVENANCE_KINDS,
} from './no-eip-config.js';
import {
  selectedProfileEligibility,
  isSelectedProfilePartsMatch,
  PROFILE_PROVENANCE_KINDS,
  applicableEipSlotsThroughProfile,
} from './selected-profile-config.js';
import {
  manualConfigurationEligibility,
  MANUAL_PROVENANCE_KINDS,
  MANUAL_DEFERRED_STANDARD_IDS,
  diagnosticRankResiduals,
} from './manual-config.js';
import {isAcceptanceToolingProvenance} from './confirmation-provenance.js';
import {epicCapBlockReason, knownEpicCapsAt} from './owned-star-slot-limits.js';

export const REVIEW_CATEGORIES = [
  'stock_profile_confirmation',
  'gold_max_configuration_confirmation',
  'no_eip_configuration_confirmation',
  'selected_profile_configuration_confirmation',
  'manual_configuration_assistance',
  'operator_reconfirmation',
  'standard_upgrade_confirmation',
  'eip_configuration_review',
  'missing_performance_fields',
  'screenshot_or_manual_needed',
  'evo_configuration_review',
  'identity_resolution',
  'reference_conflicts',
  'already_complete',
];

const completeStats = (stats) => metrics.every(([k]) => typeof stats?.[k] === 'number' && stats[k] > 0);

/** Applicable epic caps at the profile from the shared resolver; null when unknown or in conflict. */
function epicSlots(ref, profile) {
  return profile > 0 ? knownEpicCapsAt(ref, profile) : null;
}

function hasAnyEip(ref) {
  const profiles = ref?.raw?.star_profiles || ref?.star_profiles || {};
  return Object.values(profiles).some((p) => p?.epic && attributes.some((a) => (p.epic[a] || 0) > 0));
}

/**
 * Classify a single active vehicle into one primary actionable category.
 */
export function classifyVehicle(car, catalog = {}) {
  const id = car.raw.carId;
  const ref = catalog[id] || null;
  const identity = resolveIdentity({canonicalId: id, a9Slug: id, name: car.raw.car});
  const verified = car.status === 'verified' && completeStats(actual(car));
  const blockers = [];

  if (verified) {
    return {
      id,
      name: car.raw.car,
      category: 'already_complete',
      priority: 9,
      blockers,
      revision: car.revision,
      status: car.status,
      profile: car.raw.upgStar,
      ownedStars: car.raw.star,
    };
  }

  if (car.raw.evo || car.raw.oc) {
    blockers.push(car.raw.evo ? 'evo' : 'overclock');
    return row(car, 'evo_configuration_review', 6, blockers, ref);
  }

  if (!ref) {
    blockers.push(identity.match ? 'catalog_record_missing' : 'identity_unresolved');
    return row(car, identity.match ? 'missing_performance_fields' : 'identity_resolution', identity.match ? 4 : 7, blockers, ref);
  }

  if (ref.raw?.calculation_blocked || (ref.raw?.conflicts || []).length) {
    blockers.push('reference_conflict');
    return row(car, 'reference_conflicts', 8, blockers, ref);
  }

  if (ref.raw?.game_version_compatible === false) {
    blockers.push('game_version_incompatible');
    return row(car, 'reference_conflicts', 8, blockers, ref);
  }

  const profile = Number.isInteger(car.raw.upgStar) ? car.raw.upgStar : 0;
  const stock = preview(car, ref, 0, {});
  const stockOk = completeStats(stock.stats);
  const slots = epicSlots(ref, profile);
  const eipConflict = profile > 0 && epicCapBlockReason(ref, profile) === 'EIP cap conflict';
  const eipRequired = eipConflict || (profile > 0 && !!slots && attributes.some((a) => slots[a] > 0));
  const missing = car.raw.noEip && slots && eipRequired ? {...slots} : {};
  const configured = preview(car, ref, profile, missing);
  const profileOk = completeStats(configured.stats);
  const perfKeys = ['top_speed_mph', 'acceleration', 'handling', 'nitro'];
  const perfPartial = !profileOk && perfKeys.every((k) => typeof configured.stats[k] === 'number');

  if (car.raw.manualRank != null) blockers.push('manual_rank_override');
  if (configured.issues?.length) blockers.push(...configured.issues.slice(0, 3));

  if (profile === 0 && stockOk) {
    return row(car, 'stock_profile_confirmation', 1, blockers, ref, {stats: stock.stats, fieldStatus: stock.fieldStatus});
  }

  const goldElig = goldMaxConfigurationEligibility(car, catalog);
  const alreadyGold = GOLD_MAX_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
    && isGoldMaxPartsMatch(car.parts, ref);
  if (goldElig.ok && !alreadyGold) {
    return row(car, 'gold_max_configuration_confirmation', 2, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
    });
  }

  const noEipElig = noEipConfigurationEligibility(car, catalog);
  const alreadyNoEip = NO_EIP_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
    && isNoEipPartsMatch(car.parts, ref);
  if (noEipElig.ok && !alreadyNoEip) {
    return row(car, 'no_eip_configuration_confirmation', 3, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
    });
  }

  const profileElig = selectedProfileEligibility(car, catalog);
  const alreadyProfile = PROFILE_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
    && isSelectedProfilePartsMatch(
      car.parts,
      ref,
      car.configurationConfirmation?.selected_profile ?? car.raw.upgStar,
      car.configurationConfirmation?.eip_state || 'unknown',
    );
  if (profileElig.ok && !alreadyProfile) {
    return row(car, 'selected_profile_configuration_confirmation', 4, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
    });
  }

  if (isAcceptanceToolingProvenance(car.configurationConfirmation?.kind)) {
    return row(car, 'operator_reconfirmation', 4, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
    });
  }

  const manualElig = manualConfigurationEligibility(car, catalog);
  const alreadyManual = MANUAL_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
    && car.configurationConfirmation?.remaining_cost_authorized === true;
  if (manualElig.ok && !alreadyManual) {
    return row(car, 'manual_configuration_assistance', 4, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
    });
  }

  if (eipRequired || car.raw.noEip) {
    if (!slots) {
      blockers.push(eipConflict ? 'eip_cap_conflict' : 'unknown_eip_limits');
      return row(car, 'eip_configuration_review', 3, blockers, ref);
    }
    if (!profileOk) {
      blockers.push('eip_or_effects_incomplete');
      return row(car, 'eip_configuration_review', 3, blockers, ref, {
        stats: configured.stats,
        fieldStatus: configured.fieldStatus,
        missing,
      });
    }
    return row(car, 'eip_configuration_review', 3, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
      missing,
      ready: true,
    });
  }

  if (profile > 0 && profileOk) {
    return row(car, 'standard_upgrade_confirmation', 2, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
      ready: true,
    });
  }

  if (perfPartial) {
    blockers.push('rank_unavailable');
    return row(car, 'missing_performance_fields', 4, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
    });
  }

  if (stockOk && profile === 0) {
    return row(car, 'stock_profile_confirmation', 1, blockers, ref, {stats: stock.stats});
  }

  if (!hasAnyEip(ref) && !profileOk && !stockOk) {
    return row(car, 'screenshot_or_manual_needed', 5, blockers, ref);
  }

  if (!profileOk) {
    blockers.push('incomplete_reference');
    return row(car, 'missing_performance_fields', 4, blockers, ref, {
      stats: configured.stats,
      fieldStatus: configured.fieldStatus,
    });
  }

  return row(car, 'screenshot_or_manual_needed', 5, blockers, ref);
}

function row(car, category, priority, blockers, ref, extra = {}) {
  return {
    id: car.raw.carId,
    name: car.raw.car,
    category,
    priority,
    blockers,
    revision: car.revision,
    status: car.status,
    profile: car.raw.upgStar,
    ownedStars: car.raw.star,
    hasReference: !!ref,
    class: car.class || ref?.class || null,
    ...extra,
  };
}

export function planGarageCompletion(cars, catalog = {}) {
  const active = (cars || []).filter((c) => c.active);
  const rows = active.map((c) => classifyVehicle(c, catalog)).sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  const counts = Object.fromEntries(REVIEW_CATEGORIES.map((c) => [c, 0]));
  for (const r of rows) counts[r.category] = (counts[r.category] || 0) + 1;

  const completeCurrent = active.filter((c) => c.status === 'verified' && completeStats(actual(c))).length;
  const partialCurrent = active.filter((c) => {
    const cur = c.current;
    if (!cur) return false;
    const known = metrics.filter(([k]) => typeof cur[k] === 'number').length;
    return known > 0 && known < 5;
  }).length;
  const autoCalculable = rows.filter((r) => r.ready || r.category === 'stock_profile_confirmation' || r.category === 'standard_upgrade_confirmation').length;

  return {
    rows,
    counts,
    summary: {
      unlocked: active.length,
      alreadyComplete: counts.already_complete,
      completeCurrentPerformance: completeCurrent,
      partialCurrentPerformance: partialCurrent,
      automaticallyCalculable: autoCalculable,
      needingReview: active.length - counts.already_complete,
    },
  };
}

/** Confirm a completion row into a non-destructive acquisition candidate (calculated/reference). */
export function candidateFromCompletionRow(row, catalog = {}) {
  if (!row?.id) throw new Error('row required');
  const ref = catalog[row.id];
  return makeAcquisitionCandidate({
    carId: row.id,
    name: row.name,
    source: 'batch',
    kind: 'calculated_candidate',
    ownedStars: row.ownedStars,
    upgradeProfile: row.profile,
    missing: row.missing || {},
    stats: row.stats || {},
    revision: row.revision,
    releaseId: ref?.release_id ?? null,
    fieldStatus: row.fieldStatus || {},
    issues: row.blockers || [],
    notes: 'garage_completion:' + row.category,
  });
}

export function summarizeBlockers(rows) {
  const out = {};
  for (const r of rows || []) {
    for (const b of r.blockers || []) {
      out[b] = (out[b] || 0) + 1;
    }
  }
  return out;
}

/** Stock installed-parts confirmation queue (separate from calculated-candidate save). */
export function planStockConfigurationConfirmations(cars, catalog = {}) {
  const active = (cars || []).filter((c) => c.active && !c.raw?.locked);
  const rows = [];
  for (const car of active) {
    const eligibility = stockConfigurationEligibility(car, catalog);
    const already = STOCK_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
      && isStockPartsConfirmedZero(car.parts);
    rows.push({
      id: car.raw.carId,
      name: car.raw.car,
      class: car.class || catalog[car.raw.carId]?.class || null,
      ownedStars: car.raw.star,
      profile: car.raw.upgStar,
      revision: car.revision,
      eligible: eligibility.ok && !already,
      alreadyConfirmed: already,
      reasons: eligibility.reasons,
      category: 'stock_profile_confirmation',
    });
  }
  const eligible = rows.filter((r) => r.eligible);
  return {
    rows,
    eligible,
    alreadyConfirmed: rows.filter((r) => r.alreadyConfirmed).length,
    ineligible: rows.filter((r) => !r.eligible && !r.alreadyConfirmed).length,
  };
}

/** Gold-max / standard-max installed-parts confirmation queue. */
export function planGoldMaxConfigurationConfirmations(cars, catalog = {}) {
  const active = (cars || []).filter((c) => c.active && !c.raw?.locked);
  const rows = [];
  for (const car of active) {
    const eligibility = goldMaxConfigurationEligibility(car, catalog);
    const ref = catalog?.[car.raw.carId];
    const already = GOLD_MAX_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
      && isGoldMaxPartsMatch(car.parts, ref);
    rows.push({
      id: car.raw.carId,
      name: car.raw.car,
      class: car.class || ref?.class || null,
      ownedStars: car.raw.star,
      profile: car.raw.upgStar,
      maxStars: car.maxStars ?? ref?.max_stars ?? null,
      revision: car.revision,
      eligible: eligibility.ok && !already,
      alreadyConfirmed: already,
      reasons: eligibility.reasons,
      category: 'gold_max_configuration_confirmation',
    });
  }
  return {
    rows,
    eligible: rows.filter((r) => r.eligible),
    alreadyConfirmed: rows.filter((r) => r.alreadyConfirmed).length,
    ineligible: rows.filter((r) => !r.eligible && !r.alreadyConfirmed).length,
  };
}

/** No-EIP installed-parts confirmation queue. */
export function planNoEipConfigurationConfirmations(cars, catalog = {}) {
  const active = (cars || []).filter((c) => c.active && !c.raw?.locked);
  const rows = [];
  for (const car of active) {
    const eligibility = noEipConfigurationEligibility(car, catalog);
    const ref = catalog?.[car.raw.carId];
    const already = NO_EIP_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
      && isNoEipPartsMatch(car.parts, ref);
    rows.push({
      id: car.raw.carId,
      name: car.raw.car,
      class: car.class || ref?.class || null,
      ownedStars: car.raw.star,
      profile: car.raw.upgStar,
      maxStars: car.maxStars ?? ref?.max_stars ?? null,
      revision: car.revision,
      eligible: eligibility.ok && !already,
      alreadyConfirmed: already,
      reasons: eligibility.reasons,
      category: 'no_eip_configuration_confirmation',
      provenanceKind: car.configurationConfirmation?.kind || null,
    });
  }
  return {
    rows,
    eligible: rows.filter((r) => r.eligible),
    alreadyConfirmed: rows.filter((r) => r.alreadyConfirmed).length,
    ineligible: rows.filter((r) => !r.eligible && !r.alreadyConfirmed).length,
  };
}

/** Selected upgrade-profile confirmation queue. */
export function planSelectedProfileConfirmations(cars, catalog = {}) {
  const active = (cars || []).filter((c) => c.active && !c.raw?.locked);
  const rows = [];
  for (const car of active) {
    const eligibility = selectedProfileEligibility(car, catalog);
    const ref = catalog?.[car.raw.carId];
    const profile = car.raw.upgStar;
    const applicable = Number.isInteger(profile) ? applicableEipSlotsThroughProfile(ref, profile) : null;
    const applicableSum = applicable
      ? Object.values(applicable).reduce((s, n) => s + (n || 0), 0)
      : null;
    const already = PROFILE_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
      && isSelectedProfilePartsMatch(
        car.parts,
        ref,
        car.configurationConfirmation?.selected_profile ?? profile,
        car.configurationConfirmation?.eip_state || 'unknown',
      );
    rows.push({
      id: car.raw.carId,
      name: car.raw.car,
      class: car.class || ref?.class || null,
      ownedStars: car.raw.star,
      profile,
      maxStars: car.maxStars ?? ref?.max_stars ?? null,
      revision: car.revision,
      eligible: eligibility.ok && !already,
      alreadyConfirmed: already,
      reasons: eligibility.reasons,
      category: 'selected_profile_configuration_confirmation',
      applicableEipSlots: applicableSum,
      suggestedEipState: applicableSum === 0 ? 'none_installed' : 'unknown',
      provenanceKind: car.configurationConfirmation?.kind || null,
    });
  }
  return {
    rows,
    eligible: rows.filter((r) => r.eligible),
    alreadyConfirmed: rows.filter((r) => r.alreadyConfirmed).length,
    ineligible: rows.filter((r) => !r.eligible && !r.alreadyConfirmed).length,
  };
}

/** Manual-rank / deferred installed-configuration assistance queue. */
export function planManualConfigurationAssistances(cars, catalog = {}) {
  const active = (cars || []).filter((c) => c.active && !c.raw?.locked);
  const rows = [];
  for (const car of active) {
    const eligibility = manualConfigurationEligibility(car, catalog);
    const ref = catalog?.[car.raw.carId];
    const profile = car.raw.upgStar;
    const applicable = Number.isInteger(profile) ? applicableEipSlotsThroughProfile(ref, profile) : null;
    const applicableSum = applicable
      ? Object.values(applicable).reduce((s, n) => s + (n || 0), 0)
      : null;
    const already = MANUAL_PROVENANCE_KINDS.includes(car.configurationConfirmation?.kind)
      && car.configurationConfirmation?.remaining_cost_authorized === true;
    rows.push({
      id: car.raw.carId,
      name: car.raw.car,
      class: car.class || ref?.class || null,
      ownedStars: car.raw.star,
      profile,
      maxStars: car.maxStars ?? ref?.max_stars ?? null,
      manualRank: car.raw.manualRank ?? null,
      revision: car.revision,
      eligible: eligibility.ok && !already,
      alreadyConfirmed: already,
      reasons: eligibility.reasons,
      category: 'manual_configuration_assistance',
      deferredStandard: MANUAL_DEFERRED_STANDARD_IDS.has(car.raw.carId),
      applicableEipSlots: applicableSum,
      applicableEipByMetric: applicable,
      eipRequired: applicableSum > 0,
      residuals: diagnosticRankResiduals(car, ref),
      provenanceKind: car.configurationConfirmation?.kind || null,
    });
  }
  return {
    rows,
    eligible: rows.filter((r) => r.eligible),
    alreadyConfirmed: rows.filter((r) => r.alreadyConfirmed).length,
    ineligible: rows.filter((r) => !r.eligible && !r.alreadyConfirmed).length,
  };
}

/** Acceptance-tooling → operator reconfirmation queue (parts unchanged). */
export function planOperatorReconfirmations(cars) {
  const active = (cars || []).filter((c) => c.active && !c.raw?.locked);
  const rows = [];
  for (const car of active) {
    const kind = car.configurationConfirmation?.kind;
    if (!isAcceptanceToolingProvenance(kind)) continue;
    rows.push({
      id: car.raw.carId,
      name: car.raw.car,
      class: car.class || null,
      ownedStars: car.raw.star,
      profile: car.raw.upgStar,
      revision: car.revision,
      eligible: true,
      alreadyConfirmed: false,
      reasons: [],
      category: 'operator_reconfirmation',
      provenanceKind: kind,
    });
  }
  return {
    rows,
    eligible: rows,
    alreadyConfirmed: 0,
    ineligible: 0,
  };
}
