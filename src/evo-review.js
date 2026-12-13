/**
 * Import & Review EVO checks. Read-only: nothing here edits a car.
 * Historical raw.evo flags and imported rank headlines stay historical —
 * they never become equipped components or an EVO Tuned rank.
 */
import {evoCatalogCapability, evoRecordedInstalled} from './collection-evo.js';
import {isEvoConfigurationIncomplete} from './evo-configuration.js';
import {getEvoVehicleRow} from './evo-reference-index.js';
import {evoActiveOnCar} from './saved-build-resolution.js';
import {EVO_RECONCILIATION_TIERS, evoReconciliationRow} from './evo-reconciliation.js';

export const EVO_REVIEW_ISSUES = Object.freeze([
  'unresolved_historical_flag',
  'flag_without_capability',
  'catalog_index_disagree',
  'evo_incomplete',
]);

export function evoReviewIssueText(kind) {
  switch (kind) {
    case 'unresolved_historical_flag':
      return 'Imported EVO flag not yet reviewed — equipped components and active mode are unknown.';
    case 'flag_without_capability':
      return 'Imported EVO flag, but the catalog marks this vehicle not EVO-capable and no EVO reference is loaded.';
    case 'catalog_index_disagree':
      return 'An EVO reference is loaded, but the standard catalog marks this vehicle not EVO-capable.';
    case 'evo_incomplete':
      return 'EVO Tuned is active but incomplete — the tuned rank stays withheld until every component is recorded.';
    default: {
      const unknown = kind;
      throw new Error('Unknown EVO review issue: ' + unknown);
    }
  }
}

export function evoReviewItems(cars, catalog, {lookup = getEvoVehicleRow} = {}) {
  const items = [];
  for (const car of cars ?? []) {
    const flag = evoRecordedInstalled(car);
    const capability = evoCatalogCapability(car, catalog, lookup);
    const kinds = [];
    if (flag && !car.evo_configuration) kinds.push('unresolved_historical_flag');
    if (flag && capability.catalogFlag === false && !capability.indexed) kinds.push('flag_without_capability');
    if (capability.indexed && capability.catalogFlag === false) kinds.push('catalog_index_disagree');
    if (evoActiveOnCar(car) && isEvoConfigurationIncomplete(car.evo_configuration)) kinds.push('evo_incomplete');
    if (!kinds.length) continue;
    const rank = car?.raw?.manualRank;
    const reconciliation = evoReconciliationRow(car, catalog, {lookup});
    items.push({
      carId: car.raw.carId,
      name: car.raw.car ?? car.raw.carId,
      car,
      mapped: capability.indexed,
      reconciliation,
      issues: kinds.map((kind) => ({kind, text: evoReviewIssueText(kind)})),
      importedRankNote: flag && Number.isFinite(rank)
        ? `Imported rank ${rank.toLocaleString('en-US')} is a historical headline — not evidence of equipped EVO components or a tuned rank.`
        : null,
    });
  }
  // Same priority as the Garage Completion queue: usable compatible references first.
  return items.sort((a, b) => (
    EVO_RECONCILIATION_TIERS.indexOf(a.reconciliation.tier) - EVO_RECONCILIATION_TIERS.indexOf(b.reconciliation.tier)
    || a.reconciliation.steps.length - b.reconciliation.steps.length
    || String(a.name).localeCompare(String(b.name))
  ));
}
