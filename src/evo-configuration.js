/**
 * Personal EVO configuration model (Stage B).
 *
 * Distinguishes catalog capability, historical raw.evo, unlock, ownership,
 * equipped components, active Standard vs EVO, unknown/incomplete, and
 * explicit EVO reference selection. Does not mutate workspaces or wire UI.
 *
 * Stable component ids are scoped to a compatible reference bundle:
 *   {provider, category, id} with key `${provider}:${category}:${id}`
 *
 * Stock ≠ unknown. Unknown ownership ≠ unowned. Legacy flags never infer
 * ownership or equipped selections. Gold-max standard parts are never
 * auto-installed here.
 */

import {
  EVO_SOURCE_CATEGORIES,
  EVO_REFERENCE_SCHEMA_VERSION,
} from './evo-reference.js';
import {hasOperatorConfirmedA9Only} from './evo-a9-only-confirmation.js';
import {goldMaxExpectedPackage} from './gold-max-config.js';

export {hasOperatorConfirmedA9Only};

export const EVO_CONFIGURATION_SCHEMA_VERSION = 'garageledger-evo-configuration-1';

export const EVO_UNLOCK_STATES = Object.freeze(['unknown', 'locked', 'unlocked']);
export const EVO_OWNERSHIP_STATES = Object.freeze(['owned', 'unowned', 'unknown']);
export const EVO_ACTIVE_MODES = Object.freeze(['standard', 'evo']);

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Scoped component identity within one provider bundle. */
export function scopedComponentId(provider, category, id) {
  if (typeof provider !== 'string' || !provider) throw new Error('provider required');
  if (!EVO_SOURCE_CATEGORIES.includes(category)) throw new Error(`invalid category: ${category}`);
  if (typeof id !== 'string' || !id) throw new Error('component id required');
  return Object.freeze({
    provider,
    category,
    id,
    key: `${provider}:${category}:${id}`,
  });
}

export function parseScopedComponentKey(key) {
  if (typeof key !== 'string') return null;
  const parts = key.split(':');
  if (parts.length < 3) return null;
  const provider = parts[0];
  const category = parts[1];
  const id = parts.slice(2).join(':');
  if (!EVO_SOURCE_CATEGORIES.includes(category) || !id) return null;
  return scopedComponentId(provider, category, id);
}

export function emptyOwnershipMap(provider = null) {
  return Object.fromEntries(
    EVO_SOURCE_CATEGORIES.map((category) => [category, {}]),
  );
}

export function emptyEquippedMap() {
  return Object.fromEntries(EVO_SOURCE_CATEGORIES.map((category) => [category, null]));
}

/**
 * Create a blank personal EVO configuration. Historical raw.evo / evoParts /
 * evo_supported are recorded as evidence only — never as equipped inference.
 */
export function createEvoConfiguration({
  carId,
  catalogCapability = null,
  historicalRawEvo = null,
  legacyEvoParts = null,
  evoSupported = null,
  unlock = 'unknown',
  activeMode = 'standard',
  referenceSelection = null,
} = {}) {
  if (typeof carId !== 'string' || !carId) throw new Error('carId required');
  if (!EVO_UNLOCK_STATES.includes(unlock)) throw new Error(`invalid unlock: ${unlock}`);
  if (!EVO_ACTIVE_MODES.includes(activeMode)) throw new Error(`invalid activeMode: ${activeMode}`);

  return {
    schema: EVO_CONFIGURATION_SCHEMA_VERSION,
    car_id: carId,
    catalog_capability: catalogCapability === true ? true : catalogCapability === false ? false : null,
    historical_raw_evo: historicalRawEvo === true || historicalRawEvo === 'true'
      ? true
      : historicalRawEvo === false || historicalRawEvo === 'false'
        ? false
        : historicalRawEvo == null ? null : Boolean(historicalRawEvo),
    legacy: {
      evo_supported: evoSupported === true ? true : evoSupported === false ? false : null,
      evoParts: object(legacyEvoParts) ? clone(legacyEvoParts) : {},
      note: 'historical only; never infers ownership or equipped components',
    },
    unlock,
    ownership: emptyOwnershipMap(),
    equipped: emptyEquippedMap(),
    active_mode: activeMode,
    reference_selection: referenceSelection,
    eligibility: null,
    standard_gold_max: null,
    incomplete: true,
    inference_policy: Object.freeze({
      do_not_infer_from_raw_evo: true,
      do_not_infer_from_legacy_evoParts: true,
      do_not_infer_from_free_text: true,
      do_not_auto_install_gold_max: true,
      stock_distinct_from_unknown: true,
      unknown_ownership_distinct_from_unowned: true,
    }),
  };
}

