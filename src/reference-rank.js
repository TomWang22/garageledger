/**
 * Product-safe A9Garage reference-calculated rank for Custom Build preview.
 *
 * Mathematical basis matches the offline additive rk/pr research evaluator and
 * A9Garage /calc (stock + Σ rk stages + Σ pr·counts). Never sets
 * rank_validated. Never silently clamps or mutates the caller's installed
 * configuration — illegal prerequisites withhold calculation instead.
 *
 * Research branch research/independent-rank-validation remains separate.
 */
import {resolveOwnedStarSlotLimits} from './owned-star-slot-limits.js';
import {compatiblePackageParts} from './schedule-parts.js';
import {configuredPublishedRank, readGoldMaxReferenceMetrics} from './published-endpoint-metrics.js';
import {STOCK_PART_METRICS} from './stock-config.js';

export const REFERENCE_RANK_ATTRIBUTES = Object.freeze([...STOCK_PART_METRICS]);
export const REFERENCE_RANK_IMPORT_KINDS = Object.freeze(['common', 'rare', 'epic']);
export const REFERENCE_RANK_COMPONENTS = Object.freeze(['stage', ...REFERENCE_RANK_IMPORT_KINDS]);

export const REFERENCE_RANK_LABEL = 'A9Garage reference-calculated';
export const REFERENCE_RANK_DISCLOSURE =
  'A9Garage reference-calculated rank from published rk/pr tables. Not independently verified in-game.';
export const REFERENCE_RANK_BASELINE_DISCLOSURE =
  'A9Garage reference-calculated rank from the compatible no-EIP baseline plus installed epic rank contributions. Not independently verified in-game.';
export const REFERENCE_RANK_SAME_STAR_DISCLOSURE =
  'A9Garage reference-calculated rank from the compatible same-star fully upgraded endpoint minus missing EIP rank contributions. Not independently verified in-game.';
export const REFERENCE_RANK_RELATIVE_DISCLOSURE =
  'Per-EIP rank contributions from published pr tables. Absolute configured rank withheld until a compatible baseline or same-star full endpoint is available. Not independently verified in-game.';
export const REFERENCE_RANK_PACKAGE_ENDPOINT_DISCLOSURE =
  'A9Garage reference-calculated rank from the compatible complete installed star-package endpoint. Not independently verified in-game.';

export function referenceRankReasonText(reason) {
  switch (reason) {
    case 'missing_rk': return 'Regular-stage rank rows (rk) missing';
    case 'missing_pr': return 'Import-part rank rows (pr) missing';
    case 'missing_stock_rank': return 'Stock rank missing';
    case 'missing_star_profiles': return 'Star upgrade patterns missing for import unlock checks';
    case 'owned_stars_unknown': return 'Owned stars unknown';
    case 'installed_counts_unknown': return 'Installed stage/common/rare/epic counts incomplete';
    case 'regular_caps_unknown': return 'Regular upgrade caps unknown at owned stars';
    case 'epic_cap_unknown': return 'EIP caps unknown at owned stars';
    case 'epic_cap_conflict': return 'EIP caps conflict at owned stars';
    case 'source_conflict': return 'ASEC and A9Garage rank sources conflict for this car';
    case 'calculation_blocked': return 'Catalog calculation blocked by merge conflicts';
    case 'incompatible_reference': return 'Incompatible rank reference versions';
    case 'evo_unsupported': return 'EVO configurations are outside the A9Garage rank reference';
    case 'oc_unsupported': return 'Overclock configurations are outside the A9Garage rank reference';
    case 'stage_exceeds_rk': return 'Installed stage exceeds published rk rows';
    case 'invalid_exceeds_owned_cap': return 'Installed parts exceed owned-star caps';
    case 'invalid_import_prerequisites': return 'Imports exceed unlocks for the recorded stage (A9Garage prerequisite)';
    case 'baseline_unavailable': return 'Compatible no-EIP baseline unavailable for this owned-star regular configuration';
    case 'path_disagreement': return 'Compatible absolute rank paths disagree (full rk/pr, no-EIP baseline, and/or same-star subtractive)';
    case 'endpoint_disagreement': return 'Published endpoints disagree for this metric';
    case 'published_metric_conflict': return 'Published metric conflicts between compatible providers';
    default: {
      const unreachable = /** @type {never} */ (reason);
      throw new Error(`Unhandled reference-rank reason: ${unreachable}`);
    }
  }
}

/** Withhold reasons. `invalid_*` = bad configuration; others = missing / unsupported data. */
export const REFERENCE_RANK_REASONS = Object.freeze([
  'missing_rk',
  'missing_pr',
  'missing_stock_rank',
  'missing_star_profiles',
  'owned_stars_unknown',
  'installed_counts_unknown',
  'regular_caps_unknown',
  'epic_cap_unknown',
  'epic_cap_conflict',
  'source_conflict',
  'calculation_blocked',
  'incompatible_reference',
  'evo_unsupported',
  'oc_unsupported',
  'stage_exceeds_rk',
  'invalid_exceeds_owned_cap',
  'invalid_import_prerequisites',
  'baseline_unavailable',
  'path_disagreement',
  'endpoint_disagreement',
  'published_metric_conflict',
]);

