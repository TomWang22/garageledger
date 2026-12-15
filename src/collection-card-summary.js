/**
 * Priority E — Collection card headline: effective rank, owned-star target and
 * completion tone. Completion comes only from installed-build package evidence
 * (resolveConfigurationCompletion) — never rounded stat equality, owned stars
 * alone, or historical rank.
 */
import {formatRank, formatStatDelta} from './asphalt-format.js';
import {resolvePerformanceProgress} from './performance-progress.js';
import {evoActiveOnCar} from './saved-build-resolution.js';
import {statRows} from './stat-display.js';

export const COMPLETION_TONES = Object.freeze(['gold', 'blue', 'green', 'amber', 'slate', 'unknown']);

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function rankText(value) {
  return finite(value) ? formatRank(Math.round(value)) : null;
}

/**
 * Semantic completion tone + visible label. Independent of D/C/B/A/S class colors.
 * EVO Tuned is never a tone here; it is an additive indicator on top of this.
 */
export function resolveCompletionTone(completion, {owned = null, maxStars = null} = {}) {
  const atMax = Number.isInteger(owned) && Number.isInteger(maxStars) && owned === maxStars;
  const stars = completion?.packageStars;
  const kind = completion?.kind;
  switch (kind) {
    case 'gold_max':
      return {tone: 'gold', label: 'Gold-max complete'};
    case 'fully_upgraded_current':
      return {tone: 'green', label: `Complete at ${stars}★`};
    case 'upgraded_through':
      return atMax
        ? {tone: 'blue', label: `Max stars · upgraded through ${stars}★`}
        : {tone: 'amber', label: `Partial · upgraded through ${stars}★`};
    case 'regulars_no_eip':
      return atMax
        ? {tone: 'blue', label: 'Max stars · EIPs not installed'}
        : {tone: 'amber', label: 'Partial · EIPs not installed'};
    case 'package_fill':
      return atMax
        ? {tone: 'blue', label: 'Max stars · upgrades incomplete'}
        : {tone: 'amber', label: 'Partial upgrades'};
    case 'custom':
      return atMax
        ? {tone: 'blue', label: 'Max stars · custom upgrades'}
        : {tone: 'amber', label: 'Partial · custom upgrades'};
    case 'stock':
      return atMax
        ? {tone: 'blue', label: 'Max stars · stock upgrades'}
        : {tone: 'slate', label: 'Stock'};
    case 'historical':
      return {tone: 'unknown', label: completion.label};
    case 'evo_tuned':
    case 'unknown':
      return {tone: 'unknown', label: 'Configuration unknown'};
    default:
      return {tone: 'unknown', label: 'Configuration unknown'};
  }
}

function remainingText(remaining, stars) {
  if (!finite(remaining)) return null;
  const at = Number.isInteger(stars) ? ` ${stars}★` : '';
  const n = Math.round(remaining);
  if (n > 0) return `${formatRank(n)} to full${at}`;
  if (n < 0) return `${formatRank(-n)} above full${at}`;
  return `No rank remaining at full${at}`;
}

/**
 * Card headline plan. Standard: effective rank vs current-owned-star full rank
 * (never the ultimate max-star profile for below-max cars). EVO Tuned: effective
 * tuned rank vs the original standard gold-max rank (a baseline, not an EVO ceiling).
 *
 * @param {{car: object, resolution?: object|null, reference?: object|null,
 *   garageRank?: object|null, comparison?: object|null}} args
 *   `comparison` is the resolveEvoGoldMaxDeltaPresentation result for EVO cars.
 */
export function resolveCardHeadline({
  car,
  resolution = null,
  reference = null,
  garageRank = null,
  comparison = null,
  workspaceEndpointPref = null,
} = {}) {
  const progress = resolvePerformanceProgress({
    resolution,
    car,
    reference,
    garageRank,
    evoActive: false,
    workspaceEndpointPref,
  });
  const tone = resolveCompletionTone(progress.completion, {
    owned: progress.targetOwnedStars,
    maxStars: progress.maxStars,
  });
  const rankRow = statRows(resolution, {garageRank}).find((row) => row.key === 'rank');
  const base = {
    rank: rankRow.value,
    rankDisplay: rankRow.display,
    provenance: progress.metrics.rank.provenance || rankRow.provenance || null,
    provenanceNote: rankRow.provenanceNote,
    completion: progress.completion,
    tone,
    progress,
    providerSelection: progress.providerSelection ?? null,
  };

  if (evoActiveOnCar(car)) {
    const evoRank = comparison && !comparison.withheld
      ? comparison.rows?.find((row) => row.key === 'rank')
      : null;
    const goldMaxRank = finite(evoRank?.goldMax) ? evoRank.goldMax : null;
    const delta = finite(base.rank) && goldMaxRank != null ? base.rank - goldMaxRank : null;
    let goldMaxState = 'unavailable';
    if (comparison?.withheld) goldMaxState = 'withheld';
    else if (goldMaxRank != null) goldMaxState = 'available';
    return Object.freeze({
      ...base,
      mode: 'evo',
      label: 'Tuned rank',
      goldMaxRank,
      goldMaxDisplay: rankText(goldMaxRank),
      goldMaxDelta: formatStatDelta('rank', delta),
      goldMaxState,
    });
  }

  const target = progress.metrics.rank.target;
  const targetStars = progress.targetOwnedStars;
  const remaining = progress.metrics.rank.remaining;
  return Object.freeze({
    ...base,
    mode: 'standard',
    label: 'Rank',
    targetRank: finite(target) ? target : null,
    targetDisplay: rankText(target),
    targetStars: Number.isInteger(targetStars) ? targetStars : null,
    remaining: finite(remaining) ? remaining : null,
    remainingText: remainingText(remaining, targetStars),
  });
}
