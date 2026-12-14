/**
 * Per-car EVO editor visibility — never from vehicle names.
 * Confirmed non-EVO cars hide ActiveConfiguration; historical/saved need reconciliation UI.
 */
import {getA9OnlyReferencePolicy} from './evo-reference.js';
import {hasOperatorConfirmedA9Only} from './evo-a9-only-confirmation.js';
import {evoEditorEnabled} from './evo-product-gate.js';

/** @returns {true|false|null} */
export function cohortEvoSupported(reference) {
  const value = reference?.evo_supported ?? reference?.raw?.evo_supported;
  if (value === true) return true;
  if (value === false) return false;
  return null;
}

export function isA9OnlySelectionGated(carId, confirmationSource = null) {
  const policy = getA9OnlyReferencePolicy(carId);
  if (!policy || policy.allow_reference_selection === true) return false;
  return !hasOperatorConfirmedA9Only(confirmationSource);
}

/**
 * Usable EVO source for capability: ASEC always; A9 when policy allows
 * selection or this car has an explicit operator confirmation.
 * Bundle presence alone on gated A9-only cars is not capability.
 * raw.evo is never confirmation.
 */
export function hasUsableEvoSource(evoVehicleRow, carId, confirmationSource = null) {
  if (evoVehicleRow?.bundles?.asec != null) return true;
  if (evoVehicleRow?.bundles?.a9garage != null) {
    return !isA9OnlySelectionGated(carId, confirmationSource);
  }
  return false;
}

/**
 * Catalog capability claim for labels / draft seed.
 * Never from raw.evo, personal names, or gated A9-only retention alone.
 */
export function evoCatalogCapable(car, reference, evoVehicleRow = null) {
  const carId = car?.raw?.carId ?? null;
  if (cohortEvoSupported(reference) === true) return true;
  if (hasUsableEvoSource(evoVehicleRow, carId, car?.evo_configuration ?? car)) return true;
  return false;
}

/** Retained A9 catalog on a still-gated car. Shows the confirm control; does not confirm. */
function retainedA9OnlyCatalogOffer(car, evoVehicleRow) {
  const carId = car?.raw?.carId ?? null;
  const policy = getA9OnlyReferencePolicy(carId);
  if (!policy || policy.a9_catalog_retained !== true) return false;
  if (policy.allow_reference_selection === true) return false;
  return evoVehicleRow?.bundles?.a9garage != null;
}

/** Historical import flag or saved personal EVO config needing editor reconciliation. */
export function needsEvoHistoricalReconciliation(car, reference = null) {
  if (car?.evo_configuration?.schema === 'garageledger-evo-configuration-1') return true;
  if (car?.raw?.evo === true && cohortEvoSupported(reference) !== true) return true;
  return false;
}

/**
 * Whether Custom Build should mount ActiveConfiguration (Standard / EVO Tuned).
 */
export function showEvoActiveConfiguration(car, reference, evoVehicleRow = null, {gateEnabled = evoEditorEnabled()} = {}) {
  if (gateEnabled !== true) return false;
  if (evoCatalogCapable(car, reference, evoVehicleRow)) return true;
  if (needsEvoHistoricalReconciliation(car, reference)) return true;
  if (retainedA9OnlyCatalogOffer(car, evoVehicleRow)) return true;
  return false;
}

/** Ternary capability for draft seed: true | false | null (unknown / historical unresolved). */
export function evoCatalogCapabilitySeed(car, reference, evoVehicleRow = null) {
  if (evoCatalogCapable(car, reference, evoVehicleRow)) return true;
  if (needsEvoHistoricalReconciliation(car, reference)) return null;
  if (cohortEvoSupported(reference) === false) return false;
  return null;
}
