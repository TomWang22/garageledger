import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVO_REFERENCE_SCHEMA_VERSION,
  classifyEffectKey,
  compareSourceBundles,
  normalizeAsecEvoDocument,
  normalizeA9EvoDocument,
  buildEvoReferenceDocument,
  resolveEvoBundle,
  reconcileEligibility,
  toLegacyEvoPartsRows,
  serializeEvoReferenceDocument,
  parseEvoReferenceDocument,
  acquisitionCoverageMatrix,
  sourceConflictMatrix,
} from '../src/evo-reference.js';

function shelbyAsecDoc() {
  return {
    info: {name: 'Ford Shelby GT350R', stars: 4, class: 'D', eip: 4, ticket: [350, 35]},
    stock: {
      weight: 1781,
      rank: 2548,
      topSpeed: {ground: 334.5, air: 350, time: 10.23},
      accel: {ground: 68.4, air: 1},
      handling: {main: 58.97, steer: 10},
      nitro: {basic: 40.5, nitro: {topSpeedBoost: 10}},
    },
    archetypes: [
      {id: 'light', minWeight: 1391, maxWeight: 1541, handling: 7, rank: 200},
      {id: 'normal', minWeight: 1542, maxWeight: 1780, handling: 0, rank: 0},
      {id: 'heavy', minWeight: 1781, maxWeight: 1960, handling: -7, rank: -50},
    ],
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
        {
          id: 'engine_overload',
          type: 'overload',
          name: 'Cast Iron',
          effects: {weight: 120, rank: 200, 'topSpeed.ground': 3.3, 'topSpeed.air': 3.27, 'accel.air': 0.5},
        },
      ],
      drivetrain: [
        {
          id: 'drivetrain_stock',
          type: 'stock',
          name: 'Standard',
          effects: {speedCoeff: [0.1, 0.2, 0.3], accelTable: [[50, 70]]},
        },
        {
          id: 'drivetrain_overload1',
          type: 'overload',
          name: 'Heavyweight DT',
          effects: {weight: 105, rank: 150, 'accel.ground': 4.5, speedCoeff: [0.2, 0.3, 0.4]},
        },
      ],
      nitroSys: [
        {id: 'nitroSys_stock', type: 'stock', name: 'Basic', effects: {}},
        {
          id: 'nitroSys_light1',
          type: 'light',
          name: 'Nextspeed',
          effects: {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 2.3},
        },
      ],
      nitroGainSys: [{id: 'nitroGainSys_stock', type: 'stock', name: 'Basic', effects: {}}],
      specialPack: [{id: 'specialPack_stock', type: 'stock', name: 'Empty', effects: {}}],
    },
  };
}

function shelbyA9Doc(overrides = {}) {
  const base = shelbyAsecDoc();
  // A9-style encoding differences that must not be silently merged.
  base.parts.engine[1].effects = {weight: 120, rank: 200, 'topSpeed.ground': 3.3};
  base.parts.drivetrain[0].effects = {};
  base.parts.drivetrain[1].effects = {
    weight: 105,
    rank: 150,
    'accel.ground': 4.5,
    accelCurve: {timeToTopSpeed: 9.34, accelTableMph: [[50, 70]]},
  };
  base.parts.nitroSys[1].effects = {
    weight: -45,
    rank: 50,
    'nitro.basic': 2.75,
    'nitro.nitro.topSpeedBoost': 15.4,
  };
  return {...base, ...overrides};
}

test('deterministic ASEC normalization retains identities, stock, signed effects, and provenance', () => {
  const a = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21, acquiredAt: '2026-12-13T00:00:00.000Z'});
  const b = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21, acquiredAt: '2026-12-13T00:00:00.000Z'});
  assert.equal(a.schema, EVO_REFERENCE_SCHEMA_VERSION);
  assert.equal(a.car_id, 'ford-shelby-gt350r');
  assert.equal(a.asec_id, 21);
  assert.equal(a.stock.rank, 2548);
  assert.equal(a.parts.engine[1].primary_effects.weight, 120);
  assert.equal(a.parts.engine[1].primary_effects.rank, 200);
  assert.equal(a.parts.engine[0].stock, true);
  assert.equal(a.parts.engine[1].stock, false);
  assert.equal(a.acquisition.redistribution_authorized, false);
  assert.deepEqual(a, b);
});

