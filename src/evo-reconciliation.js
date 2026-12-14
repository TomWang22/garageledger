/**
 * Stage F — personal EVO configuration reconciliation.
 *
 * Plans the review queue for the personal EVO cohort (historical raw.evo flag
 * or a saved evo_configuration) and records only explicit player decisions.
 * Shared by My Garage Completion, Import & Review, and the read-only audit tool.
 *
 * Never infers equipped or owned components from raw.evo, legacy evoParts, or an
 * imported rank headline. Unknown ≠ stock; unknown ownership ≠ unowned. Writes go
 * to the working copy through updateParts; Save to PostgreSQL stays separate.
 */
import {updateParts} from './model.js';
import {EVO_SOURCE_CATEGORIES, getA9OnlyReferencePolicy} from './evo-reference.js';
import {hasOperatorConfirmedA9Only} from './evo-a9-only-confirmation.js';
import {
  EVO_CONFIGURATION_SCHEMA_VERSION,
  EVO_UNLOCK_STATES,
  isEvoConfigurationIncomplete,
  isStockSelection,
  isUnknownSelection,
  ownershipState,
} from './evo-configuration.js';
import {evoCatalogCapability} from './collection-evo.js';
import {getEvoVehicleRow} from './evo-reference-index.js';
import {evoReferenceForCar, resolveSavedBuild} from './saved-build-resolution.js';
import {isCompatibleGoldMaxStandard} from './evo-evaluate.js';
import {
  confirmGoldMaxConfigurations,
  goldMaxConfigurationEligibility,
  goldMaxExpectedPackage,
} from './gold-max-config.js';
import {initialEvoDraft} from './evo-editor.js';

/** Outstanding steps toward a calculable EVO Tuned result, in queue order. */
export const EVO_RECONCILIATION_STEPS = Object.freeze([
  'reference_unavailable',
  'provider_gated',
  'gold_max_unrecorded',
  'provider_unselected',
  'release_unavailable',
  'components_unrecorded',
  'active_mode_unrecorded',
  'evaluation_withheld',
]);

export const EVO_RECONCILIATION_STATUSES = Object.freeze([
  'calculable',
  'standard_recorded',
  'needs_review',
  'blocked',
]);

/** Queue tiers: vehicles with a usable compatible reference come first. */
export const EVO_RECONCILIATION_TIERS = Object.freeze([
  'usable_reference',
  'usable_reference_gold_max_blocked',
  'policy_gated',
  'no_reference',
  'resolved',
]);

export function evoReconciliationStepText(kind) {
  switch (kind) {
    case 'reference_unavailable':
      return 'No EVO reference catalog is loaded for this vehicle — nothing to map yet.';
    case 'provider_gated':
      return 'A9Garage-only vehicle — EVO reference selection awaits operator policy.';
    case 'gold_max_unrecorded':
      return 'Gold-max standard upgrades are not recorded. Confirm them explicitly — they are never auto-installed.';
    case 'provider_unselected':
      return 'Choose an EVO reference provider (ASEC or A9Garage). Sources are never auto-merged.';
    case 'release_unavailable':
      return 'The saved EVO catalog release is unavailable — re-select a provider explicitly.';
    case 'components_unrecorded':
      return 'One or more EVO components are not recorded. Not recorded is not the same as stock.';
    case 'active_mode_unrecorded':
      return 'Active configuration (Standard or EVO Tuned) has not been recorded.';
    case 'evaluation_withheld':
      return 'Every input is recorded, but the EVO Tuned result is withheld by the calculator.';
    default: {
      const unknown = kind;
      throw new Error('Unknown EVO reconciliation step: ' + unknown);
    }
  }
}

export function evoReconciliationStatusLabel(status) {
  switch (status) {
    case 'calculable':
      return 'EVO Tuned calculable';
    case 'standard_recorded':
      return 'Standard recorded';
    case 'needs_review':
      return 'Needs review';
    case 'blocked':
      return 'Blocked';
    default: {
      const unknown = status;
      throw new Error('Unknown EVO reconciliation status: ' + unknown);
    }
  }
}

function hasSavedConfiguration(car) {
  return car?.evo_configuration?.schema === EVO_CONFIGURATION_SCHEMA_VERSION;
}

