/**
 * EVO component acquisition cost — separate from standard upgrade schedules.
 *
 * Counts only the saved, equipped, non-stock components whose ownership is
 * explicitly unowned. Unknown ownership, unknown/ambiguous price, missing
 * selections, or a missing reference bundle make the result incomplete; they
 * are never counted as zero. Currencies are summed independently.
 */
import {EVO_SOURCE_CATEGORIES} from './evo-reference.js';
import {ownershipState} from './evo-configuration.js';
import {EVO_PRODUCT_GATE, evoSurfaceEnabled} from './evo-product-gate.js';
import {evoActiveOnCar, evoReferenceBundleForCar} from './saved-build-resolution.js';

export const EVO_CURRENCIES = Object.freeze(['credits', 'ticket', 'eip']);

function zeroTotals() {
  return Object.fromEntries(EVO_CURRENCIES.map((currency) => [currency, 0]));
}

/** Numeric price per currency, or null when no price is known or any price is ambiguous. */
function knownPrice(costs) {
  const price = {};
  let any = false;
  for (const currency of EVO_CURRENCIES) {
    const value = costs?.[currency];
    if (value == null) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    price[currency] = value;
    any = true;
  }
  return any ? price : null;
}

function disclosureFor({missingSelections, unknownOwnership, unknownPrice, unknownComponents}) {
  const parts = [];
  if (missingSelections.length) parts.push(`${missingSelections.length} component slot(s) not recorded`);
  if (unknownComponents.length) parts.push(`${unknownComponents.length} component(s) missing from the EVO catalog`);
  if (unknownOwnership.length) parts.push(`${unknownOwnership.length} component(s) with unknown ownership`);
  if (unknownPrice.length) parts.push(`${unknownPrice.length} unowned component(s) without a known price`);
  return parts.length ? `Incomplete: ${parts.join('; ')}. Known amounts are a lower bound.` : null;
}

/**
 * @param {object} car
 * @param {{gate?: object, bundle?: object|null}} [options]
 */
export function evoAcquisitionCost(car, {gate = EVO_PRODUCT_GATE, bundle} = {}) {
  if (!evoActiveOnCar(car)) {
    return {status: 'not_applicable', reason: null, totals: null, required: [], disclosure: null};
  }
  if (!evoSurfaceEnabled('investment', gate)) {
    return {
      status: 'withheld',
      reason: 'evo_cross_workspace_gated',
      totals: null,
      required: [],
      disclosure: 'EVO component acquisition is not enabled on Investment yet.',
    };
  }
  const reference = bundle === undefined ? evoReferenceBundleForCar(car) : bundle;
  if (!reference) {
    return {
      status: 'incomplete',
      reason: 'evo_reference_missing',
      totals: null,
      required: [],
      disclosure: 'EVO reference catalog not loaded for this vehicle — acquisition cost unknown.',
    };
  }

  const config = car.evo_configuration;
  const totals = zeroTotals();
  const required = [];
  const owned = [];
  const missingSelections = [];
  const unknownOwnership = [];
  const unknownPrice = [];
  const unknownComponents = [];
  for (const category of EVO_SOURCE_CATEGORIES) {
    const id = config?.equipped?.[category];
    if (typeof id !== 'string' || !id) {
      missingSelections.push(category);
      continue;
    }
    const part = (reference.parts?.[category] ?? []).find((candidate) => candidate.id === id);
    if (!part) {
      unknownComponents.push({category, id});
      continue;
    }
    if (part.stock) continue;
    const ownership = ownershipState(config, category, id);
    const row = {category, id, name: part.name ?? id, ownership};
    switch (ownership) {
      case 'owned':
        owned.push(row);
        break;
      case 'unknown':
        unknownOwnership.push(row);
        break;
      case 'unowned': {
        const price = knownPrice(part.costs);
        if (!price) {
          unknownPrice.push(row);
          break;
        }
        for (const [currency, value] of Object.entries(price)) totals[currency] += value;
        required.push({...row, price});
        break;
      }
      default: {
        const unknown = ownership;
        throw new Error('Unknown EVO ownership state: ' + unknown);
      }
    }
  }

  const gaps = {missingSelections, unknownOwnership, unknownPrice, unknownComponents};
  const complete = Object.values(gaps).every((list) => list.length === 0);
  return {
    status: complete ? 'complete' : 'incomplete',
    reason: complete ? null : 'evo_acquisition_incomplete',
    provider: reference.provider ?? null,
    totals,
    required,
    owned,
    ...gaps,
    disclosure: disclosureFor(gaps),
  };
}

/**
 * Garage-wide EVO acquisition tallies. Complete cars sum into `totals`;
 * incomplete cars contribute only known amounts to `lowerBound`.
 */
export function evoInvestmentCoverage(cars, {gate = EVO_PRODUCT_GATE, bundleFor = evoReferenceBundleForCar} = {}) {
  const totals = zeroTotals();
  const lowerBound = zeroTotals();
  const counts = {applicable: 0, complete: 0, incomplete: 0, withheld: 0};
  const rows = [];
  for (const car of cars ?? []) {
    const result = evoAcquisitionCost(car, {gate, bundle: bundleFor(car)});
    switch (result.status) {
      case 'not_applicable':
        continue;
      case 'withheld':
        counts.applicable++;
        counts.withheld++;
        break;
      case 'complete':
        counts.applicable++;
        counts.complete++;
        for (const currency of EVO_CURRENCIES) totals[currency] += result.totals[currency];
        break;
      case 'incomplete':
        counts.applicable++;
        counts.incomplete++;
        for (const currency of EVO_CURRENCIES) lowerBound[currency] += result.totals?.[currency] ?? 0;
        break;
      default: {
        const unknown = result.status;
        throw new Error('Unknown EVO acquisition status: ' + unknown);
      }
    }
    rows.push({car, result});
  }
  return {...counts, totals, lowerBound, rows};
}