test('idempotent normalization: serialize → parse → rebuild coverage is stable', () => {
  const asec = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21, acquiredAt: 't0'});
  const a9 = normalizeA9EvoDocument(shelbyA9Doc(), {displayName: 'Ford Shelby GT350R', acquiredAt: 't0'});
  const doc = buildEvoReferenceDocument({asecVehicles: [asec], a9Vehicles: [a9], acquiredAt: 't0'});
  const text = serializeEvoReferenceDocument(doc);
  const again = parseEvoReferenceDocument(text);
  assert.equal(again.schema, EVO_REFERENCE_SCHEMA_VERSION);
  assert.equal(again.vehicles.length, 1);
  assert.deepEqual(acquisitionCoverageMatrix(again), acquisitionCoverageMatrix(doc));
});

test('missing effects are not treated as explicit zero', () => {
  const vehicle = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21});
  const stockEngine = vehicle.parts.engine.find((part) => part.id === 'engine_stock');
  assert.deepEqual(stockEngine.effects, {});
  assert.equal(Object.prototype.hasOwnProperty.call(stockEngine.effects, 'rank'), false);
  assert.equal(stockEngine.primary_effects.rank, undefined);
});

test('signed effects and unit-bearing leaves are retained without conversion invention', () => {
  const vehicle = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21});
  const nitro = vehicle.parts.nitroSys.find((part) => part.id === 'nitroSys_light1');
  assert.equal(nitro.primary_effects.weight, -45);
  assert.equal(nitro.effect_classification['nitro.nitro.topSpeedBoost'], 'nested_nitro');
  assert.equal(classifyEffectKey('accel.air'), 'unsupported_fold');
  const castIron = vehicle.parts.engine.find((part) => part.id === 'engine_overload');
  assert.ok(castIron.unsupported_effects.some((row) => row.key === 'accel.air'));
});

test('source identity mapping covers Shelby and A9-only P1', () => {
  const asec = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21});
  assert.equal(asec.car_id, 'ford-shelby-gt350r');
  const p1 = normalizeA9EvoDocument(shelbyA9Doc({info: {name: 'McLaren P1'}}), {displayName: 'McLaren P1'});
  assert.equal(p1.car_id, 'mclaren-p1');
  assert.equal(p1.eligibility.a9_only, true);
});

test('conflicting baselines keep separate bundles under merged_strict', () => {
  const asec = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 130});
  // Force Murciélago identity via rebuild with stock rank conflict against A9.
  const asecMurci = {
    ...asec,
    car_id: 'lamborghini-murcielago-lp-640-roadster',
    asec_id: 130,
    name: 'Lamborghini Murcielago LP 640 Roadster',
    stock: {...asec.stock, rank: 3934},
  };
  const a9Murci = {
    ...normalizeA9EvoDocument(shelbyA9Doc(), {displayName: 'Lamborghini Murcielago LP 640 Roadster'}),
    stock: {...asec.stock, rank: 3792},
  };
  // Bypass normalize identity by constructing doc vehicles directly.
  const doc = buildEvoReferenceDocument({
    asecVehicles: [asecMurci],
    a9Vehicles: [a9Murci],
    acquiredAt: 't0',
  });
  const row = doc.vehicles[0];
  assert.equal(row.compatibility.status, 'incompatible');
  const resolved = resolveEvoBundle(row, 'merged_strict');
  assert.equal(resolved.status, 'incompatible');
  assert.equal(resolved.combined, null);
  assert.ok(resolved.asec);
  assert.ok(resolved.a9garage);
});

test('asec_only and a9_only resolution remain available when bundles diverge', () => {
  const asec = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21});
  const a9 = normalizeA9EvoDocument(shelbyA9Doc(), {displayName: 'Ford Shelby GT350R'});
  const doc = buildEvoReferenceDocument({asecVehicles: [asec], a9Vehicles: [a9], acquiredAt: 't0'});
  const row = doc.vehicles[0];
  assert.notEqual(row.compatibility.status, 'identical');
  assert.equal(resolveEvoBundle(row, 'asec_only').status, 'ok');
  assert.equal(resolveEvoBundle(row, 'a9_only').status, 'ok');
  assert.equal(resolveEvoBundle(row, 'merged_strict').combined, null);
});