/**
 * Derive configuration scaffolding from a personal car row without mutating it
 * and without inferring equipped/owned parts from raw.evo.
 */
export function deriveEvoConfigurationFromCar(car, {
  catalogCapability = null,
  evoSupported = null,
} = {}) {
  return createEvoConfiguration({
    carId: car?.raw?.carId ?? car?.car_id ?? null,
    catalogCapability,
    historicalRawEvo: car?.raw?.evo ?? null,
    legacyEvoParts: car?.evoParts ?? car?.evo_parts ?? {},
    evoSupported,
    unlock: 'unknown',
    activeMode: 'standard',
  });
}

export function setOwnership(config, category, componentId, state) {
  if (!EVO_SOURCE_CATEGORIES.includes(category)) throw new Error(`invalid category: ${category}`);
  if (!EVO_OWNERSHIP_STATES.includes(state)) throw new Error(`invalid ownership: ${state}`);
  if (typeof componentId !== 'string' || !componentId) throw new Error('componentId required');
  const next = clone(config);
  next.ownership[category] = {...(next.ownership[category] ?? {}), [componentId]: state};
  next.incomplete = isEvoConfigurationIncomplete(next);
  return next;
}

/**
 * Equip a component id for a category. Pass null to mark the slot unknown
 * (distinct from selecting the stock component id).
 */
export function setEquipped(config, category, componentId) {
  if (!EVO_SOURCE_CATEGORIES.includes(category)) throw new Error(`invalid category: ${category}`);
  if (componentId != null && (typeof componentId !== 'string' || !componentId)) {
    throw new Error('componentId must be string or null');
  }
  const next = clone(config);
  next.equipped[category] = componentId;
  next.incomplete = isEvoConfigurationIncomplete(next);
  return next;
}

export function setActiveMode(config, mode) {
  if (!EVO_ACTIVE_MODES.includes(mode)) throw new Error(`invalid activeMode: ${mode}`);
  const next = clone(config);
  next.active_mode = mode;
  next.incomplete = isEvoConfigurationIncomplete(next);
  return next;
}

/**
 * Record an explicit operator confirmation that this car may use its retained
 * A9Garage catalog without an ASEC counterpart. Does not change ownership,
 * equipped components, unlock, active mode, or performance source.
 * Call only from an explicit UI confirm — never from raw.evo.
 */
/**
 * Explicit operator record that the published max-star package is the standard
 * gold-max completion. Distinct from detailed part counts, eligibility, unlock,
 * and equipped components. Does not store a reconstructed slot list.
 */
export function recordExplicitStandardGoldMax(config, {
  confirmedAt = new Date().toISOString(),
  maxStars,
  packageSource,
  costConflict = false,
} = {}) {
  if (!config || config.schema !== EVO_CONFIGURATION_SCHEMA_VERSION) {
    throw new Error('evo configuration required');
  }
  if (!Number.isInteger(maxStars) || maxStars < 1) throw new Error('maxStars required');
  if (packageSource !== 'upgrade_costs' && packageSource !== 'star_profile') {
    throw new Error('package source required');
  }
  if (typeof confirmedAt !== 'string' || !confirmedAt) throw new Error('confirmedAt required');
  const next = clone(config);
  next.standard_gold_max = {
    explicit_complete: true,
    confirmed_at: confirmedAt,
    max_stars: maxStars,
    package_source: packageSource,
    cost_conflict: costConflict === true,
  };
  return next;
}

export function hasExplicitStandardGoldMax(config) {
  const record = config?.standard_gold_max;
  if (!record || record.explicit_complete !== true) return false;
  if (!Number.isInteger(record.max_stars) || record.max_stars < 1) return false;
  if (record.package_source !== 'upgrade_costs' && record.package_source !== 'star_profile') return false;
  if (typeof record.confirmed_at !== 'string' || record.confirmed_at.length === 0) return false;
  if (typeof record.cost_conflict !== 'boolean') return false;
  return true;
}

/**
 * Explicit package confirmation stands without reconstructed counts when parts
 * are unknown. Known installed counts that contradict the published package
 * invalidate it (e.g. EIP lowered after confirm).
 */