const isCount = (n) => Number.isInteger(n) && n >= 0;

const SOURCE_CONFLICT_CAR_IDS = Object.freeze([
  'lamborghini-murcielago-lp-640-roadster',
  'lamborghini-aventador-svj-roadster',
]);

/**
 * Conflict paths that feed absolute rank arithmetic (additive, baseline,
 * same-star subtractive, or published package rank). Performance-only leaves
 * such as `star_profiles.N.stats.nitro` do not qualify.
 * @param {string|null|undefined} path
 */
export function conflictPathAffectsRankArithmetic(path) {
  if (typeof path !== 'string' || !path) return false;
  if (/^rank_(stages|effects|reference)(\.|$)/.test(path)) return true;
  if (/^(class|max_stars)(\.|$)/.test(path)) return true;
  // Rank leaves and their parent containers (merge may null a whole subtree).
  // Do NOT match performance-only leaves such as star_profiles.N.stats.nitro.
  if (/^(stock_stats|max_stats|no_eip_stats)$/.test(path)) return true;
  if (/^(stock_stats|max_stats|no_eip_stats)\.rank(\.|$)/.test(path)) return true;
  if (/^star_profiles$/.test(path)) return true;
  if (/^star_profiles\.\d+$/.test(path)) return true;
  if (/^star_profiles\.\d+\.stats$/.test(path)) return true;
  if (/^star_profiles\.\d+\.rank(\.|$)/.test(path)) return true;
  if (/^star_profiles\.\d+\.stats\.rank(\.|$)/.test(path)) return true;
  if (/^epic_effects$/.test(path)) return true;
  if (/^epic_effects\.[^.]+$/.test(path)) return true;
  if (/^epic_effects\.[^.]+\.rank(_gain|_validated)?(\.|$)/.test(path)) return true;
  return false;
}

/**
 * Whether `calculation_blocked` should hard-withhold rank arithmetic.
 * Non-rank performance conflicts (e.g. nitro-only) stay metric-scoped elsewhere
 * and must not suppress #79 same-star subtractive / unconflicted package ranks.
 * Fail closed when blocked with no conflict detail.
 * @param {object|null|undefined} reference
 */
export function calculationBlockedAffectsRank(reference) {
  const blocked = reference?.raw?.calculation_blocked === true
    || reference?.calculation_blocked === true;
  if (!blocked) return false;
  // Combine raw + top-level lists (same as owned-star-slot-limits); do not let a
  // non-empty raw list hide a rank conflict that exists only on `conflicts`.
  const conflicts = [reference?.raw?.conflicts, reference?.conflicts]
    .flatMap((list) => (Array.isArray(list) ? list : []));
  if (conflicts.length === 0) return true;
  return conflicts.some((entry) => conflictPathAffectsRankArithmetic(entry?.path));
}

export function validRk(rk) {
  return Array.isArray(rk) && rk.length > 0
    && rk.every((row) => Array.isArray(row) && row.length === REFERENCE_RANK_ATTRIBUTES.length
      && row.every((n) => Number.isInteger(n) && n >= 0));
}