/** Personal EVO cohort: imported flag or saved configuration. Capability alone is not enough. */
export function inEvoReconciliationCohort(car) {
  return car?.raw?.evo === true || hasSavedConfiguration(car);
}

function stockId(bundle, category) {
  return (bundle?.parts?.[category] ?? []).find((part) => part.stock)?.id ?? null;
}

function referenceState(carId, row, config = null) {
  const providers = {asec: row?.bundles?.asec != null, a9garage: row?.bundles?.a9garage != null};
  const any = providers.asec || providers.a9garage;
  const policy = getA9OnlyReferencePolicy(carId);
  const confirmed = hasOperatorConfirmedA9Only(config);
  const gated = any && policy != null && policy.allow_reference_selection !== true && !confirmed;
  const usable = gated
    ? []
    : ['asec', 'a9garage'].filter((provider) => providers[provider] && !row?.unavailable?.[provider]);
  return {
    mapped: row != null,
    providers,
    usable_providers: usable,
    gated,
    compatibility: row?.compatibility?.status ?? null,
  };
}

function equippedState(config, bundle) {
  const out = {recorded: 0, stock: 0, non_stock: 0, unknown: 0, not_in_reference: 0, total: EVO_SOURCE_CATEGORIES.length};
  for (const category of EVO_SOURCE_CATEGORIES) {
    const id = config?.equipped?.[category];
    if (isUnknownSelection(id)) {
      out.unknown += 1;
      continue;
    }
    out.recorded += 1;
    if (!bundle) continue;
    if (!(bundle.parts?.[category] ?? []).some((part) => part.id === id)) out.not_in_reference += 1;
    else if (isStockSelection(id, stockId(bundle, category))) out.stock += 1;
    else out.non_stock += 1;
  }
  return out;
}

/** Ownership is tracked per recorded component; a missing record stays unknown, never unowned. */
function ownershipCounts(config) {
  const out = {owned: 0, unowned: 0, unknown: 0};
  for (const category of EVO_SOURCE_CATEGORIES) {
    const id = config?.equipped?.[category];
    if (isUnknownSelection(id)) continue;
    out[ownershipState(config, category, id)] += 1;
  }
  return out;
}

function goldMaxState(car, catalog) {
  const reference = catalog?.[car?.raw?.carId];
  const expected = goldMaxExpectedPackage(reference)?.parts ?? null;
  const check = isCompatibleGoldMaxStandard(car?.parts, expected);
  const eligibility = goldMaxConfigurationEligibility(car, catalog, {evoReconciliation: true});
  return {
    reference_available: expected != null,
    recorded: check.ok === true,
    reason: check.ok ? null : expected ? check.reason : 'gold_max_reference_unavailable',
    confirmable: check.ok !== true && eligibility.ok,
    eligibility_reasons: eligibility.reasons,
  };
}

function tunedState(car, catalog, lookup) {
  const mode = car?.evo_configuration?.active_mode ?? null;
  if (mode !== 'evo') return {calculable: false, reason: null, rank: null};
  const reference = evoReferenceForCar(car, lookup);
  const resolved = resolveSavedBuild(car, catalog, {
    allowEvoProduction: true,
    evoReferenceBundle: reference.bundle,
    evoReferenceReason: reference.reason,
  });
  const calculable = resolved.evo?.available === true;
  return {
    calculable,
    reason: calculable ? null : resolved.evo?.reason ?? resolved.unsupportedReasons?.[0] ?? null,
    rank: calculable ? resolved.rank?.value ?? null : null,
  };
}

function tierOf(status, reference, goldMax) {
  if (status === 'calculable' || status === 'standard_recorded') return 'resolved';
  if (reference.usable_providers.length) {
    return goldMax.recorded || goldMax.confirmable ? 'usable_reference' : 'usable_reference_gold_max_blocked';
  }
  return reference.gated ? 'policy_gated' : 'no_reference';
}