export function explicitStandardGoldMaxApplies(config, parts, reference) {
  if (!hasExplicitStandardGoldMax(config)) return false;
  const expected = goldMaxExpectedPackage(reference)?.parts ?? null;
  if (!expected) return false;
  if (!parts || typeof parts !== 'object' || Object.keys(parts).length === 0) return true;
  const metrics = Object.keys(expected);
  for (const metric of metrics) {
    const row = parts[metric];
    if (!row || typeof row !== 'object') continue;
    for (const kind of Object.keys(expected[metric] || {})) {
      const value = row[kind];
      if (value == null) continue;
      if (!Number.isInteger(value) || value !== expected[metric][kind]) return false;
    }
  }
  return true;
}

export function clearExplicitStandardGoldMax(config) {
  if (!config || config.schema !== EVO_CONFIGURATION_SCHEMA_VERSION) {
    throw new Error('evo configuration required');
  }
  const next = clone(config);
  next.standard_gold_max = null;
  return next;
}

export function confirmA9OnlyEligibility(config, {
  confirmedAt = new Date().toISOString(),
  confirmedProviderScope = 'a9garage',
} = {}) {
  if (confirmedProviderScope !== 'a9garage') {
    throw new Error('confirmed provider scope must be a9garage');
  }
  if (typeof confirmedAt !== 'string' || !confirmedAt) throw new Error('confirmedAt required');
  if (!config || config.schema !== EVO_CONFIGURATION_SCHEMA_VERSION) {
    throw new Error('evo configuration required');
  }
  const next = clone(config);
  next.eligibility = {
    operator_confirmed_a9_only: true,
    confirmed_at: confirmedAt,
    confirmed_provider_scope: 'a9garage',
  };
  return next;
}

export function setReferenceSelection(config, selection) {
  const next = clone(config);
  next.reference_selection = selection == null ? null : clone(selection);
  next.incomplete = isEvoConfigurationIncomplete(next);
  return next;
}

export function setUnlock(config, unlock) {
  if (!EVO_UNLOCK_STATES.includes(unlock)) throw new Error(`invalid unlock: ${unlock}`);
  const next = clone(config);
  next.unlock = unlock;
  next.incomplete = isEvoConfigurationIncomplete(next);
  return next;
}

/** Stock selection uses the catalog stock id; unknown uses null. */
export function isStockSelection(componentId, stockId) {
  return typeof componentId === 'string' && componentId.length > 0 && componentId === stockId;
}

export function isUnknownSelection(componentId) {
  return componentId == null || componentId === '';
}

export function ownershipState(config, category, componentId) {
  const value = config?.ownership?.[category]?.[componentId];
  if (value == null) return 'unknown';
  return EVO_OWNERSHIP_STATES.includes(value) ? value : 'unknown';
}

export function isEvoConfigurationIncomplete(config) {
  if (!config || config.schema !== EVO_CONFIGURATION_SCHEMA_VERSION) return true;
  if (config.active_mode === 'standard') return false;
  if (!config.reference_selection?.provider) return true;
  for (const category of EVO_SOURCE_CATEGORIES) {
    if (isUnknownSelection(config.equipped?.[category])) return true;
  }
  return false;
}

/**
 * Equipped map for the evaluator: only string ids. Unknown slots are omitted
 * so the evaluator can fail closed with missing_selection.
 */
export function equippedForEvaluator(config) {
  const out = {};
  for (const category of EVO_SOURCE_CATEGORIES) {
    const id = config?.equipped?.[category];
    if (typeof id === 'string' && id.length > 0) out[category] = id;
  }
  return out;
}

export function serializeEvoConfiguration(config) {
  return `${JSON.stringify(config, null, 2)}\n`;
}

export function parseEvoConfiguration(text) {
  const doc = typeof text === 'string' ? JSON.parse(text) : text;
  if (doc?.schema !== EVO_CONFIGURATION_SCHEMA_VERSION) {
    throw new Error(`Unsupported EVO configuration schema: ${doc?.schema}`);
  }
  return doc;
}

/**
 * Attachment shape for disposable persistence tests — stored alongside legacy
 * evoParts without replacing raw.evo. Stage B does not write operator workspaces.
 */
export function evoConfigurationPersistencePayload(config) {
  return {
    schema: EVO_CONFIGURATION_SCHEMA_VERSION,
    car_id: config.car_id,
    catalog_capability: config.catalog_capability,
    historical_raw_evo: config.historical_raw_evo,
    unlock: config.unlock,
    ownership: config.ownership,
    equipped: config.equipped,
    active_mode: config.active_mode,
    reference_selection: config.reference_selection,
    eligibility: config.eligibility ?? null,
    standard_gold_max: config.standard_gold_max ?? null,
    incomplete: isEvoConfigurationIncomplete(config),
    reference_schema: EVO_REFERENCE_SCHEMA_VERSION,
  };
}
