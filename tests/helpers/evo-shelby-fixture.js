/**
 * Synthetic Shelby EVO fixture shared by unit and Playwright tests.
 * The 5★ / 8-EIP package is a disposable gold-max math fixture — not the
 * operator's real 4★ Shelby garage configuration. Never published.
 */
import {buildEvoReferenceDocument, normalizeAsecEvoDocument} from '../../src/evo-reference.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setEquipped,
  setOwnership,
  setReferenceSelection,
} from '../../src/evo-configuration.js';

export const SHELBY_ID = 'ford-shelby-gt350r';
export const SHELBY_DISPLAY = 'Synthetic Shelby EVO fixture (5★ gold-max package — not operator 4★)';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

export const CAST_IRON_EQUIPPED = Object.freeze({
  engine: 'engine_overload',
  drivetrain: 'drivetrain_overload1',
  nitroSys: 'nitroSys_stock',
  nitroGainSys: 'nitroGainSys_stock',
  specialPack: 'specialPack_stock',
});

function nitroMode() {
  return {accelBoost: 390, topSpeedBoost: 13.1, time: 5.56};
}

export function shelbyRaw({prices = true} = {}) {
  return {
    info: {name: 'Ford Shelby GT350R'},
    stock: {
      weight: 1661,
      rank: 2548,
      topSpeed: {ground: 299.9, air: 387, realAir: 400, time: 10.23},
      accel: {ground: 75.06, air: 2.2},
      handling: {main: 58.97, steer: 40},
      nitro: {
        basic: 52.93,
        nitro: nitroMode(),
        explosive: {accelBoost: 2305, topSpeedBoost: 13.1, time: 2.78},
        perfect: {accelBoost: 1255, topSpeedBoost: 13.1, time: 3.71},
        shock: {accelBoost: 7305, topSpeedBoost: 13.1, time: 2.09},
      },
    },
    archetypes: [
      {id: 'light', minWeight: 1391, maxWeight: 1541, handling: 7, rank: 200},
      {id: 'normal', minWeight: 1542, maxWeight: 1781, handling: 0, rank: 0},
      {id: 'heavy', minWeight: 1782, maxWeight: 2051, handling: -7, rank: -200},
      {id: 'overload', minWeight: 2052, maxWeight: 2231, handling: -12, rank: -350},
    ],
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
        {
          id: 'engine_overload', type: 'overload', name: 'Cast Iron',
          ...(prices ? {ticket: 3, credits: 250000} : {}),
          effects: {weight: 120, rank: 200, 'topSpeed.ground': 3.3, 'topSpeed.air': 3.27, 'accel.air': 0.5},
        },
      ],
      drivetrain: [
        {
          id: 'drivetrain_stock', type: 'stock', name: 'Standard',
          effects: {speedCoeff: [0.000127528, 0.0473841, 10.23247]},
        },
        {
          id: 'drivetrain_overload1', type: 'overload', name: 'Heavyweight DT',
          ...(prices ? {ticket: 2, eip: 1} : {}),
          effects: {
            weight: 105, rank: 150, 'accel.ground': 4.5,
            speedCoeff: [0.000270997, 0.0420033, 9.34173],
          },
        },
      ],
      nitroSys: [
        {id: 'nitroSys_stock', type: 'stock', name: 'Basic', effects: {}},
        {
          id: 'nitroSys_light1', type: 'light', name: 'Nextspeed',
          ...(prices ? {ticket: 1} : {}),
          effects: {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 2.3},
        },
      ],
      nitroGainSys: [{id: 'nitroGainSys_stock', type: 'stock', name: 'Basic', effects: {}}],
      specialPack: [{id: 'specialPack_stock', type: 'stock', name: 'Empty', effects: {}}],
    },
  };
}

export function shelbyBundle(options = {}) {
  return normalizeAsecEvoDocument(shelbyRaw(options), {asecId: 21, acquiredAt: 'fixture-t0'});
}

export function shelbyEvoIndex(options = {}) {
  const doc = buildEvoReferenceDocument({
    asecVehicles: [shelbyBundle(options)],
    a9Vehicles: [],
    acquiredAt: 'fixture-t0',
  });
  return {[SHELBY_ID]: doc.vehicles[0]};
}

export function goldParts() {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: 5, common: 5, rare: 5, epic: 2,
  }]));
}

export function shelbyReference() {
  return {
    car_id: SHELBY_ID,
    class: 'B',
    max_stars: 5,
    evo_supported: true,
    stock_stats: {rank: 2000, top_speed_mph: 180, acceleration: 70, handling: 50, nitro: 40},
    max_stats: {rank: 2548, top_speed_mph: 186, acceleration: 75, handling: 58.97, nitro: 52.93},
    raw: {
      evo_supported: true,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= 5; slot++) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
        }
        rows.push({metric, kind: 'epic', slot: 1, required_stars: 4, credits: 5000});
        rows.push({metric, kind: 'epic', slot: 2, required_stars: 5, credits: 6000});
        return rows;
      }),
      star_profiles: {
        5: {
          stage: 5,
          common: {top_speed: 5, acceleration: 5, handling: 5, nitro: 5},
          rare: {top_speed: 5, acceleration: 5, handling: 5, nitro: 5},
          epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
          stats: {rank: 2548, top_speed_mph: 186, acceleration: 75, handling: 58.97, nitro: 52.93},
        },
      },
    },
  };
}

/**
 * Saved EVO configuration. `equipped` entries set to null stay unknown (incomplete).
 * `ownership` maps category → owned/unowned/unknown for the equipped id.
 */
export function shelbyEvoConfiguration({
  activeMode = 'evo',
  equipped = CAST_IRON_EQUIPPED,
  ownership = {},
  provider = 'asec',
  unlock = 'unknown',
} = {}) {
  let config = createEvoConfiguration({carId: SHELBY_ID, catalogCapability: true, historicalRawEvo: true, unlock});
  if (provider) {
    config = setReferenceSelection(config, {
      provider, mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0',
    });
  }
  for (const [category, id] of Object.entries(equipped)) {
    if (id != null) config = setEquipped(config, category, id);
  }
  for (const [category, state] of Object.entries(ownership)) {
    const id = equipped[category];
    if (id != null) config = setOwnership(config, category, id, state);
  }
  return setActiveMode(config, activeMode);
}

export function shelbyCar({gold = true, evoConfiguration = shelbyEvoConfiguration(), raw = {}} = {}) {
  return {
    active: true,
    revision: 1,
    class: 'B',
    maxStars: 5,
    raw: {
      carId: SHELBY_ID,
      car: SHELBY_DISPLAY,
      star: 5,
      upgStar: 5,
      locked: false,
      evo: true,
      manualRank: 2548,
      ...raw,
    },
    parts: gold ? goldParts() : {},
    ...(evoConfiguration ? {evo_configuration: evoConfiguration} : {}),
  };
}

export function shelbyCatalog() {
  return {[SHELBY_ID]: shelbyReference()};
}

/** Every Stage D cross-workspace gate on (test-only override object). */
export const ALL_GATES_ON = Object.freeze({
  editor: true,
  resolveSavedBuild: true,
  collectionAuto: true,
  compare: true,
  investment: true,
  homeAnalytics: true,
});

export const ALL_GATES_OFF = Object.freeze({
  editor: true,
  resolveSavedBuild: true,
  collectionAuto: false,
  compare: false,
  investment: false,
  homeAnalytics: false,
});
