/**
 * Pure view helpers for the Custom Build sheet.
 *
 * Nothing here writes state. Installed EIP counts and observed performance are
 * separate inputs: EIP edits never feed observation numbers, and reference or
 * estimate numbers are never copied into the observation fields.
 * Blank is unknown and 0 is an explicit zero in both families.
 */
import {formatStat} from './asphalt-format.js';
import {PART_ATTRIBUTES, PART_KINDS, parsePartValue} from './configuration-editor.js';
import {attributeEpicRemainingCredits, customBuildRemaining} from './custom-build-costs.js';
import {endpointGate, estimateCustomBuildStats} from './custom-build-estimate.js';
import {readCompatibleStockStats} from './installed-build.js';
import {
  readGoldMaxReferenceMetrics,
  readPublishedEndpointMetrics,
} from './published-endpoint-metrics.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';

export const OBSERVATION_FIELDS = [
  {key: 'rank', label: 'Rank', input: 'Observed rank'},
  {key: 'top_speed_mph', label: 'Top speed (mph)', input: 'Observed top speed (mph)'},
  {key: 'acceleration', label: 'Acceleration', input: 'Observed acceleration'},
  {key: 'handling', label: 'Handling', input: 'Observed handling'},
  {key: 'nitro', label: 'Nitro', input: 'Observed nitro'},
];

/** Reference/observed stat keys per EIP attribute. Rank has no EIP attribute. */
export const STAT_KEY_BY_ATTRIBUTE = {
  top_speed: 'top_speed_mph',
  acceleration: 'acceleration',
  handling: 'handling',
  nitro: 'nitro',
};

export const ATTRIBUTE_LABELS = {
  top_speed: 'Top speed',
  acceleration: 'Acceleration',
  handling: 'Handling',
  nitro: 'Nitro',
};

const REGULAR_KINDS = ['stage', 'common', 'rare'];

function knownCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function finiteStat(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function statsOf(node) {
  if (!node || typeof node !== 'object') return null;
  const out = {
    rank: finiteStat(node.rank),
    top_speed_mph: finiteStat(node.top_speed_mph),
    acceleration: finiteStat(node.acceleration),
    handling: finiteStat(node.handling),
    nitro: finiteStat(node.nitro),
  };
  return Object.values(out).some((value) => value != null) ? out : null;
}

/** Installed epic counts from draft text. Blank/invalid is null (unknown), never 0. */
export function draftEpicCounts(draft) {
  return Object.fromEntries(PART_ATTRIBUTES.map((attribute) => {
    const {value, error} = parsePartValue(draft?.values?.[attribute]?.epic);
    return [attribute, error ? null : value];
  }));
}

/**
 * Every draft count as a number, for conflict checks against star caps.
 * Blank/invalid is null (unknown). Nothing is clamped.
 */
export function draftPartsFromValues(draft) {
  return Object.fromEntries(PART_ATTRIBUTES.map((attribute) => [
    attribute,
    Object.fromEntries(PART_KINDS.map((kind) => {
      const {value, error} = parsePartValue(draft?.values?.[attribute]?.[kind]);
      return [kind, error ? null : value];
    })),
  ]));
}

/**
 * Save-confirmation summary of the parts/profile diff plus the owned-star draft.
 * Owned stars are compared with the saved `car.raw.star`.
 */
export function configurationChanges({car, ownedStars, diff}) {
  const before = Number.isInteger(car?.raw?.star) ? car.raw.star : null;
  const stars = {before, after: ownedStars ?? null, changed: before !== (ownedStars ?? null)};
  const rows = diff?.changedRows ?? [];
  const profile = diff?.profile ?? {before: null, after: null, changed: false};
  return {
    stars,
    eip: rows.filter((row) => row.kind === 'epic'),
    regular: rows.filter((row) => row.kind !== 'epic'),
    profile,
    changed: stars.changed || rows.length > 0 || profile.changed,
  };
}

/** True when any parsed observed value differs from the prefill. null ≠ a number. */
export function observationEdited(before, after) {
  return OBSERVATION_FIELDS.some(({key}) => (before?.[key] ?? null) !== (after?.[key] ?? null));
}

/**
 * One row per attribute. `limit === 0` is N/A, `limit == null` is an unknown cap.
 * Slots are installed / missing when the count is known and unknown otherwise.
 */
export function eipAttributeRows(limits, draft) {
  const counts = draftEpicCounts(draft);
  return PART_ATTRIBUTES.map((attribute) => {
    const limit = limits?.[attribute]?.epic ?? null;
    const installed = counts[attribute];
    const text = String(draft?.values?.[attribute]?.epic ?? '');
    const base = {
      attribute,
      label: ATTRIBUTE_LABELS[attribute],
      limit,
      installed,
      text,
      installedMax: installedMaxDisplay(installed, limit),
    };
    if (limit === 0) return {...base, state: 'na', slots: []};
    if (limit == null) return {...base, state: 'unknown_limit', slots: []};
    const slots = Array.from({length: limit}, (_, index) => {
      if (installed == null) return {index: index + 1, status: 'unknown'};
      return {index: index + 1, status: index < installed ? 'installed' : 'missing'};
    });
    return {...base, state: 'applicable', slots};
  });
}

/**
 * `installed/max` display. Unknown is never 0, and a zero cap is N/A.
 * Returns {text, state} with state: 'na' | 'known' | 'unknown_installed' |
 * 'unknown_limit' | 'unknown'.
 */
export function installedMaxDisplay(installed, limit) {
  if (limit === 0) return {text: 'N/A', state: 'na'};
  const installedKnown = knownCount(installed);
  const limitKnown = knownCount(limit);
  const installedText = installedKnown ? String(installed) : 'unknown';
  const limitText = limitKnown ? String(limit) : 'unknown';
  let state = 'known';
  if (!installedKnown && !limitKnown) state = 'unknown';
  else if (!installedKnown) state = 'unknown_installed';
  else if (!limitKnown) state = 'unknown_limit';
  return {text: `${installedText}/${limitText}`, state};
}

/** Overall completion over attributes with a known, positive slot cap. */
export function eipOverall(rows) {
  const applicable = rows.filter((row) => row.state === 'applicable');
  const unknownLimit = rows.filter((row) => row.state === 'unknown_limit').length;
  const unknownInstalled = applicable.filter((row) => row.installed == null).length;
  const available = applicable.reduce((sum, row) => sum + row.limit, 0);
  const installed = applicable.reduce((sum, row) => sum + (row.installed ?? 0), 0);
  const exact = unknownInstalled === 0 && unknownLimit === 0;
  return {
    available,
    installed,
    missing: exact ? available - installed : null,
    exact,
    unknownInstalled,
    unknownLimit,
    noneAvailable: applicable.length === 0 && unknownLimit === 0,
  };
}

export function eipOverallText(overall) {
  if (overall.noneAvailable) return 'No EIP slots available at owned stars (N/A)';
  if (!overall.exact) {
    const bits = [];
    if (overall.unknownInstalled) bits.push(`${overall.unknownInstalled} attribute(s) not recorded`);
    if (overall.unknownLimit) bits.push(`${overall.unknownLimit} slot cap(s) unknown`);
    return `${overall.installed} / ${overall.available} known installed · ${bits.join(' · ')}`;
  }
  return `Total installed ${overall.installed} / ${overall.available} available · missing ${overall.missing}`;
}

/** True only when every regular cap is known and the draft meets it exactly. */
export function regularsCompleteInDraft(limits, draft) {
  return PART_ATTRIBUTES.every((attribute) => REGULAR_KINDS.every((kind) => {
    const limit = limits?.[attribute]?.[kind];
    if (!knownCount(limit)) return false;
    const {value, error} = parsePartValue(draft?.values?.[attribute]?.[kind]);
    return !error && value === limit;
  }));
}

function starProfileStats(reference, star) {
  const profiles = reference?.raw?.star_profiles || reference?.star_profiles || {};
  const profile = profiles[star] || profiles[String(star)] || null;
  return statsOf(profile?.stats);
}

/** Catalog endpoints only. These are reference numbers, never observations. */
export function referenceTargets(car, reference, {selectedProvider = null} = {}) {
  const owned = Number.isInteger(car?.raw?.star) ? car.raw.star : null;
  const maxStars = Number.isInteger(car?.maxStars)
    ? car.maxStars
    : (reference?.max_stars ?? reference?.raw?.max_stars ?? null);
  const goldNode = reference?.max_stats || reference?.raw?.max_stats
    || (Number.isInteger(maxStars) ? starProfileStats(reference, maxStars) : null);
  let currentStar = owned == null ? null : starProfileStats(reference, owned);
  if (currentStar && (selectedProvider === 'asec' || selectedProvider === 'a9garage')) {
    const read = readPublishedEndpointMetrics(reference, {
      endpoint: 'star_profile',
      stars: owned,
      selectedProvider,
    });
    if (read?.ok && read.stats) {
      currentStar = {
        ...currentStar,
        ...Object.fromEntries(
          Object.entries(read.stats).filter(([, value]) => typeof value === 'number' && Number.isFinite(value)),
        ),
      };
    }
  }
  return {
    ownedStars: owned,
    maxStars: Number.isInteger(maxStars) ? maxStars : null,
    currentStar,
    goldMax: statsOf(goldNode),
  };
}

/** reference − observed. Null unless both are known. Labeled "observed gap" in the UI. */
export function observedGap(observed, target, key) {
  const a = finiteStat(observed?.[key]);
  const b = finiteStat(target?.[key]);
  return a == null || b == null ? null : b - a;
}

export function emptyObservationText() {
  return Object.fromEntries(OBSERVATION_FIELDS.map(({key}) => [key, '']));
}

export function observationTextFromDraft(obsDraft) {
  return Object.fromEntries(OBSERVATION_FIELDS.map(({key}) => {
    const value = obsDraft?.[key];
    return [key, value == null ? '' : String(value)];
  }));
}

/** Text → numbers. '' is unknown (null). Mirrors model.validate for recorded stats. */
export function parseObservationText(text) {
  const values = {};
  const errors = {};
  for (const {key, label} of OBSERVATION_FIELDS) {
    const raw = String(text?.[key] ?? '').trim();
    if (raw === '') {
      values[key] = null;
      continue;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0 || (key === 'rank' && !Number.isInteger(n))) {
      errors[key] = key === 'rank' ? 'Whole number > 0' : `${label}: number > 0`;
      values[key] = null;
      continue;
    }
    values[key] = n;
  }
  return {values, errors, ok: Object.keys(errors).length === 0, hasValue: Object.values(values).some((value) => value != null)};
}

const ESTIMATE_REASONS = {
  disabled: 'Estimate is off.',
  evo_oc: 'Withheld: EVO / overclock modifiers are not supported.',
  regular_baseline: 'Withheld: regular upgrades must be complete at owned stars.',
  reference_missing: 'Withheld: reference missing.',
  invalid_stars: 'Withheld: owned stars are outside the catalog range.',
  endpoint_unavailable: 'Withheld: a required reference endpoint is unavailable.',
  calculation_blocked: 'Withheld: catalog calculation is blocked.',
  missing_same_star_no_eip: 'Withheld: no same-star no-EIP endpoint exists below max stars.',
  max_star_zero_eip_slots: 'Withheld: max-star EIP slots are zero, so a per-EIP gain cannot be derived.',
  star_mismatch: 'Withheld: endpoints are from different star levels.',
  vehicle_mismatch: 'Withheld: endpoints are from different vehicles.',
  incompatible_source: 'Withheld: catalog sources or releases disagree.',
  zero_eip_slots: 'Withheld: no EIP slots at owned stars.',
  unknown_eip_slots: 'Withheld: EIP slot caps are unknown.',
  invalid_installed: 'Withheld: an installed count exceeds its slot cap.',
  unknown_installed: 'Withheld: installed EIP counts are not recorded.',
};

export function estimateReasonText(reason) {
  return ESTIMATE_REASONS[reason] ?? `Withheld: ${reason ?? 'not compatible'}.`;
}

function publishedInstalledPackageMetrics(reference, installedProfile, selectedProvider) {
  const maxStars = reference?.max_stars ?? reference?.raw?.max_stars;
  if (Number.isInteger(maxStars) && installedProfile === maxStars) {
    return readGoldMaxReferenceMetrics(reference, {selectedProvider});
  }
  return readPublishedEndpointMetrics(reference, {
    endpoint: 'star_profile',
    stars: installedProfile,
    selectedProvider,
  });
}

/**
 * Per-attribute build presentation.
 *
 * `build` is the player's current build stat. It is only known from a validated
 * effect (`validatedStats[attribute]`) or, when `estimateEnabled === true`, the
 * labeled equal-increment estimate. Otherwise it is `unknown`; catalog endpoints
 * may promote published 0/full-EIP catalog endpoints into the build column when
 * regulars are complete and safety gates pass. `endpoint` / `goldMax` remain
 * labeled full-EIP reference columns. Nothing here touches observations.
 */
export function buildPerformanceRows({
  limits,
  draft,
  car,
  reference,
  estimateEnabled = false,
  modifiers,
  validatedStats,
  rankReference,
  installedBuild = null,
  workspaceEndpointPref = null,
} = {}) {
  const rows = eipAttributeRows(limits, draft);
  const selectedProvider = resolveEffectiveEndpointProvider(car, workspaceEndpointPref).selectedProvider;
  const targets = referenceTargets(car, reference, {selectedProvider});
  const {ownedStars, maxStars} = targets;
  const atMax = ownedStars != null && ownedStars === maxStars;
  const enabled = estimateEnabled === true;
  const catalogBlocked = !!(reference?.raw?.calculation_blocked || reference?.calculation_blocked);
  const installedProfile = Number.isInteger(installedBuild?.installedProfileForCalc)
    ? installedBuild.installedProfileForCalc
    : null;
  const stockDeclared = installedBuild?.kind === 'stock'
    || installedBuild?.kind === 'stock_declared'
    || installedProfile === 0;
  // Stock reader: publish agreeing stock_stats (metric-scoped under conflicts / calculation_blocked).
  const compatibleStock = stockDeclared
    ? readCompatibleStockStats(reference, {
      ownedStars,
      packageProfile: installedBuild?.packageProfile ?? 0,
      parts: car?.parts,
      selectedProvider,
    })
    : null;
  const publishedPackage = installedBuild?.kind === 'package_fill' && Number.isInteger(installedProfile)
    ? publishedInstalledPackageMetrics(reference, installedProfile, selectedProvider)
    : null;
  const stockStatsOk = compatibleStock?.ok === true ? compatibleStock.stats : null;
  // Configured-performance baseline may be a lower installed package than owned stars.
  const estimateStars = installedProfile != null && installedProfile > 0
    ? installedProfile
    : ownedStars;
  const estimate = estimateCustomBuildStats({
    reference,
    ownedStars: estimateStars,
    installedEpics: draftEpicCounts(draft),
    enabled,
    modifiers,
    packageProfile: installedBuild?.packageProfile ?? null,
    selectedProvider,
  });
  // Prefer A9Garage/ASEC may resolve owned-star metric conflicts even when the
  // merged catalog is calculation_blocked. Only suppress estimate UI when the
  // estimate itself remains withheld.
  const blocked = catalogBlocked && !estimate.ok;

  return rows.map((row) => {
    const key = STAT_KEY_BY_ATTRIBUTE[row.attribute];
    const endpointValue = finiteStat(targets.currentStar?.[key]);
    const endpoint = {
      value: endpointValue,
      label: ownedStars == null
        ? 'Full-EIP endpoint'
        : `Full-EIP endpoint at ${ownedStars}★${atMax ? ' (gold max)' : ''}`,
      isCurrentBuild: false,
    };
    // At max stars the owned-star endpoint is the gold-max endpoint; show one.
    const goldMax = atMax ? null : {
      value: finiteStat(targets.goldMax?.[key]),
      label: maxStars == null ? 'Gold-max full-EIP endpoint' : `Gold-max full-EIP endpoint at ${maxStars}★`,
      isCurrentBuild: false,
    };

    let build = {state: 'unknown', value: null, label: 'Unknown'};
    let perEip = {state: 'unknown', value: null, label: null};
    let missingGain = null;
    if (stockStatsOk) {
      const stockValue = finiteStat(stockStatsOk[key]);
      if (stockValue != null) {
        build = {
          state: 'endpoint',
          value: stockValue,
          label: 'Configured build (= compatible stock)',
        };
      } else if (compatibleStock?.withheld?.[key]) {
        build = {
          state: 'unknown',
          value: null,
          label: 'Withheld: stock metric conflict',
        };
      }
    } else if (publishedPackage) {
      const packageValue = finiteStat(publishedPackage.stats?.[key]);
      if (packageValue != null) {
        const atGold = Number.isInteger(maxStars) && installedProfile === maxStars;
        build = {
          state: 'endpoint',
          value: packageValue,
          label: atGold
            ? 'Configured build (= published gold-max)'
            : `Configured build (= published ${installedProfile}★ package)`,
        };
      }
    }
    const profileStar = installedProfile != null ? installedProfile : ownedStars;
    const profile = Number.isInteger(profileStar)
      ? (reference?.raw?.star_profiles?.[profileStar]
        || reference?.raw?.star_profiles?.[String(profileStar)]
        || reference?.star_profiles?.[profileStar]
        || reference?.star_profiles?.[String(profileStar)]
        || null)
      : null;
    const installedPackageStats = installedProfile != null
      ? statsOf(profile?.stats)
      : null;
    const configuredEndpointValue = installedProfile != null && installedProfile !== ownedStars
      ? finiteStat(installedPackageStats?.[key])
      : endpointValue;
    const noEipNode = isObject(profile?.no_eip_stats)
      ? profile.no_eip_stats
      : (atMax && installedProfile == null ? (reference?.raw?.no_eip_stats || reference?.no_eip_stats) : null);
    const noEipEndpoint = finiteStat(noEipNode?.[key]);
    const validated = finiteStat(validatedStats?.[row.attribute]);
    const estimated = estimate.ok ? estimate.attributes[row.attribute] : null;
    // Zero EIP slots: EIP applicability is N/A; vehicle performance is independent.
    if (row.state === 'na') {
      perEip = {state: 'na', value: null, label: null};
      // EIP-specific missing gain does not apply when the attribute has no EIP slots.
      missingGain = null;
    }
    if (validated != null) {
      build = {state: 'validated', value: validated, label: 'Configured build (observed/validated)'};
      if (row.state !== 'na' && endpointValue != null) missingGain = endpointValue - validated;
    } else if (
      build.state === 'unknown'
      && !blocked
      && !stockStatsOk
      && modifiers?.regularsComplete === true
      && row.state === 'applicable'
      && knownCount(row.installed)
      && knownCount(row.limit)
      && row.limit > 0
      && !(modifiers?.evo === true || modifiers?.oc === true || modifiers?.overclock === true)
    ) {
      if (row.installed === row.limit && configuredEndpointValue != null) {
        const fullNodes = [profile, profile?.stats, installedPackageStats || targets.currentStar].filter(isObject);
        if (!endpointGate(fullNodes)) {
          build = {
            state: 'endpoint',
            value: configuredEndpointValue,
            label: installedProfile != null && installedProfile !== ownedStars
              ? `Configured build (= published ${installedProfile}★ package)`
              : 'Configured build (= published full-EIP)',
          };
          missingGain = endpointValue != null ? endpointValue - configuredEndpointValue : null;
        }
      } else if (row.installed === 0) {
        if (noEipEndpoint != null && !endpointGate([noEipNode].filter(isObject))) {
          build = {
            state: 'endpoint',
            value: noEipEndpoint,
            label: 'Configured build (= published no-EIP)',
          };
          if (endpointValue != null) missingGain = endpointValue - noEipEndpoint;
        }
      }
    }
    // Zero-slot exact values still arrive through the estimate engine (`exact: true`) so
    // Collection/Compare keep reference_endpoint precedence when estimates are off.
    if (!blocked && !stockStatsOk && !publishedPackage && build.state === 'unknown' && estimated?.exact === true && row.state === 'na') {
      build = {
        state: 'endpoint',
        value: estimated.estimatedStat,
        label: 'Configured build (= published full-EIP)',
      };
    } else if (!blocked && !stockStatsOk && !publishedPackage && build.state === 'unknown' && row.state !== 'na' && estimated && estimated.exact !== true) {
      build = {
        state: 'estimate',
        value: estimated.estimatedStat,
        label: 'Estimated intermediate (planning)',
      };
      perEip = {state: 'estimate', value: estimated.estimatedPerEip, label: estimate.label};
      missingGain = estimated.estimatedMissingGain;
    }

    const rankMap = rankReference
      ?? reference?.raw?.rank_reference
      ?? reference?.rank_reference
      ?? null;
    const attributeReason = estimate.attributeReasons?.[row.attribute] ?? null;
    return {
      attribute: row.attribute,
      label: row.label,
      installedMax: row.installedMax,
      missing: row.state === 'applicable' && row.installed != null ? Math.max(row.limit - row.installed, 0) : null,
      build,
      endpoint,
      goldMax,
      noEipEndpoint,
      missingGain,
      perEip,
      rankReference: rankReferenceDisplay(rankMap, row.attribute, row.limit),
      estimateReason: enabled
        ? (attributeReason ?? (!estimate.ok ? estimate.reason : null))
        : null,
    };
  });
}

export function buildStatText(build, key = null) {
  switch (build.state) {
    case 'na': return 'N/A';
    case 'unknown': return 'Unknown';
    case 'validated':
    case 'endpoint':
    case 'estimate': {
      if (key) {
        const formatted = formatStat(key, build.value, {unit: false});
        if (formatted != null) return formatted;
      }
      // Digits only — estimate marker is adjacent UI, never embedded.
      if (typeof build.value === 'number' && Number.isFinite(build.value)) {
        return String(Math.round(build.value * 100) / 100);
      }
      return String(build.value);
    }
    default: {
      const unreachable = /** @type {never} */ (build.state);
      throw new Error(`Unhandled build stat state: ${unreachable}`);
    }
  }
}

const RANK_PROVENANCE_LABELS = {
  source_reported: 'Source-reported rank · unvalidated',
  endpoint_reconciled: 'Endpoint-reconciled rank · unvalidated',
  independently_validated: 'Independently validated rank',
};

/**
 * Informational per-EIP rank from an injected `rank_reference` map. Never
 * computes a rank. Zero-slot (N/A), malformed, and unrecognized-provenance
 * entries return null.
 */
export function rankReferenceDisplay(rankReference, attribute, limit) {
  if (limit === 0) return null;
  const entry = rankReference?.[attribute]?.epic;
  if (!entry || !Number.isInteger(entry.value)) return null;
  switch (entry.provenance) {
    case 'source_reported':
    case 'endpoint_reconciled':
      return {
        value: entry.value,
        provenance: entry.provenance,
        label: RANK_PROVENANCE_LABELS[entry.provenance],
        validated: false,
      };
    case 'independently_validated':
      // Independently validated provenance alone is insufficient — require the gate flag.
      if (entry.rank_validated !== true) return null;
      return {
        value: entry.value,
        provenance: entry.provenance,
        label: RANK_PROVENANCE_LABELS[entry.provenance],
        validated: true,
      };
    default:
      // Runtime data may carry a provenance this build does not know; show nothing.
      return null;
  }
}

/**
 * Live summary for Calculated mode. Uses existing rank + cost engines only.
 */
export function buildCalculatorSummary({referenceRank, remaining, overall} = {}) {
  const rank = referenceRank?.status === 'calculated' ? referenceRank : null;
  const relativeEipAvailable = referenceRank?.relative_eip_available === true
    || (referenceRank?.per_eip != null && referenceRank?.remaining_rank != null);
  const remainingEipRank = Number.isInteger(referenceRank?.remaining_eip_rank)
    ? referenceRank.remaining_eip_rank
    : (relativeEipAvailable && referenceRank?.remaining_rank
      ? Object.values(referenceRank.remaining_rank).reduce((sum, value) => sum + (Number.isInteger(value) ? value : 0), 0)
      : null);
  return Object.freeze({
    rank: rank?.predicted_rank ?? null,
    targetRank: (rank ?? referenceRank)?.target_rank ?? null,
    remainingRankGain: rank?.remaining_rank_gain ?? null,
    remainingEipRank,
    relativeEipAvailable,
    missingEips: overall?.missing ?? remaining?.eip?.missing ?? null,
    remainingCredits: remaining?.complete ? remaining.credits : null,
    remainingCreditsKnown: remaining?.complete === true,
    provenanceLabel: (rank ?? (relativeEipAvailable ? referenceRank : null))?.label ?? null,
    disclosure: (rank ?? (relativeEipAvailable ? referenceRank : null))?.disclosure ?? null,
    model: (rank ?? (relativeEipAvailable ? referenceRank : null))?.provenance?.model ?? null,
    withheld: referenceRank?.status === 'withheld',
    withholdReasons: referenceRank?.status === 'withheld' ? referenceRank.reasons : [],
    rankValidated: false,
    providerSelection: referenceRank?.providerSelection ?? null,
    endpointDisagreement: referenceRank?.endpointDisagreement ?? null,
  });
}

/**
 * One row per attribute for the unified calculator. Presentation assembly only.
 */
export function assembleAttributeCalculatorRows({
  eipRows,
  performanceRows,
  referenceRank,
  parts,
  reference,
  ownedStars,
} = {}) {
  const perfBy = Object.fromEntries((performanceRows || []).map((row) => [row.attribute, row]));
  const costOptions = {target: 'current_stars', ownedStars};
  return (eipRows || []).map((eip) => {
    const perf = perfBy[eip.attribute] || null;
    const zeroSlot = eip?.state === 'na' || eip?.available === 0 || eip?.limit === 0;
    const hasRankStrip = !zeroSlot && (
      referenceRank?.status === 'calculated'
      || referenceRank?.relative_eip_available === true
      || referenceRank?.installed_rank != null
    );
    const installedRank = hasRankStrip
      ? referenceRank.installed_rank?.[eip.attribute]
      : null;
    const perEip = hasRankStrip && referenceRank.per_eip?.[eip.attribute]
      ? referenceRank.per_eip[eip.attribute]
      : (!zeroSlot && perf?.rankReference
        ? {value: perf.rankReference.value, label: perf.rankReference.label}
        : null);
    const remainingCost = parts && reference
      ? attributeEpicRemainingCredits(parts, reference, eip.attribute, costOptions)
      : null;
    const statPerEip = !zeroSlot && perf?.perEip?.state === 'estimate' && typeof perf.perEip.value === 'number'
      ? perf.perEip
      : null;
    return Object.freeze({
      attribute: eip.attribute,
      label: eip.label,
      eip,
      build: perf?.build ?? {state: 'unknown', value: null, label: 'Unknown'},
      targetStat: perf?.endpoint?.value ?? null,
      targetLabel: perf?.endpoint?.label ?? 'Full-EIP endpoint',
      noEipEndpoint: perf?.noEipEndpoint ?? null,
      remainingStatGain: perf?.missingGain ?? null,
      estimatedStatPerEip: statPerEip?.value ?? null,
      estimatedStatPerEipLabel: statPerEip?.label ?? null,
      rankPerEip: perEip?.value ?? null,
      rankPerEipLabel: perEip?.label ?? null,
      installedRankContribution: installedRank?.epic_installed_rank ?? null,
      remainingRankContribution: installedRank?.epic_remaining_rank ?? null,
      remainingEipCredits: remainingCost,
      estimateReason: perf?.estimateReason ?? null,
    });
  });
}

export function draftRemainingCost(parts, reference, ownedStars) {
  if (!parts || !reference || !Number.isInteger(ownedStars)) return null;
  return customBuildRemaining(parts, reference, {target: 'current_stars', ownedStars});
}