export function validPr(pr) {
  return Array.isArray(pr) && pr.length === REFERENCE_RANK_ATTRIBUTES.length
    && pr.every((row) => Array.isArray(row) && row.length === 3
      && row.every((n) => Number.isInteger(n) && n >= 0));
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function starProfilesOf(reference) {
  return reference?.raw?.star_profiles || reference?.star_profiles || null;
}

function profileAt(reference, star) {
  const map = starProfilesOf(reference);
  if (!isObject(map)) return null;
  return map[star] ?? map[String(star)] ?? null;
}

function stockRankOf(reference) {
  const rank = reference?.stock_stats?.rank ?? reference?.raw?.stock_stats?.rank;
  return Number.isInteger(rank) ? rank : null;
}

function goldRankOf(reference, selectedProvider = null) {
  const read = readGoldMaxReferenceMetrics(reference, {selectedProvider});
  return Number.isInteger(read.stats.rank) && read.stats.rank > 0 ? read.stats.rank : null;
}

function maxStarsOf(reference) {
  const maxStars = reference?.max_stars ?? reference?.raw?.max_stars;
  return Number.isInteger(maxStars) && maxStars >= 1 ? maxStars : null;
}

/**
 * Max-star published no-EIP rank only. Never substitutes a max-star baseline for a
 * mid-star owned configuration.
 */
export function noEipBaselineRank(reference, ownedStars) {
  const maxStars = maxStarsOf(reference);
  if (!isCount(ownedStars) || maxStars == null || ownedStars !== maxStars) return null;
  const rank = reference?.no_eip_stats?.rank ?? reference?.raw?.no_eip_stats?.rank;
  return Number.isInteger(rank) && rank > 0 ? rank : null;
}

/**
 * Owned-star fully upgraded (full EIP) published rank endpoint.
 * Never substitutes a higher-star gold-max or max-star no-EIP baseline.
 */
export function sameStarFullyUpgradedRank(reference, ownedStars) {
  if (!isCount(ownedStars) || ownedStars < 1) return null;
  const profile = profileAt(reference, ownedStars);
  const rank = profile?.stats?.rank;
  return Number.isInteger(rank) && rank > 0 ? rank : null;
}

/**
 * package_fill only. Historical upgStar without an explicit complete package stays null.
 * @param {{kind?: string, installedProfileForCalc?: number|string|null}|null|undefined} installedBuild
 */
export function packageStarsForRank(installedBuild) {
  if (installedBuild?.kind !== 'package_fill') return null;
  const stars = installedBuild.installedProfileForCalc;
  return Number.isInteger(stars) && stars > 0 ? stars : null;
}

function installedMatchesExpected(installed, expected) {
  if (!expected || !isObject(installed)) return false;
  return REFERENCE_RANK_ATTRIBUTES.every((attribute) => (
    REFERENCE_RANK_COMPONENTS.every((kind) => (
      isCount(expected[attribute]?.[kind]) && installed[attribute]?.[kind] === expected[attribute][kind]
    ))
  ));
}

/**
 * Published star_profiles[P].stats.rank when installed parts are that complete package.
 * Does not invent rk. Ignores a package above owned stars.
 */
function explicitPackageEndpointRank(reference, ownedStars, packageStars, installed) {
  if (!isCount(packageStars) || packageStars < 1) return null;
  if (!isCount(ownedStars) || packageStars > ownedStars) return null;
  const rank = sameStarFullyUpgradedRank(reference, packageStars);
  if (rank == null) return null;
  const expected = compatiblePackageParts(reference, packageStars, 'all_installed')?.parts ?? null;
  if (!installedMatchesExpected(installed, expected)) return null;
  return rank;
}

/** True when stage/common/rare match owned-star caps for every attribute. */
export function regularsMaxedForRank(installed, caps) {
  if (!installedComplete(installed) || !caps) return false;
  return REFERENCE_RANK_ATTRIBUTES.every((attribute) => (
    ['stage', 'common', 'rare'].every((kind) => (
      isCount(caps[attribute][kind]) && installed[attribute][kind] === caps[attribute][kind]
    ))
  ));
}

/**
 * Read rk/pr from a catalog reference. Prefer explicit rank_stages + rank_effects;
 * fall back to rebuilding pr from rank_reference.*.{common,rare,epic}.value.
 */
export function rankTablesFromReference(reference) {
  const raw = reference?.raw && isObject(reference.raw) ? reference.raw : {};
  const rk = raw.rank_stages ?? reference?.rank_stages ?? null;
  const effects = raw.rank_effects ?? reference?.rank_effects ?? null;
  let pr = null;
  if (isObject(effects)) {
    pr = REFERENCE_RANK_ATTRIBUTES.map((attribute) => {
      const row = effects[attribute];
      return REFERENCE_RANK_IMPORT_KINDS.map((kind) => row?.[kind]);
    });
    if (!validPr(pr)) pr = null;
  }
  if (!pr) {
    const map = raw.rank_reference ?? reference?.rank_reference ?? null;
    if (isObject(map)) {
      pr = REFERENCE_RANK_ATTRIBUTES.map((attribute) => {
        const entry = map[attribute];
        return REFERENCE_RANK_IMPORT_KINDS.map((kind) => entry?.[kind]?.value);
      });
      if (!validPr(pr)) pr = null;
    }
  }
  return {
    rk: validRk(rk) ? rk : null,
    pr,
    provider: raw.rank_reference_provider
      || reference?.rank_reference_provider
      || (pr ? 'a9garage' : null),
  };
}

/**
 * A9Garage calcGetEffectiveStarsForStage: highest star S such that for every
 * t = 1..S, installed stage ≥ star_t.stage. Breaks on the first miss.
 */
export function effectiveStarsForStage(reference, stageValue) {
  if (!isCount(stageValue)) return null;
  const maxStars = reference?.max_stars ?? reference?.raw?.max_stars;
  if (!Number.isInteger(maxStars) || maxStars < 1) return null;
  if (stageValue === 0) return 0;
  let effective = 0;
  for (let star = 1; star <= maxStars; star += 1) {
    const profile = profileAt(reference, star);
    const need = profile?.stage;
    if (!isCount(need)) return null;
    if (stageValue >= need) effective = star;
    else break;
  }
  return effective;
}

/**
 * Max common/rare/epic unlockable at a given stage for one attribute
 * (A9Garage calcGetMaxPartsForStage / upg_patterns A-B split via star_profiles).
 */
export function importUnlockCapsForStage(reference, attribute, stageValue) {
  const effective = effectiveStarsForStage(reference, stageValue);
  if (effective == null) return {ok: false, reason: 'missing_star_profiles', common: null, rare: null, epic: null};
  if (effective === 0) return {ok: true, reason: null, common: 0, rare: 0, epic: 0};
  const profile = profileAt(reference, effective);
  if (!profile) return {ok: false, reason: 'missing_star_profiles', common: null, rare: null, epic: null};
  const common = profile.common?.[attribute];
  const rare = profile.rare?.[attribute];
  const epic = profile.epic?.[attribute];
  if (![common, rare, epic].every(isCount)) {
    return {ok: false, reason: 'missing_star_profiles', common: null, rare: null, epic: null};
  }
  return {ok: true, reason: null, common, rare, epic, effective_stars: effective};
}

function installedComplete(installed) {
  if (!isObject(installed)) return false;
  return REFERENCE_RANK_ATTRIBUTES.every((attribute) => (
    REFERENCE_RANK_COMPONENTS.every((kind) => isCount(installed[attribute]?.[kind]))
  ));
}

/** Epic counts alone. Regular stage/common/rare may stay null. */
function epicCountsComplete(installed) {
  if (!isObject(installed)) return false;
  return REFERENCE_RANK_ATTRIBUTES.every((attribute) => isCount(installed[attribute]?.epic));
}

/** Pure additive components. Caller must gate inputs first. */
export function additiveRankComponents(rk, pr, installed) {
  const byAttribute = {};
  const totals = {stage: 0, common: 0, rare: 0, epic: 0};
  REFERENCE_RANK_ATTRIBUTES.forEach((attribute, index) => {
    const state = installed[attribute];
    let stage = 0;
    for (let i = 0; i < state.stage; i += 1) stage += rk[i][index];
    const row = {
      stage,
      common: state.common * pr[index][0],
      rare: state.rare * pr[index][1],
      epic: state.epic * pr[index][2],
      epic_unit: pr[index][2],
      epic_installed: state.epic,
      epic_remaining_slots: null,
    };
    byAttribute[attribute] = row;
    for (const kind of REFERENCE_RANK_COMPONENTS) totals[kind] += row[kind];
  });
  return {totals, byAttribute};
}

function buildRelativeEipFields(pr, installed, caps) {
  const byAttribute = Object.fromEntries(REFERENCE_RANK_ATTRIBUTES.map((attribute, index) => {
    const epicCap = caps[attribute].epic;
    const installedEpic = installed[attribute].epic;
    const epicUnit = pr[index][2];
    const epicInstalledRank = installedEpic * epicUnit;
    const remainingSlots = epicCap - installedEpic;
    const remainingEpicRank = remainingSlots * epicUnit;
    return [attribute, {
      stage: null,
      common: null,
      rare: null,
      epic: epicInstalledRank,
      epic_unit: epicUnit,
      epic_remaining_slots: remainingSlots,
      remaining_epic_rank: remainingEpicRank,
      epic_installed_rank: epicInstalledRank,
      epic_remaining_rank: remainingEpicRank,
      installed_total: epicInstalledRank,
    }];
  }));
  const perEip = Object.freeze(Object.fromEntries(REFERENCE_RANK_ATTRIBUTES.map((attribute, index) => [
    attribute,
    Object.freeze({
      value: pr[index][2],
      provenance: 'source_reported',
      rank_validated: false,
      label: 'A9Garage per-EIP rank · unvalidated',
    }),
  ])));
  const remainingRank = Object.freeze(Object.fromEntries(REFERENCE_RANK_ATTRIBUTES.map((attribute) => [
    attribute,
    byAttribute[attribute].epic_remaining_rank,
  ])));
  const installedRank = Object.freeze(Object.fromEntries(REFERENCE_RANK_ATTRIBUTES.map((attribute) => [
    attribute,
    Object.freeze({
      epic_unit: byAttribute[attribute].epic_unit,
      epic_installed_rank: byAttribute[attribute].epic_installed_rank,
      epic_remaining_rank: byAttribute[attribute].epic_remaining_rank,
      installed_total: byAttribute[attribute].installed_total,
    }),
  ])));
  const epicTotal = REFERENCE_RANK_ATTRIBUTES.reduce(
    (sum, attribute) => sum + byAttribute[attribute].epic,
    0,
  );
  const remainingEipRankTotal = REFERENCE_RANK_ATTRIBUTES.reduce(
    (sum, attribute) => sum + remainingRank[attribute],
    0,
  );
  return {
    byAttribute,
    perEip,
    installedRank,
    remainingRank,
    epicTotal,
    remainingEipRankTotal,
  };
}

function epicCapsKnown(caps) {
  return !!caps && REFERENCE_RANK_ATTRIBUTES.every((attribute) => isCount(caps[attribute]?.epic));
}

function relativeEipReady(pr, installed, caps) {
  return !!(pr && epicCountsComplete(installed) && epicCapsKnown(caps));
}

function withheld(carId, reasons, extras = {}) {
  const relative = extras.relative || null;
  return Object.freeze({
    status: 'withheld',
    car_id: carId,
    predicted_rank: null,
    target_rank: extras.target_rank ?? null,
    remaining_rank_gain: null,
    components: relative
      ? Object.freeze({
        stock: null,
        stage: null,
        common: null,
        rare: null,
        epic: relative.epicTotal,
        by_attribute: relative.byAttribute,
      })
      : null,
    per_eip: relative?.perEip ?? null,
    installed_rank: relative?.installedRank ?? null,
    remaining_rank: relative?.remainingRank ?? null,
    remaining_eip_rank: relative?.remainingEipRankTotal ?? null,
    relative_eip_available: !!relative,
    reasons: Object.freeze([...reasons]),
    invalid_configuration: reasons.some((reason) => reason.startsWith('invalid_')),
    missing_data: reasons.some((reason) => !reason.startsWith('invalid_')
      && reason !== 'evo_unsupported'
      && reason !== 'oc_unsupported'
      && reason !== 'source_conflict'
      && reason !== 'calculation_blocked'
      && reason !== 'incompatible_reference'),
    label: REFERENCE_RANK_LABEL,
    disclosure: relative ? REFERENCE_RANK_RELATIVE_DISCLOSURE : REFERENCE_RANK_DISCLOSURE,
    provenance: Object.freeze({
      provider: extras.provider ?? null,
      model: relative ? 'relative_eip_pr_only' : 'additive_incremental_rk_pr',
      rank_validated: false,
      validation: 'unset',
    }),
    rank_validated: false,
    conflicts: Object.freeze(extras.conflicts ?? []),
    providerSelection: extras.providerSelection ?? null,
    endpointDisagreement: extras.endpointDisagreement ?? null,
  });
}

/**
 * @param {object} input
 * @param {object} input.reference catalog car reference
 * @param {number} input.ownedStars
 * @param {Record<string,{stage:number,common:number,rare:number,epic:number}>} input.installed
 * @param {number|null} [input.packageStars] explicit complete installed package (package_fill only)
 * @param {boolean} [input.evo]
 * @param {boolean} [input.oc]
 */
export function calculateReferenceRank({
  reference,
  ownedStars,
  installed,
  packageStars = null,
  evo = false,
  oc = false,
  selectedProvider = null,
} = {}) {
  const carId = reference?.car_id ?? reference?.raw?.car_id ?? null;
  const reasons = [];
  const conflicts = [];
  const tables = rankTablesFromReference(reference);
  const stock = stockRankOf(reference);
  const targetRank = goldRankOf(reference, selectedProvider);

  // Vehicle-wide calculation_blocked is dependency-aware: only hard-block rank
  // when merge conflicts touch rank inputs. Nitro/accel/handling-only conflicts
  // remain metric-scoped via published-endpoint readers + Prefer provider.
  if (calculationBlockedAffectsRank(reference)) {
    reasons.push('calculation_blocked');
  }
  if (SOURCE_CONFLICT_CAR_IDS.includes(carId) || reference?.raw?.source_conflict === true) {
    reasons.push('source_conflict');
  }
  if (evo === true) reasons.push('evo_unsupported');
  if (oc === true) reasons.push('oc_unsupported');
  if (!tables.rk) reasons.push('missing_rk');
  if (!tables.pr) reasons.push('missing_pr');
  if (stock == null) reasons.push('missing_stock_rank');
  if (!isCount(ownedStars)) reasons.push('owned_stars_unknown');
  if (!installedComplete(installed)) reasons.push('installed_counts_unknown');

  // Incompatible merged leaves that null out rank tables while providers disagree.
  if ((reference?.raw?.conflicts || reference?.conflicts || []).some((entry) => (
    typeof entry?.path === 'string' && /^rank_(stages|effects|reference)/.test(entry.path)
  ))) {
    reasons.push('incompatible_reference');
  }

  let caps = null;
  if (isCount(ownedStars)) {
    const resolved = resolveOwnedStarSlotLimits(reference, ownedStars);
    caps = resolved.limits;
    for (const attribute of REFERENCE_RANK_ATTRIBUTES) {
      const meta = resolved.epicMeta[attribute];
      for (const kind of ['stage', 'common', 'rare']) {
        if (!isCount(caps[attribute][kind])) reasons.push('regular_caps_unknown');
      }
      if (meta.state === 'conflict') reasons.push('epic_cap_conflict');
      else if (meta.state === 'unknown') reasons.push('epic_cap_unknown');
    }
  }

  if (installedComplete(installed) && tables.rk
    && REFERENCE_RANK_ATTRIBUTES.some((attribute) => installed[attribute].stage > tables.rk.length)) {
    reasons.push('stage_exceeds_rk');
  }

  if (caps && (installedComplete(installed) || epicCountsComplete(installed))) {
    for (const attribute of REFERENCE_RANK_ATTRIBUTES) {
      for (const kind of REFERENCE_RANK_COMPONENTS) {
        if (kind !== 'epic' && !installedComplete(installed)) continue;
        const limit = caps[attribute][kind];
        const value = installed[attribute]?.[kind];
        if (isCount(limit) && isCount(value) && value > limit) {
          reasons.push('invalid_exceeds_owned_cap');
          conflicts.push({
            attribute,
            kind,
            installed: value,
            limit,
            code: 'exceeds_owned_cap',
          });
        }
      }
    }
  }

  if (installedComplete(installed)) {
    for (const attribute of REFERENCE_RANK_ATTRIBUTES) {
      const stage = installed[attribute].stage;
      const unlock = importUnlockCapsForStage(reference, attribute, stage);
      if (!unlock.ok) {
        reasons.push('missing_star_profiles');
        continue;
      }
      for (const kind of REFERENCE_RANK_IMPORT_KINDS) {
        const value = installed[attribute][kind];
        const limit = unlock[kind];
        if (value > limit) {
          reasons.push('invalid_import_prerequisites');
          conflicts.push({
            attribute,
            kind,
            installed: value,
            limit,
            stage,
            code: 'import_requires_stage',
            message: `${attribute} ${kind}=${value} exceeds unlock ${limit} at stage ${stage}`,
          });
        }
      }
    }
  }

  // Hard blockers always withhold (conflicts, illegal config, missing pr/caps/installed).
  const hard = new Set([
    'calculation_blocked',
    'source_conflict',
    'evo_unsupported',
    'oc_unsupported',
    'missing_pr',
    'owned_stars_unknown',
    'installed_counts_unknown',
    'regular_caps_unknown',
    'epic_cap_unknown',
    'epic_cap_conflict',
    'incompatible_reference',
    'stage_exceeds_rk',
    'invalid_exceeds_owned_cap',
    'invalid_import_prerequisites',
    'missing_star_profiles',
  ]);
  const uniqueReasons = [...new Set(reasons)];
  const hardReasons = uniqueReasons.filter((reason) => hard.has(reason));
  // Relative EIP strip needs pr + installed epics + epic caps only. Null regulars
  // and missing rk must not null otherwise-known Rank/EIP. calculation_blocked stays hard.
  const relativeBlockers = new Set([
    'missing_pr',
    'owned_stars_unknown',
    'epic_cap_unknown',
    'epic_cap_conflict',
    'evo_unsupported',
    'oc_unsupported',
    'calculation_blocked',
    'source_conflict',
    'incompatible_reference',
    'invalid_exceeds_owned_cap',
    'invalid_import_prerequisites',
  ]);
  const relativeReady = relativeEipReady(tables.pr, installed, caps)
    && !uniqueReasons.some((reason) => relativeBlockers.has(reason));
  const relative = relativeReady
    ? buildRelativeEipFields(tables.pr, installed, caps)
    : null;

  // Published complete-package endpoint needs neither rk nor pr. Resolve it before
  // hard-withholding on table gaps so missing_rk / missing_pr alone cannot block it.
  const published = configuredPublishedRank(reference, {
    ownedStars,
    packageStars,
    installed,
    selectedProvider,
  });
  if (published.applicable && published.withheldReason) {
    return withheld(carId, [...new Set([published.withheldReason, ...uniqueReasons])], {
      target_rank: targetRank,
      provider: tables.provider,
      conflicts,
      relative: null,
      providerSelection: published.providerSelection,
      endpointDisagreement: published.endpointDisagreement,
    });
  }
  const publishedRank = published.applicable ? published.rank : null;
  // source_conflict blocks additive rk/pr estimates. An unconflicted published
  // endpoint rank is a recorded number, so that flag does not withhold it.
  const publishedBlocking = new Set([
    'evo_unsupported',
    'oc_unsupported',
    'invalid_exceeds_owned_cap',
    'invalid_import_prerequisites',
  ]);
  const publishedHard = uniqueReasons.filter((reason) => publishedBlocking.has(reason));
  // Soft table gaps are already required via rk/pr/stock checks below. Any other
  // hard reason must keep the published absolute path — otherwise epic_cap_unknown
  // (and similar) would fall through and withhold a usable published rank.
  const additiveSoftGaps = new Set(['missing_rk', 'missing_pr', 'missing_stock_rank']);
  const additivePathHard = hardReasons.filter((reason) => !additiveSoftGaps.has(reason));
  const additiveAllowed = publishedRank != null
    && !uniqueReasons.includes('calculation_blocked')
    && !uniqueReasons.includes('source_conflict')
    && !uniqueReasons.includes('incompatible_reference')
    && !!tables.rk
    && !!tables.pr
    && stock != null
    && publishedHard.length === 0
    && additivePathHard.length === 0;
  if (publishedRank != null && !additiveAllowed) {
    if (publishedHard.length) {
      return withheld(carId, uniqueReasons, {
        target_rank: targetRank,
        provider: tables.provider,
        conflicts,
        relative,
        providerSelection: published.providerSelection,
      });
    }
    const remainingGain = Number.isInteger(targetRank) ? targetRank - publishedRank : null;
    return Object.freeze({
      status: 'calculated',
      car_id: carId,
      predicted_rank: publishedRank,
      target_rank: targetRank,
      remaining_rank_gain: remainingGain,
      // Keep relative EIP attribute strips alongside the published absolute rank
      // (same fields withheld() already preserves when tables are incomplete).
      components: relative
        ? Object.freeze({
          stock: null,
          stage: null,
          common: null,
          rare: null,
          epic: relative.epicTotal,
          by_attribute: relative.byAttribute,
        })
        : null,
      per_eip: relative?.perEip ?? null,
      installed_rank: relative?.installedRank ?? null,
      remaining_rank: relative?.remainingRank ?? null,
      remaining_eip_rank: relative?.remainingEipRankTotal ?? null,
      relative_eip_available: relative != null,
      reasons: Object.freeze([]),
      invalid_configuration: false,
      missing_data: false,
      label: REFERENCE_RANK_LABEL,
      disclosure: published.disclosure || REFERENCE_RANK_PACKAGE_ENDPOINT_DISCLOSURE,
      provenance: Object.freeze({
        provider: tables.provider || 'published_endpoint',
        model: published.model,
        rank_validated: false,
        validation: 'unset',
        endpoint_stars: Number.isInteger(packageStars) && packageStars > 0 ? packageStars : 0,
      }),
      rank_validated: false,
      conflicts: Object.freeze([]),
      providerSelection: published.providerSelection,
      endpointDisagreement: null,
    });
  }

  const packageEndpointRank = explicitPackageEndpointRank(reference, ownedStars, packageStars, installed);
  const packageSoftGaps = new Set(['missing_rk', 'missing_pr', 'missing_stock_rank']);
  const remainingHard = hardReasons.filter((reason) => !(
    packageEndpointRank != null && packageSoftGaps.has(reason)
  ));

  if (remainingHard.length) {
    return withheld(carId, uniqueReasons, {
      target_rank: targetRank,
      provider: tables.provider,
      conflicts,
      relative,
    });
  }

  const baselineRank = noEipBaselineRank(reference, ownedStars);
  const sameStarFullRank = sameStarFullyUpgradedRank(reference, ownedStars);
  const regularsMaxed = regularsMaxedForRank(installed, caps);
  const fullReady = !!(tables.rk && stock != null && tables.pr);
  const baselineReady = !!(tables.pr && baselineRank != null && regularsMaxed);
  // Approach 2: same-star full endpoint − missing EIP×pr. Requires completed regulars
  // at the owned star; never uses a higher-star endpoint or max-star no-EIP mid-star.
  const subtractiveReady = !!(
    tables.pr
    && sameStarFullRank != null
    && regularsMaxed
    && relative
  );

  if (!fullReady && !baselineReady && !subtractiveReady && packageEndpointRank == null) {
    const soft = [...uniqueReasons];
    if (!tables.rk) soft.push('missing_rk');
    if (stock == null) soft.push('missing_stock_rank');
    if (tables.pr && !regularsMaxed) soft.push('baseline_unavailable');
    if (tables.pr && regularsMaxed && baselineRank == null && sameStarFullRank == null) {
      soft.push('baseline_unavailable');
    }
    return withheld(carId, [...new Set(soft)], {
      target_rank: targetRank,
      provider: tables.provider,
      conflicts,
      relative,
    });
  }

  let fullPredicted = null;
  let fullParts = null;
  if (fullReady) {
    const {totals, byAttribute} = additiveRankComponents(tables.rk, tables.pr, installed);
    fullParts = {totals, byAttribute};
    fullPredicted = stock + totals.stage + totals.common + totals.rare + totals.epic;
  }

  let baselinePredicted = null;
  let baselineEpicTotal = 0;
  if (baselineReady) {
    baselineEpicTotal = relative.epicTotal;
    baselinePredicted = baselineRank + baselineEpicTotal;
  }

  let subtractivePredicted = null;
  if (subtractiveReady) {
    subtractivePredicted = sameStarFullRank - relative.remainingEipRankTotal;
  }

  // Precedence: full rk/pr → max-star no-EIP baseline → same-star subtractive (mid-star).
  // Cross-check subtractive against full rk/pr when both exist. Do not require subtractive
  // to agree with an already-supported max-star baseline (catalog endpoints can diverge).
  if (fullPredicted != null && baselinePredicted != null && fullPredicted !== baselinePredicted) {
    return withheld(carId, ['path_disagreement', ...uniqueReasons], {
      target_rank: targetRank,
      provider: tables.provider,
      conflicts,
      relative,
    });
  }
  if (fullPredicted != null && subtractivePredicted != null && fullPredicted !== subtractivePredicted) {
    return withheld(carId, ['path_disagreement', ...uniqueReasons], {
      target_rank: targetRank,
      provider: tables.provider,
      conflicts,
      relative,
    });
  }
  if (packageEndpointRank != null && fullPredicted != null && fullPredicted !== packageEndpointRank) {
    return withheld(carId, ['path_disagreement', ...uniqueReasons], {
      target_rank: targetRank,
      provider: tables.provider,
      conflicts,
      relative,
    });
  }
  if (packageEndpointRank != null && subtractivePredicted != null && subtractivePredicted !== packageEndpointRank) {
    return withheld(carId, ['path_disagreement', ...uniqueReasons], {
      target_rank: targetRank,
      provider: tables.provider,
      conflicts,
      relative,
    });
  }

  // Explicit complete package endpoint outranks owned-star subtractive when both
  // agree, and stands alone when rk / owned-star max regulars are unavailable.
  const useFull = fullPredicted != null;
  const usePackage = !useFull && packageEndpointRank != null;
  const useBaseline = !useFull && !usePackage && baselinePredicted != null;
  const useSubtractive = !useFull && !usePackage && !useBaseline && subtractivePredicted != null;
  const predicted = useFull
    ? fullPredicted
    : (usePackage
      ? packageEndpointRank
      : (useBaseline ? baselinePredicted : subtractivePredicted));
  const model = useFull
    ? (baselinePredicted != null || subtractivePredicted != null || packageEndpointRank != null
      ? 'additive_incremental_rk_pr_agreed_baseline'
      : 'additive_incremental_rk_pr')
    : (usePackage
      ? 'installed_package_endpoint'
      : (useBaseline
        ? 'no_eip_baseline_plus_epic_pr'
        : 'same_star_full_minus_missing_eip_pr'));

  const byAttribute = useFull
    ? fullParts.byAttribute
    : Object.fromEntries(REFERENCE_RANK_ATTRIBUTES.map((attribute) => {
      const row = relative?.byAttribute?.[attribute];
      return [attribute, {
        stage: null,
        common: null,
        rare: null,
        epic: row?.epic ?? null,
        epic_unit: row?.epic_unit ?? null,
        epic_remaining_slots: row?.epic_remaining_slots ?? null,
        remaining_epic_rank: row?.remaining_epic_rank ?? null,
      }];
    }));

  if (useFull) {
    for (const attribute of REFERENCE_RANK_ATTRIBUTES) {
      const epicCap = caps[attribute].epic;
      const installedEpic = installed[attribute].epic;
      const index = REFERENCE_RANK_ATTRIBUTES.indexOf(attribute);
      byAttribute[attribute].epic_remaining_slots = epicCap - installedEpic;
      byAttribute[attribute].remaining_epic_rank = (epicCap - installedEpic) * tables.pr[index][2];
    }
  }

  const remainingRank = Object.fromEntries(REFERENCE_RANK_ATTRIBUTES.map((attribute) => [
    attribute,
    {
      epic_unit: byAttribute[attribute].epic_unit,
      epic_installed_rank: byAttribute[attribute].epic,
      epic_remaining_rank: byAttribute[attribute].remaining_epic_rank,
      installed_total: useFull
        ? byAttribute[attribute].stage
          + byAttribute[attribute].common
          + byAttribute[attribute].rare
          + byAttribute[attribute].epic
        : byAttribute[attribute].epic,
    },
  ]));
  const remainingGain = Number.isInteger(targetRank) ? targetRank - predicted : null;
  const totals = useFull
    ? {stock, ...fullParts.totals}
    : {
      stock: null,
      stage: null,
      common: null,
      rare: null,
      epic: relative?.epicTotal ?? null,
      no_eip_baseline: useBaseline ? baselineRank : null,
      same_star_full: useSubtractive ? sameStarFullRank : (usePackage ? packageEndpointRank : null),
      missing_eip_rank: useSubtractive ? relative?.remainingEipRankTotal ?? null : null,
      package_endpoint_stars: usePackage ? packageStars : null,
    };

  let disclosure = REFERENCE_RANK_DISCLOSURE;
  if (usePackage) disclosure = REFERENCE_RANK_PACKAGE_ENDPOINT_DISCLOSURE;
  else if (useBaseline) disclosure = REFERENCE_RANK_BASELINE_DISCLOSURE;
  else if (useSubtractive) disclosure = REFERENCE_RANK_SAME_STAR_DISCLOSURE;

  let baselineCrossCheck = 'full_only';
  if (usePackage) baselineCrossCheck = 'installed_package_endpoint';
  else if (useSubtractive) baselineCrossCheck = 'same_star_subtractive_only';
  else if (useBaseline) baselineCrossCheck = 'baseline_only';
  else if (baselinePredicted != null || subtractivePredicted != null || packageEndpointRank != null) baselineCrossCheck = 'agreed';

  return Object.freeze({
    status: 'calculated',
    car_id: carId,
    predicted_rank: predicted,
    target_rank: targetRank,
    remaining_rank_gain: remainingGain,
    components: Object.freeze({...totals, by_attribute: byAttribute}),
    per_eip: relative?.perEip ?? null,
    installed_rank: Object.freeze(remainingRank),
    remaining_rank: Object.freeze(Object.fromEntries(REFERENCE_RANK_ATTRIBUTES.map((attribute) => [
      attribute,
      remainingRank[attribute].epic_remaining_rank,
    ]))),
    remaining_eip_rank: relative?.remainingEipRankTotal ?? null,
    relative_eip_available: relative != null,
    reasons: Object.freeze([]),
    invalid_configuration: false,
    missing_data: false,
    label: REFERENCE_RANK_LABEL,
    disclosure,
    provenance: Object.freeze({
      provider: tables.provider || 'a9garage',
      model,
      rank_validated: false,
      validation: 'unset',
      baseline_cross_check: baselineCrossCheck,
      endpoint_stars: usePackage ? packageStars : null,
    }),
    rank_validated: false,
    conflicts: Object.freeze([]),
  });
}

/** Draft parts → installed map. Null counts stay null (incomplete). */
export function installedFromParts(parts) {
  if (!isObject(parts)) return null;
  const out = {};
  for (const attribute of REFERENCE_RANK_ATTRIBUTES) {
    const row = parts[attribute];
    if (!isObject(row)) return null;
    out[attribute] = {
      stage: row.stage,
      common: row.common,
      rare: row.rare,
      epic: row.epic,
    };
  }
  return out;
}