/** One cohort vehicle's reconciliation state. `lookup` reads the EVO reference index. */
export function evoReconciliationRow(car, catalog = {}, {lookup = getEvoVehicleRow} = {}) {
  const carId = car?.raw?.carId ?? null;
  const row = carId ? lookup(carId) : null;
  const saved = hasSavedConfiguration(car);
  const config = saved ? car.evo_configuration : null;
  const reference = referenceState(carId, row, config);
  const selection = config?.reference_selection ?? null;
  const provider = selection?.provider === 'asec' || selection?.provider === 'a9garage' ? selection.provider : null;
  const selected = provider ? evoReferenceForCar(car, lookup) : {bundle: null, reason: null};
  const goldMax = goldMaxState(car, catalog);
  const equipped = equippedState(config, selected.bundle);
  const mode = config?.active_mode ?? null;
  const tuned = tunedState(car, catalog, lookup);

  const steps = [];
  if (!reference.providers.asec && !reference.providers.a9garage) steps.push('reference_unavailable');
  else if (reference.gated) steps.push('provider_gated');
  if (!goldMax.recorded) steps.push('gold_max_unrecorded');
  if (reference.usable_providers.length) {
    if (!provider) steps.push('provider_unselected');
    else if (selected.reason || !selected.bundle) steps.push('release_unavailable');
  }
  if (equipped.unknown > 0) steps.push('components_unrecorded');
  if (!saved) steps.push('active_mode_unrecorded');
  if (mode === 'evo' && !steps.length && !tuned.calculable) steps.push('evaluation_withheld');

  let status;
  if (mode === 'evo' && tuned.calculable) status = 'calculable';
  else if (saved && mode === 'standard') status = 'standard_recorded';
  else if (steps.includes('reference_unavailable') || steps.includes('provider_gated')) status = 'blocked';
  else status = 'needs_review';

  const capability = evoCatalogCapability(car, catalog, lookup);
  return {
    carId,
    name: car?.raw?.car ?? carId,
    car,
    cohort: {historical_flag: car?.raw?.evo === true, saved_configuration: saved},
    identity: {mapped: reference.mapped, catalog_reference: catalog?.[carId] != null},
    capability: {indexed: capability.indexed, catalog_flag: capability.catalogFlag, capable: capability.capable},
    reference,
    goldMax,
    unlock: EVO_UNLOCK_STATES.includes(config?.unlock) ? config.unlock : 'unknown',
    ownership: ownershipCounts(config),
    equipped,
    provider,
    releaseId: selection?.release_id ?? null,
    activeMode: mode,
    incomplete: saved ? isEvoConfigurationIncomplete(config) : true,
    tuned,
    steps,
    next: steps[0] ?? null,
    status,
    tier: tierOf(status, reference, goldMax),
    importedRank: Number.isFinite(car?.raw?.manualRank) ? car.raw.manualRank : null,
  };
}

function compareRows(a, b) {
  const tier = EVO_RECONCILIATION_TIERS.indexOf(a.tier) - EVO_RECONCILIATION_TIERS.indexOf(b.tier);
  if (tier) return tier;
  if (a.steps.length !== b.steps.length) return a.steps.length - b.steps.length;
  return String(a.name).localeCompare(String(b.name));
}

