import {CLASS_ORDER} from './class-colors.js';
import {STANDARD_COMPLETION as C} from './garage-progression.js';
import {CONFIRMATION_CATEGORIES, confirmationLabel} from './overview-dashboard.js';

const LABELS = {
  tracked: 'Tracked cars',
  unlocked: 'Unlocked',
  locked: 'Locked',
  maximum: 'Max stars',
  below_maximum: 'Below max stars',
  unknown_stars: 'Unknown star progress',
  [C.STOCK]: 'Stock',
  [C.PARTIAL_UPGRADES]: 'Partial upgrades',
  [C.REGULAR_MAXED_AT_STARS]: 'Regular upgrades maxed at owned stars',
  [C.NO_EIP_MAX]: 'No-EIP max',
  [C.PARTIAL_EIP]: 'Partial EIP',
  [C.FULLY_UPGRADED_AT_STARS]: 'Fully upgraded at owned stars',
  [C.GOLD_MAX]: 'Gold-max',
  [C.UNKNOWN_UNSUPPORTED]: 'Unknown / unsupported',
  not_gold_max: 'Not recorded gold-max',
  evo_installed: 'EVO installed',
  evo_not_installed: 'EVO not installed',
  evo_unknown: 'EVO unknown',
  gold_max_without_evo: 'Gold-max without EVO',
  bp_ready: 'Ready to star up',
  bp_ready_to_unlock: 'Ready to unlock',
  known_inventory: 'Recorded BP inventory',
  unknown_inventory: 'Unknown BP inventory',
  ...Object.fromEntries(CONFIRMATION_CATEGORIES.map(kind => [kind, confirmationLabel(kind)])),
};

export const isProgressionMetric = kind => Object.hasOwn(LABELS, kind);

export function completionFilterLabel({kind, classFilter}) {
  const label = LABELS[kind];
  if (!classFilter || classFilter === 'All') return label;
  return `${classFilter === 'Unknown' ? 'Unknown class' : `Class ${classFilter}`} · ${label}`;
}

function metric(kind, value, classFilter) {
  return {value, label: LABELS[kind], completionFilter: {kind, classFilter}};
}

export function progressionMetricGroups(t) {
  return {
    ownership: [
      ...Object.entries(t.ownership).map(([kind, value]) => metric(kind, value)),
      metric(C.GOLD_MAX, t.standard[C.GOLD_MAX]),
    ],
    stars: [
      metric('maximum', t.stars.atMax),
      metric('below_maximum', t.stars.belowMax),
      metric('unknown_stars', t.stars.unknown),
    ],
    standard: Object.entries(t.standard).map(([kind, value]) => metric(kind, value)),
    evo: [
      metric('evo_installed', t.evo.installed),
      metric('evo_not_installed', t.evo.notInstalled),
      metric('evo_unknown', t.evo.unknown),
    ],
    goldMaxWithoutEvo: metric('gold_max_without_evo', t.packages.goldMaxWithoutEvo),
    confirmation: CONFIRMATION_CATEGORIES.map(kind => metric(kind, t.confirmation[kind])),
    blueprints: [
      metric('bp_ready', t.blueprints.readyToStarUp),
      metric('bp_ready_to_unlock', t.blueprints.readyToUnlock),
      metric('known_inventory', t.blueprints.knownInventory),
      metric('unknown_inventory', t.blueprints.unknownInventory),
    ],
    classes: CLASS_ORDER.filter(cls => cls !== 'Unknown' || t.byClass[cls].ownership.tracked > 0).map(cls => {
      const {ownership, stars, standard} = t.byClass[cls];
      return {
        cls,
        metrics: [
          metric('unlocked', ownership.unlocked, cls),
          metric('locked', ownership.locked, cls),
          metric('maximum', stars.atMax, cls),
          metric(C.GOLD_MAX, standard[C.GOLD_MAX], cls),
          metric('not_gold_max', ownership.unlocked - standard[C.GOLD_MAX], cls),
        ],
      };
    }),
  };
}
