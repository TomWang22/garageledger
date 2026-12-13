/**
 * Custom Build performance display modes.
 *
 * Catalog policy (merged_strict / asec_only / a9_only) stays separate from the
 * performance source mode. Calculated previews never overwrite imported or
 * manual channels. Manual entry does not require in-game observation.
 * Optional in-game confirmation remains an evidence status, not a mode.
 */
import {replaceOwnershipRaw} from './blueprint-inventory.js';
import {candidateFields} from './display-capture.js';
import {confirmCustomBuild, prefillObservationDraft} from './custom-build-observation.js';

export const PERFORMANCE_MODES = Object.freeze(['calculated', 'imported', 'manual']);

const STAT_KEYS = Object.freeze(['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']);

const clone = (value) => JSON.parse(JSON.stringify(value ?? null));

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function positiveRank(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function normalizePerformanceMode(value) {
  switch (value) {
    case 'calculated':
    case 'imported':
    case 'manual':
      return value;
    default:
      return 'calculated';
  }
}

/**
 * Explicit Custom Build performance-source preference.
 * Missing / invalid → null (unset). Never silently treat unset as Calculated.
 * Collection Auto resolution stays independent of this editor preference.
 */
export function readExplicitPerformanceSource(car) {
  const raw = car?.raw?.performance_source;
  switch (raw) {
    case 'calculated':
    case 'imported':
    case 'manual':
      return raw;
    default:
      return null;
  }
}

export function hasExplicitPerformanceSource(car) {
  return readExplicitPerformanceSource(car) != null;
}

/**
 * Editor open state for performance source.
 * needsChooser when no vehicle-specific saved selection exists.
 * draftMode is null until the player chooses (or when restoring a saved mode).
 */
export function editorPerformanceSourceState(car) {
  const savedMode = readExplicitPerformanceSource(car);
  if (savedMode == null) {
    return Object.freeze({
      savedMode: null,
      draftMode: null,
      needsChooser: true,
    });
  }
  return Object.freeze({
    savedMode,
    draftMode: savedMode,
    needsChooser: false,
  });
}

/**
 * Persist an explicit performance_source on the car. Does not rewrite imported,
 * manual_performance, observations, or parts. Invalid modes are rejected.
 */
export function writeExplicitPerformanceSource(state, carId, mode) {
  const normalized = mode === 'calculated' || mode === 'imported' || mode === 'manual'
    ? mode
    : null;
  if (normalized == null) throw new Error('Choose Calculated, Imported, or Manual before saving.');
  const car = findCar(state, carId);
  if (!car) throw new Error('Car unavailable');
  const next = clone(state);
  const target = findCar(next, carId);
  replaceOwnershipRaw(target, {
    ...target.raw,
    performance_source: normalized,
  });
  return next;
}

export function emptyManualPerformance() {
  return Object.freeze({
    rank: null,
    top_speed_mph: null,
    acceleration: null,
    handling: null,
    nitro: null,
  });
}

/** Read the user-entered manual performance channel (not observations). */
export function readManualPerformance(car) {
  const stored = car?.raw?.manual_performance;
  if (!isObject(stored)) return emptyManualPerformance();
  return Object.freeze({
    rank: positiveRank(stored.rank),
    top_speed_mph: finiteOrNull(stored.top_speed_mph),
    acceleration: finiteOrNull(stored.acceleration),
    handling: finiteOrNull(stored.handling),
    nitro: finiteOrNull(stored.nitro),
  });
}

export function manualPerformanceHasValues(manual) {
  return STAT_KEYS.some((key) => finiteOrNull(manual?.[key]) != null);
}

function partsStatusOf(car) {
  const parts = car?.parts;
  if (!parts || typeof parts !== 'object' || !Object.keys(parts).length) return 'unknown';
  const metrics = ['top_speed', 'acceleration', 'handling', 'nitro'];
  for (const metric of metrics) {
    const slot = parts[metric];
    if (!slot || typeof slot !== 'object') return 'partial';
    for (const kind of ['stage', 'common', 'rare', 'epic']) {
      if (slot[kind] == null) return 'partial';
    }
  }
  return 'recorded';
}

function evoComponentsStatusOf(car) {
  const ep = car?.evoParts;
  if (!ep || typeof ep !== 'object') return 'unknown';
  const keys = ['engine', 'transmission', 'nitro', 'nitro_gain', 'special_pack', 'drivetrain', 'nitroSys', 'nitroGainSys', 'specialPack'];
  const filled = keys.some((key) => ep[key] != null && String(ep[key]).trim() !== '');
  return filled ? 'recorded' : 'unknown';
}

/**
 * Roster / ownership fields that import may supply. Never fabricates installed
 * regulars, EIPs, or EVO components (A9Garage export does not include them).
 */
export function importedConfigurationSummary(car, catalog = {}) {
  const ref = catalog?.[car?.raw?.carId] ?? null;
  const ownedStars = Number.isInteger(car?.raw?.star) ? car.raw.star : null;
  const maxStars = Number.isInteger(ref?.max_stars) ? ref.max_stars : (Number.isInteger(car?.maxStars) ? car.maxStars : null);
  return Object.freeze({
    ownedStars,
    maxStars,
    upgStar: Number.isInteger(car?.raw?.upgStar) ? car.raw.upgStar : null,
    evoFlag: car?.raw?.evo === true,
    ocFlag: car?.raw?.oc === true,
    partsStatus: partsStatusOf(car),
    evoComponentsStatus: evoComponentsStatusOf(car),
    fabricatesParts: false,
    note: 'A9Garage roster export does not include installed regular upgrades, individual EIP counts, or selected EVO components.',
  });
}

/**
 * For EVO vehicles: keep imported rank distinct from catalog gold-max and from
 * unknown equipped tuning. Does not infer parts from raw.evo.
 */
export function describeImportedEvoContext(car, catalog = {}) {
  const ref = catalog?.[car?.raw?.carId] ?? null;
  const evoCapable = ref?.evo_supported === true;
  const evoUnlocked = car?.raw?.evo === true;
  const importedRank = positiveRank(car?.raw?.manualRank);
  const originalGoldMaxRank = positiveRank(ref?.max_stats?.rank);
  const activeTuning = evoComponentsStatusOf(car) === 'recorded' ? 'recorded' : 'unknown';
  const parts = [`EVO unlocked: ${evoUnlocked ? 'yes' : 'no'}`];
  if (evoCapable) parts.push('catalog-capable');
  if (importedRank != null) parts.push(`imported rank ${importedRank}`);
  if (originalGoldMaxRank != null) parts.push(`original gold-max rank ${originalGoldMaxRank}`);
  parts.push(activeTuning === 'unknown' ? 'unknown active tuning configuration' : 'EVO components recorded');
  return Object.freeze({
    evoCapable,
    evoUnlocked,
    importedRank,
    originalGoldMaxRank,
    activeTuning,
    disclosure: parts.join(' · '),
  });
}

/**
 * Historical imported tracker / manualRank channel. Independent of the draft
 * configuration. Never invents numbers from calculated previews.
 */
export function readImportedPerformance(car, {catalog} = {}) {
  const tracker = candidateFields(car, {catalog});
  const manualRank = positiveRank(car?.raw?.manualRank);
  const stats = {
    rank: positiveRank(tracker?.rank) ?? manualRank,
    top_speed_mph: finiteOrNull(tracker?.top_speed_mph),
    acceleration: finiteOrNull(tracker?.acceleration),
    handling: finiteOrNull(tracker?.handling),
    nitro: finiteOrNull(tracker?.nitro),
  };
  const hasTrackerStats = STAT_KEYS.some((key) => key !== 'rank' && finiteOrNull(tracker?.[key]) != null);
  let source = 'none';
  let sourceLabel = 'No imported performance';
  let capturedAt = null;
  const speedResolution = tracker?.speed_resolution ?? null;
  if (hasTrackerStats || positiveRank(tracker?.rank) != null) {
    source = 'tracker';
    sourceLabel = 'A9Garage card · displayed column';
    capturedAt = tracker?.capturedAt ?? tracker?.captured_at ?? null;
  } else if (manualRank != null) {
    source = 'manualRank';
    sourceLabel = 'Imported rank (manualRank)';
  }
  const config = importedConfigurationSummary(car, catalog);
  const parts = ['Historical import snapshot', sourceLabel];
  if (capturedAt) parts.push(`captured ${capturedAt}`);
  if (source === 'tracker' && manualRank != null) parts.push('rank from manualRank');
  parts.push('not your current installed setup');
  parts.push('independent of draft configuration');
  parts.push(`parts ${config.partsStatus}`);
  if (car?.raw?.evo === true) {
    const evo = describeImportedEvoContext(car, catalog);
    parts.push(evo.disclosure);
  }
  parts.push('catalog reference data is separate and is not personal live performance');
  if (
    speedResolution
    && speedResolution.displayed_label
    && String(speedResolution.displayed_label).toLowerCase().includes('km')
    && speedResolution.numerical_unit === 'mph'
    && !speedResolution.ambiguous
  ) {
    parts.push('speed resolved as mph (card labeled km/h)');
  }
  return Object.freeze({
    ...stats,
    historical: true,
    source,
    sourceLabel,
    capturedAt,
    speedResolution,
    configuration: config,
    disclosure: `${parts.join(' · ')}.`,
    hasValues: STAT_KEYS.some((key) => finiteOrNull(stats[key]) != null),
  });
}

/**
 * Parse manual text fields. Blank stays null (unknown) — never coerced to 0.
 */
export function parseManualPerformanceText(text) {
  const values = emptyManualPerformance();
  const errors = {};
  const mutable = {...values};
  for (const key of STAT_KEYS) {
    const raw = String(text?.[key] ?? '').trim();
    if (raw === '') {
      mutable[key] = null;
      continue;
    }
    const n = Number(raw);
    if (key === 'rank') {
      if (!Number.isInteger(n) || n <= 0) {
        errors[key] = 'Whole number > 0';
        mutable[key] = null;
        continue;
      }
      mutable[key] = n;
      continue;
    }
    if (!Number.isFinite(n) || n <= 0) {
      errors[key] = 'Number > 0';
      mutable[key] = null;
      continue;
    }
    mutable[key] = n;
  }
  return {
    values: Object.freeze(mutable),
    errors,
    ok: Object.keys(errors).length === 0,
    hasValue: STAT_KEYS.some((key) => mutable[key] != null),
  };
}

export function manualPerformanceTextFromValues(values) {
  return Object.fromEntries(STAT_KEYS.map((key) => {
    const value = values?.[key];
    return [key, value == null ? '' : String(value)];
  }));
}

/**
 * What Save configuration persists for each performance mode.
 *
 * - calculated: parts (+ owned stars / profile) only. Preview numbers are not stored.
 * - imported: parts only. Imported channel is never rewritten by this save path.
 * - manual: parts + raw.manual_performance user-entered channel (no observation).
 * - optional in-game confirmation: still parts_and_stats via confirmCustomBuild when
 *   the operator explicitly attests freshness (unchanged PR #48/#52 path).
 */
export function savePersistencePlan(mode, {recordInGameConfirmation = false} = {}) {
  const normalized = normalizePerformanceMode(mode);
  const writesManual = normalized === 'manual';
  if (recordInGameConfirmation) {
    return Object.freeze({
      mode: normalized,
      confirmMode: 'parts_and_stats',
      writesParts: true,
      writesManualPerformance: writesManual,
      writesObservation: true,
      overwritesImported: false,
      overwritesCalculatedIntoStorage: false,
      note: writesManual
        ? 'Parts plus in-game confirmation observation and user-entered manual_performance. Channels stay separate.'
        : 'Parts plus in-game confirmation observation (draft). Calculated preview is not stored.',
    });
  }
  switch (normalized) {
    case 'calculated':
      return Object.freeze({
        mode: 'calculated',
        confirmMode: 'parts_only',
        writesParts: true,
        writesManualPerformance: false,
        writesObservation: false,
        overwritesImported: false,
        overwritesCalculatedIntoStorage: false,
        note: 'Parts only. Calculated rank/stats are preview-only and are not persisted.',
      });
    case 'imported':
      return Object.freeze({
        mode: 'imported',
        confirmMode: 'parts_only',
        writesParts: true,
        writesManualPerformance: false,
        writesObservation: false,
        overwritesImported: false,
        overwritesCalculatedIntoStorage: false,
        note: 'Parts only. Imported tracker/manualRank values are retained unchanged.',
      });
    case 'manual':
      return Object.freeze({
        mode: 'manual',
        confirmMode: 'parts_and_manual',
        writesParts: true,
        writesManualPerformance: true,
        writesObservation: false,
        overwritesImported: false,
        overwritesCalculatedIntoStorage: false,
        note: 'Parts (when changed) plus user-entered manual_performance. No in-game observation declaration required.',
      });
    default: {
      const unreachable = /** @type {never} */ (normalized);
      throw new Error(`Unhandled performance mode: ${unreachable}`);
    }
  }
}

function findCar(state, carId) {
  return state.cars.find((car) => car.raw.carId === carId && car.active) ?? null;
}

/**
 * Persist user-entered manual performance without touching observations or
 * imported manualRank / tracker captures.
 */
export function writeManualPerformance(state, carId, values) {
  const car = findCar(state, carId);
  if (!car) throw new Error('Car unavailable');
  const parsed = isObject(values) && !('ok' in values)
    ? {ok: true, values, hasValue: manualPerformanceHasValues(values)}
    : values;
  if (!parsed?.ok) throw new Error('Fix manual performance fields before saving.');
  const next = clone(state);
  const target = findCar(next, carId);
  const payload = {
    rank: positiveRank(parsed.values.rank),
    top_speed_mph: finiteOrNull(parsed.values.top_speed_mph),
    acceleration: finiteOrNull(parsed.values.acceleration),
    handling: finiteOrNull(parsed.values.handling),
    nitro: finiteOrNull(parsed.values.nitro),
    source: 'user_entered',
    updated_at: new Date().toISOString(),
    // Auto only prefers manual when it matches the saved configuration revision.
    configuration_revision: target.revision,
  };
  replaceOwnershipRaw(target, {
    ...target.raw,
    manual_performance: payload,
  });
  return next;
}

/**
 * Custom Build save for performance modes. Mode switching / Cancel must call
 * nothing here — only explicit Save configuration.
 *
 * When `persistPerformanceSource` is true (default), the active mode is stored
 * as raw.performance_source. Vehicles without a prior selection are not migrated
 * until this save path runs.
 */
function sameManualPayload(stored, values) {
  const current = readManualPerformance({raw: {manual_performance: stored}});
  return STAT_KEYS.every((key) => (current[key] ?? null) === (values?.[key] ?? null));
}

export function confirmCustomBuildWithPerformance({
  state,
  carId,
  partsDraft,
  observationDraft,
  performanceMode,
  manualValues,
  recordInGameConfirmation = false,
  persistPerformanceSource = true,
  writeManualPerformanceIfUnchanged = true,
}) {
  const explicitMode = performanceMode === 'calculated'
    || performanceMode === 'imported'
    || performanceMode === 'manual'
    ? performanceMode
    : null;
  if (persistPerformanceSource && explicitMode == null) {
    throw new Error('Choose Calculated, Imported, or Manual before saving.');
  }
  const plan = savePersistencePlan(explicitMode ?? performanceMode, {recordInGameConfirmation});
  let next = state;
  if (plan.confirmMode === 'parts_and_stats') {
    next = confirmCustomBuild({
      state,
      carId,
      partsDraft,
      observationDraft,
      mode: 'parts_and_stats',
    });
  } else {
    try {
      next = confirmCustomBuild({
        state,
        carId,
        partsDraft,
        observationDraft,
        mode: 'parts_only',
      });
    } catch (error) {
      // Manual-only / source-only saves: parts_only refuses unchanged parts.
      const allowEmpty = plan.writesManualPerformance
        || (persistPerformanceSource && explicitMode != null);
      if (!(allowEmpty && error?.message === 'No configuration changes to record')) {
        throw error;
      }
      next = state;
    }
  }
  if (plan.writesManualPerformance) {
    const car = findCar(next, carId);
    const unchanged = sameManualPayload(car?.raw?.manual_performance, manualValues?.values ?? manualValues);
    if (writeManualPerformanceIfUnchanged || !unchanged) {
      next = writeManualPerformance(next, carId, manualValues);
    }
  }
  if (persistPerformanceSource) {
    next = writeExplicitPerformanceSource(next, carId, explicitMode);
  }
  return next;
}

/** Display bundle for the active mode. Never mutates storage. */
export function performanceDisplayForMode(mode, {
  car,
  catalog,
  calculatedStats = null,
  calculatedRank = null,
  calculatedDisclosure = null,
} = {}) {
  const normalized = normalizePerformanceMode(mode);
  switch (normalized) {
    case 'calculated':
      return Object.freeze({
        mode: 'calculated',
        label: 'Calculated',
        stats: calculatedStats,
        rank: calculatedRank,
        disclosure: calculatedDisclosure
          || 'Derived from the selected upgrade configuration and catalog references. Not independently verified.',
        editable: false,
        channel: 'preview',
      });
    case 'imported': {
      const imported = readImportedPerformance(car, {catalog});
      return Object.freeze({
        mode: 'imported',
        label: 'Imported',
        stats: {
          rank: imported.rank,
          top_speed_mph: imported.top_speed_mph,
          acceleration: imported.acceleration,
          handling: imported.handling,
          nitro: imported.nitro,
        },
        rank: imported.rank,
        disclosure: imported.disclosure
          || `${imported.sourceLabel}${imported.capturedAt ? ` · captured ${imported.capturedAt}` : ''}. Retained independently of configuration changes.`,
        editable: false,
        channel: 'imported',
        source: imported.source,
        capturedAt: imported.capturedAt,
        speedResolution: imported.speedResolution,
      });
    }
    case 'manual': {
      const manual = readManualPerformance(car);
      return Object.freeze({
        mode: 'manual',
        label: 'Manual',
        stats: {...manual},
        rank: manual.rank,
        disclosure: 'Numbers you type. Saving stores them without an in-game check. Optional in-game verification stays under Advanced.',
        editable: true,
        channel: 'manual_performance',
      });
    }
    default: {
      const unreachable = /** @type {never} */ (normalized);
      throw new Error(`Unhandled performance mode: ${unreachable}`);
    }
  }
}

/** Prefill helper for manual text editors from saved manual channel or blank. */
export function initialManualText(car) {
  return manualPerformanceTextFromValues(readManualPerformance(car));
}

/** Re-export observation prefill for imported/current display without coupling UI imports. */
export {prefillObservationDraft};