function countBy(rows, pick, keys) {
  const out = Object.fromEntries(keys.map((key) => [key, 0]));
  for (const row of rows) {
    const key = pick(row);
    if (key != null) out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

function sumBy(rows, pick) {
  const out = {};
  for (const row of rows) {
    for (const [key, value] of Object.entries(pick(row))) out[key] = (out[key] ?? 0) + value;
  }
  return out;
}

export function summarizeEvoReconciliation(rows) {
  return {
    cohort: rows.length,
    historical_flags: rows.filter((row) => row.cohort.historical_flag).length,
    saved_configurations: rows.filter((row) => row.cohort.saved_configuration).length,
    identity: {
      reference_mapped: rows.filter((row) => row.identity.mapped).length,
      reference_unmapped: rows.filter((row) => !row.identity.mapped).length,
      standard_catalog_reference: rows.filter((row) => row.identity.catalog_reference).length,
    },
    capability: {
      indexed: rows.filter((row) => row.capability.indexed).length,
      catalog_true: rows.filter((row) => row.capability.catalog_flag === true).length,
      catalog_false: rows.filter((row) => row.capability.catalog_flag === false).length,
      catalog_unknown: rows.filter((row) => row.capability.catalog_flag == null).length,
      capable: rows.filter((row) => row.capability.capable).length,
    },
    eligibility: {
      usable_reference: rows.filter((row) => row.reference.usable_providers.length > 0).length,
      policy_gated: rows.filter((row) => row.reference.gated).length,
      no_reference: rows.filter((row) => !row.reference.providers.asec && !row.reference.providers.a9garage).length,
    },
    gold_max: {
      reference_available: rows.filter((row) => row.goldMax.reference_available).length,
      recorded: rows.filter((row) => row.goldMax.recorded).length,
      confirmable: rows.filter((row) => row.goldMax.confirmable).length,
    },
    unlock: countBy(rows, (row) => row.unlock, EVO_UNLOCK_STATES),
    ownership: {owned: 0, unowned: 0, unknown: 0, ...sumBy(rows, (row) => row.ownership)},
    equipped: {
      complete: rows.filter((row) => row.equipped.unknown === 0).length,
      partial: rows.filter((row) => row.equipped.recorded > 0 && row.equipped.unknown > 0).length,
      none: rows.filter((row) => row.equipped.recorded === 0).length,
      stock_slots: rows.reduce((sum, row) => sum + row.equipped.stock, 0),
      non_stock_slots: rows.reduce((sum, row) => sum + row.equipped.non_stock, 0),
      unknown_slots: rows.reduce((sum, row) => sum + row.equipped.unknown, 0),
    },
    provider: countBy(rows, (row) => row.provider ?? 'none', ['asec', 'a9garage', 'none']),
    active_mode: countBy(rows, (row) => row.activeMode ?? 'unrecorded', ['evo', 'standard', 'unrecorded']),
    calculable_tuned: rows.filter((row) => row.tuned.calculable).length,
    unresolved: rows.filter((row) => row.status === 'needs_review' || row.status === 'blocked').length,
    by_status: countBy(rows, (row) => row.status, EVO_RECONCILIATION_STATUSES),
    by_tier: countBy(rows, (row) => row.tier, EVO_RECONCILIATION_TIERS),
    by_next_step: countBy(rows, (row) => row.next, EVO_RECONCILIATION_STEPS),
  };
}

/** Prioritized queue for active cohort cars plus the evidence summary. */
export function planEvoReconciliation(cars, catalog = {}, {lookup = getEvoVehicleRow} = {}) {
  const rows = (cars ?? [])
    .filter((car) => car?.active !== false && inEvoReconciliationCohort(car))
    .map((car) => evoReconciliationRow(car, catalog, {lookup}))
    .sort(compareRows);
  return {rows, summary: summarizeEvoReconciliation(rows)};
}

/** Editable draft for the reconciliation focus: saved config or blank scaffolding (nothing inferred). */
export function evoReconciliationDraft(car, catalog = {}, {lookup = getEvoVehicleRow} = {}) {
  const capability = evoCatalogCapability(car, catalog, lookup);
  return initialEvoDraft(car, {catalogCapability: capability.indexed || capability.catalogFlag === true ? true : null});
}

function sameJson(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

/**
 * Record one explicit EVO configuration into the working copy. Standard parts,
 * legacy raw.evo and evoParts are left exactly as they were.
 */
export function recordEvoConfiguration(state, carId, config) {
  if (config?.schema !== EVO_CONFIGURATION_SCHEMA_VERSION) throw new Error('EVO configuration schema required');
  if (config.car_id !== carId) throw new Error('EVO configuration belongs to a different vehicle');
  const car = state?.cars?.find((candidate) => candidate.active && candidate.raw?.carId === carId);
  if (!car) throw new Error('Car unavailable');
  const next = {...structuredClone(config), incomplete: isEvoConfigurationIncomplete(config)};
  if (sameJson(car.evo_configuration, next)) return {state, changed: false};
  const parts = car.parts == null ? car.parts : structuredClone(car.parts);
  const evoParts = car.evoParts == null ? {} : structuredClone(car.evoParts);
  return {state: updateParts(state, carId, parts, evoParts, {evo_configuration: next}), changed: true};
}

/** Explicit gold-max confirmation for EVO cohort cars (Stage C package, operator provenance). */
export function confirmEvoGoldMaxReconciliation(state, ids, catalog = {}) {
  return confirmGoldMaxConfigurations(state, ids, catalog, {evoReconciliation: true});
}