test('eligibility distinguishes personal flag from catalog capability for P1', () => {
  const result = reconcileEligibility({
    carId: 'mclaren-p1',
    cohortEvoSupported: false,
    hasAsecEvoBundle: false,
    hasA9EvoBundle: true,
    personalRawEvo: true,
  });
  assert.equal(result.status, 'unresolved_conflict');
  assert.equal(result.retained_catalog_capability, false);
  assert.equal(result.imported_personal_evo_flag, true);
  assert.equal(result.policy.do_not_overwrite_raw_evo, true);
  assert.equal(result.policy.do_not_promote_personal_flag_to_catalog_capability, true);
});

test('stock component distinction is preserved in legacy evo_parts rows', () => {
  const vehicle = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21});
  const rows = toLegacyEvoPartsRows(vehicle, {releaseId: 7});
  const stock = rows.find((row) => row.raw.source_part_id === 'engine_stock');
  const castIron = rows.find((row) => row.raw.source_part_id === 'engine_overload');
  assert.equal(stock.category, 'engine');
  assert.equal(stock.raw.stock, true);
  assert.equal(castIron.category, 'engine');
  assert.equal(castIron.raw.stock, false);
  assert.equal(rows.find((row) => row.raw.source_part_id === 'drivetrain_overload1').category, 'transmission');
});

test('unknown auxiliary effects are recorded; vehicle remains referenceable', () => {
  const doc = shelbyAsecDoc();
  doc.parts.specialPack.push({
    id: 'specialPack_mystery',
    type: 'normal',
    name: 'Mystery',
    effects: {weight: 10, rank: 25, mysteryStat: 9},
  });
  const vehicle = normalizeAsecEvoDocument(doc, {asecId: 21});
  const mystery = vehicle.parts.specialPack.find((part) => part.id === 'specialPack_mystery');
  assert.equal(mystery.effect_classification.mysteryStat, 'unknown');
  assert.equal(mystery.primary_effects.rank, 25);
  assert.ok(vehicle.parts.engine.length >= 1);
});

test('source version / schema compatibility gate rejects foreign schemas', () => {
  assert.throws(
    () => parseEvoReferenceDocument({schema: 'other', vehicles: []}),
    /Unsupported EVO reference schema/,
  );
});

test('coverage and conflict matrices list named splits', () => {
  const asec = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 272});
  const a9 = normalizeA9EvoDocument(
    shelbyA9Doc({
      parts: {
        ...shelbyAsecDoc().parts,
        drivetrain: [
          {id: 'drivetrain_stock', type: 'stock', name: 'Standard', effects: {}},
          {id: 'drivetrain_light', type: 'light', name: 'Lightweight', effects: {weight: -120, rank: 50, 'accel.ground': 1.25}},
        ],
      },
      stock: {...shelbyAsecDoc().stock},
    }),
    {displayName: 'Bugatti Chiron'},
  );
  // Rebuild with Chiron ids
  const asecChiron = {...asec, car_id: 'bugatti-chiron', asec_id: 272, name: 'Bugatti Chiron'};
  asecChiron.parts = {
    ...asecChiron.parts,
    drivetrain: [
      normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21}).parts.drivetrain[0],
      {
        ...normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21}).parts.drivetrain[1],
        id: 'drivetrain_light',
        primary_effects: {weight: 40, rank: 100, 'accel.ground': 1.25},
        effects: {weight: 40, rank: 100, 'accel.ground': 1.25},
      },
    ],
  };
  const doc = buildEvoReferenceDocument({asecVehicles: [asecChiron], a9Vehicles: [a9], acquiredAt: 't0'});
  const conflicts = sourceConflictMatrix(doc);
  assert.ok(conflicts.named_splits.some((row) => row.car_id === 'bugatti-chiron'));
  const coverage = acquisitionCoverageMatrix(doc);
  assert.equal(coverage.rows[0].merged_strict, 'incompatible');
});

test('identical bundles may resolve under merged_strict without fabricating fields', () => {
  const asec = normalizeAsecEvoDocument(shelbyAsecDoc(), {asecId: 21});
  const twin = structuredClone(asec);
  twin.provider = 'a9garage';
  twin.acquisition = {...twin.acquisition, provider: 'a9garage', display_name: 'Ford Shelby GT350R'};
  const compatibility = compareSourceBundles(asec, twin);
  assert.equal(compatibility.status, 'identical');
  const row = {
    car_id: asec.car_id,
    bundles: {asec, a9garage: twin},
    compatibility,
  };
  const resolved = resolveEvoBundle(row, 'merged_strict');
  assert.equal(resolved.status, 'ok');
  assert.equal(resolved.combined.provider, 'asec');
});
