/**
 * Personal Export (JSON / CSV / print). Builders are allowlisted and read
 * performance only through resolvePerformanceSnapshot.
 */
import './helpers/component-dom.js';
import assert from 'node:assert/strict';
import {after, before, describe, test} from 'node:test';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {createServer} from 'vite';
import {
  CSV_COLUMNS,
  EXPORT_FORMATS,
  EXPORT_SCHEMA,
  EXPORT_SCOPES,
  EXPORT_SOURCES,
  buildExportCsv,
  buildExportDocument,
  buildExportPrintHtml,
  buildExportVehicle,
  downloadBlob,
  escapeCsvCell,
  escapeHtml,
  openPrintReport,
  resolveExportState,
  selectExportCars,
  serializeExportJson,
} from '../src/garage-export.js';
import {clearSavedBuildResolutionCache} from '../src/saved-build-resolution.js';
import {setEvoReferenceIndex} from '../src/evo-reference-index.js';
import {buildEvoReferenceDocument, normalizeA9EvoDocument} from '../src/evo-reference.js';
import {useWorkspacePersistence} from '../src/use-workspace-persistence.js';
import {
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
  shelbyCar,
  shelbyCatalog,
  shelbyEvoConfiguration,
  shelbyEvoIndex,
  shelbyRaw,
} from './helpers/evo-shelby-fixture.js';

const SECRETS = [
  'SECRET_CSRF_DO_NOT_EXPORT',
  'SECRET_PASSWORD_DO_NOT_EXPORT',
  'SECRET_SESSION_DO_NOT_EXPORT',
  'SECRET_BUNDLE_DO_NOT_EXPORT',
  'SECRET_PROVIDER_DO_NOT_EXPORT',
  'SECRET_SELECTION_DO_NOT_EXPORT',
  'SECRET_WALLET_DO_NOT_EXPORT',
];

function withIndex(index, fn) {
  setEvoReferenceIndex(index);
  clearSavedBuildResolutionCache();
  try {
    return fn();
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }
}

function a9ShelbyIndex() {
  const doc = structuredClone(shelbyRaw());
  doc.parts.nitroSys[1].effects = {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 15.4};
  const a9 = normalizeA9EvoDocument(doc, {displayName: 'Ford Shelby GT350R', acquiredAt: 'fixture-t0'});
  const built = buildEvoReferenceDocument({a9Vehicles: [a9], acquiredAt: 'fixture-t0'});
  return {[SHELBY_ID]: built.vehicles[0]};
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return value;
}

function collectKeys(value, keys = new Set()) {
  if (value === null || typeof value !== 'object') return keys;
  for (const [key, child] of Object.entries(value)) {
    keys.add(key);
    collectKeys(child, keys);
  }
  return keys;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === ',') {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    if (ch === '\r') continue;
    cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return {
    header,
    records: body.map((cells) => Object.fromEntries(header.map((name, index) => [name, cells[index] ?? '']))),
  };
}

function exportShelby(car, index, options = {}) {
  return withIndex(index, () => buildExportVehicle(car, shelbyCatalog(), {
    estimateEnabled: false,
    workspaceEndpointPref: null,
    ...options,
  }));
}

function poisonedShelby() {
  const car = shelbyCar();
  car.raw.csrf = SECRETS[0];
  car.password = SECRETS[1];
  car.session = {token: SECRETS[2]};
  car.evo_configuration = {
    ...car.evo_configuration,
    reference_bundle: {doc: SECRETS[3]},
    reference_selection: {
      ...car.evo_configuration.reference_selection,
      secret: SECRETS[5],
    },
  };
  car.blueprintInventory = {
    balance: 4,
    observedStars: 5,
    recordedAt: '2026-01-01T00:00:00.000Z',
    provenance: 'operator_manual',
    keyOwned: false,
    secretWallet: SECRETS[6],
  };
  const catalog = shelbyCatalog();
  catalog[SHELBY_ID] = {
    ...catalog[SHELBY_ID],
    raw: {...catalog[SHELBY_ID].raw, provider_doc: SECRETS[4]},
  };
  return {car, catalog};
}

describe('garage export', {concurrency: 1}, () => {
  let server;
  let AppShell;
  let GarageExportDialog;
  before(async () => {
    server = await createServer({
      configFile: false,
      optimizeDeps: {noDiscovery: true},
      server: {middlewareMode: true, hmr: false, watch: null, ws: false},
    });
    ({AppShell} = await server.ssrLoadModule('/src/AppShell.jsx'));
    ({GarageExportDialog} = await server.ssrLoadModule('/src/GarageExportDialog.jsx'));
  });
  after(() => server?.close());

  test('schema constants and JSON document disclose that this is not a recovery format', () => {
    assert.equal(EXPORT_SCHEMA, 'garageledger-export-1');
    assert.deepEqual([...EXPORT_SCOPES], ['roster', 'unlocked', 'filtered', 'selection']);
    assert.deepEqual([...EXPORT_SOURCES], ['working_copy', 'durable']);
    assert.deepEqual([...EXPORT_FORMATS], ['json', 'csv', 'print']);
    const doc = buildExportDocument({
      vehicles: [{identity: {car_id: 'a'}}],
      meta: {
        exported_at: '2026-12-14T12:00:00.000Z',
        scope: 'roster',
        source: 'working_copy',
        workspace_revision: 3,
        workspace_id: 'ws-1',
        include_extended: true,
      },
    });
    assert.equal(doc.schema, EXPORT_SCHEMA);
    assert.equal(doc.exported_at, '2026-12-14T12:00:00.000Z');
    assert.equal(doc.scope, 'roster');
    assert.equal(doc.source, 'working_copy');
    assert.equal(doc.workspace_revision, 3);
    assert.equal(doc.workspace_id, 'ws-1');
    assert.equal(doc.vehicle_count, 1);
    assert.equal(doc.include_extended, true);
    assert.equal(doc.vehicles.length, 1);
    assert.match(doc.notes.join(' '), /not a full workspace recovery|re-import/i);
    const text = serializeExportJson(doc);
    assert.equal(text, JSON.stringify(doc, null, 2));
    assert.equal(JSON.parse(text).schema, EXPORT_SCHEMA);
  });

  test('CSV escaping is RFC4180 and blocks formula injection without rewriting signed numbers', () => {
    assert.equal(escapeCsvCell(null), '');
    assert.equal(escapeCsvCell(undefined), '');
    assert.equal(escapeCsvCell('=1+1'), "'=1+1");
    assert.equal(escapeCsvCell('+cmd'), "'+cmd");
    assert.equal(escapeCsvCell('@cmd'), "'@cmd");
    assert.equal(escapeCsvCell('-cmd'), "'-cmd");
    assert.equal(escapeCsvCell(' =CMD'), "' =CMD");
    assert.equal(escapeCsvCell(' =1+1'), "' =1+1");
    assert.equal(escapeCsvCell('\tcmd'), "'\tcmd");
    assert.equal(escapeCsvCell('\rcmd'), '"\'\rcmd"');
    assert.equal(escapeCsvCell('-7.00'), '-7.00');
    assert.equal(escapeCsvCell('+7.00'), '+7.00');
    assert.equal(escapeCsvCell(' -7.00'), ' -7.00');
    assert.equal(escapeCsvCell(-7), '-7');
    assert.equal(escapeCsvCell(-7.5), '-7.5');
    assert.equal(escapeCsvCell(0), '0');
    assert.equal(escapeCsvCell('say "hi", pal'), '"say ""hi"", pal"');
    const required = [
      'car_id', 'name', 'class', 'owned_stars', 'max_stars', 'locked',
      'top_speed_mph', 'top_speed_availability', 'top_speed_provenance',
      'acceleration', 'acceleration_availability',
      'handling', 'handling_availability',
      'nitro', 'nitro_availability',
      'rank', 'rank_availability', 'rank_provenance',
      'ground_top_speed_mph', 'ground_top_speed_availability', 'ground_top_speed_provenance',
      'maximum_air_speed_mph', 'maximum_air_speed_availability', 'maximum_air_speed_provenance',
      'corrected_real_air_mph', 'corrected_real_air_availability', 'corrected_real_air_provenance',
      'nitro_mode_normal_mph', 'nitro_mode_normal_availability',
      'nitro_mode_normal_boost_mph', 'nitro_mode_normal_gold_max_mph', 'nitro_mode_normal_evo_delta_mph',
    ];
    let last = -1;
    for (const name of required) {
      const index = CSV_COLUMNS.indexOf(name);
      assert.ok(index > last, `missing or out of order: ${name}`);
      last = index;
    }
    const vehicle = {
      identity: {car_id: 'x', name: '=1+1', class: 'D', owned_stars: 1, max_stars: 4, locked: false},
      performance_source: {recorded: null, snapshot: 'unavailable'},
      rank: {value: null, availability: 'unavailable', provenance: '-7.00', target: null, target_stars: null, target_availability: 'unavailable'},
      primary: {
        top_speed: {value: null, availability: 'unavailable', provenance: null},
        acceleration: {value: -7, availability: 'calculated', provenance: null},
        handling: {value: null, availability: 'unavailable', provenance: null},
        nitro: {value: null, availability: 'unavailable', provenance: null},
      },
      extended: {
        ground_top_speed: {value_mph: null, availability: 'unavailable', provenance: null},
        maximum_air_speed: {value_mph: null, availability: 'unavailable', provenance: null},
        corrected_real_air: {value_mph: null, availability: 'reference_only', provenance: 'evo_reference_only'},
        nitro_modes: [
          {mode: 'nitro', label: 'Normal', absolute_mph: null, boost_over_ground_mph: null, gold_max_mph: null, evo_delta_mph: null, availability: 'reference_only'},
        ],
      },
      investment: {installed_credits: null, remaining_credits: null, known_installed_credits: 0},
    };
    const full = parseCsv(buildExportCsv([vehicle], {includeExtended: true}));
    assert.deepEqual(full.header, [...CSV_COLUMNS]);
    assert.equal(full.records[0].name, "'=1+1");
    assert.equal(full.records[0].rank_provenance, '-7.00');
    assert.equal(full.records[0].acceleration, '-7');
    assert.equal(full.records[0].top_speed_mph, '');
    assert.equal(full.records[0].nitro, '');
    assert.equal(full.records[0].ground_top_speed_mph, '');
    assert.equal(full.records[0].corrected_real_air_mph, '');
    assert.equal(full.records[0].corrected_real_air_availability, 'reference_only');
    assert.equal(full.records[0].nitro_mode_normal_mph, '');
    assert.equal(full.records[0].investment_installed_credits, '');
    assert.equal(full.records[0].investment_known_installed_credits, '0');
    const compact = parseCsv(buildExportCsv([vehicle], {includeExtended: false}));
    assert.equal(compact.header.includes('ground_top_speed_mph'), false);
    assert.equal(compact.header.includes('top_speed_mph'), true);
    assert.equal(compact.header.includes('nitro_mode_normal_mph'), false);
  });

  test('print HTML escapes text, repeats thead, and adds the extended section only when requested', () => {
    assert.equal(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;');
    const vehicles = [
      {
        identity: {car_id: 'low', name: '<Low & Co>', class: 'B', owned_stars: 2, max_stars: 5, locked: false},
        rank: {value: 100, availability: 'manual', provenance: 'Manual'},
        completion: {tone: 'amber', label: 'Partial'},
        primary: {
          top_speed: {value: 10, availability: 'manual'},
          acceleration: {value: null, availability: 'unavailable'},
          handling: {value: 1, availability: 'manual'},
          nitro: {value: null, availability: 'unavailable'},
        },
      },
      {
        identity: {car_id: 'high', name: 'High', class: 'B', owned_stars: 4, max_stars: 5, locked: false},
        rank: {value: 200, availability: 'calculated', provenance: 'Calculated'},
        completion: {tone: 'green', label: 'Complete'},
        primary: {
          top_speed: {value: 20, availability: 'calculated'},
          acceleration: {value: 2, availability: 'calculated'},
          handling: {value: 3, availability: 'calculated'},
          nitro: {value: 4, availability: 'calculated'},
        },
        extended: {
          ground_top_speed: {value_mph: 20, availability: 'calculated', provenance: 'evo_tuned_calculated'},
          maximum_air_speed: {value_mph: 30, availability: 'calculated', provenance: 'evo_tuned_calculated'},
          corrected_real_air: {value_mph: null, availability: 'reference_only', provenance: 'evo_reference_only', note: 'not productized'},
          nitro_modes: [
            {mode: 'nitro', label: 'Normal', absolute_mph: 40, boost_over_ground_mph: 5, gold_max_mph: 35, evo_delta_mph: 1, availability: 'calculated'},
          ],
        },
      },
      {
        identity: {car_id: 'dee', name: 'Dee', class: 'D', owned_stars: 1, max_stars: 3, locked: false},
        rank: {value: 50, availability: 'imported', provenance: 'Imported'},
        primary: {
          top_speed: {value: null, availability: 'unavailable'},
          acceleration: {value: null, availability: 'unavailable'},
          handling: {value: null, availability: 'unavailable'},
          nitro: {value: null, availability: 'unavailable'},
        },
      },
    ];
    const meta = {
      exported_at: '2026-12-14T12:00:00.000Z',
      source: 'working_copy',
      scope: 'roster',
      includeExtended: false,
    };
    const compact = buildExportPrintHtml(vehicles, meta);
    assert.match(compact, /Print \/ Save as PDF/);
    assert.match(compact, /working_copy/);
    assert.match(compact, /roster/);
    assert.match(compact, /2026-12-14/);
    assert.match(compact, /table-header-group/);
    assert.match(compact, /@media print/);
    assert.match(compact, /&lt;Low &amp; Co&gt;/);
    assert.doesNotMatch(compact, /<Low & Co>/);
    assert.doesNotMatch(compact, /<img/i);
    assert.equal(compact.includes('Corrected real air'), false);
    const ids = [...compact.matchAll(/data-car-id="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(ids, ['dee', 'high', 'low']);
    const detailed = buildExportPrintHtml(vehicles, {...meta, includeExtended: true});
    assert.match(detailed, /Corrected real air/);
    assert.match(detailed, /reference_only/);
    assert.match(detailed, /Normal/);
    assert.doesNotMatch(detailed, />0</);
  });

  test('EVO-active export completion matches Collection package tone; EVO stays in evo section', () => {
    const asec = exportShelby(poisonedShelby().car, shelbyEvoIndex());
    assert.equal(asec.completion.kind, 'gold_max');
    assert.equal(asec.completion.tone, 'gold');
    assert.equal(asec.completion.label, 'Gold-max complete');
    assert.notEqual(asec.completion.kind, 'evo_tuned');
    assert.equal(asec.evo.active_mode, 'evo');
    assert.equal(asec.evo.incomplete, false);
  });

  test('ASEC calculated export keeps distinct absolutes; A9 Lab nitro is calculated and real air stays reference-only', () => {
    const asec = exportShelby(poisonedShelby().car, shelbyEvoIndex());
    assert.equal(asec.extended.ground_top_speed.availability, 'calculated');
    assert.equal(typeof asec.extended.ground_top_speed.value_mph, 'number');
    assert.equal(asec.extended.maximum_air_speed.availability, 'calculated');
    assert.equal(asec.extended.corrected_real_air.availability, 'calculated');
    assert.notEqual(asec.extended.ground_top_speed.value_mph, asec.extended.maximum_air_speed.value_mph);
    assert.notEqual(asec.extended.maximum_air_speed.value_mph, asec.extended.corrected_real_air.value_mph);
    const normal = asec.extended.nitro_modes.find((row) => row.mode === 'nitro');
    assert.equal(normal.availability, 'calculated');
    assert.equal(typeof normal.absolute_mph, 'number');
    assert.equal(typeof normal.gold_max_mph, 'number');
    assert.notEqual(normal.absolute_mph, normal.gold_max_mph);
    assert.ok(normal.absolute_mph > asec.extended.ground_top_speed.value_mph);
    assert.equal(asec.primary.top_speed.value, asec.extended.ground_top_speed.value_mph);
    assert.equal(asec.primary.top_speed.availability, 'calculated');
    assert.equal(asec.evo.active_mode, 'evo');
    assert.equal(asec.evo.provider, 'asec');
    assert.equal(asec.evo.release_id, null);
    assert.equal(asec.evo.incomplete, false);
    assert.equal(asec.evo.equipped.engine, 'engine_overload');
    assert.equal(typeof asec.evo.archetype.value, 'string');
    assert.equal(asec.evo.archetype.availability, 'calculated');
    assert.ok(asec.evo.deltas.some((row) => row.key === 'rank' && typeof row.delta === 'number' && row.availability === 'calculated'));
    assert.equal(asec.identity.car_id, SHELBY_ID);
    assert.equal(asec.identity.locked, false);
    assert.equal(asec.package.parts.top_speed.epic, 2);
    assert.equal(typeof asec.package.kind, 'string');
    assert.equal(asec.blueprints.balance, 4);
    assert.equal(asec.blueprints.provenance, 'operator_manual');
    assert.equal(typeof asec.investment.installed_credits === 'number' || asec.investment.installed_credits === null, true);
    const dumped = JSON.stringify(asec);
    for (const secret of SECRETS) assert.equal(dumped.includes(secret), false, secret);
    assert.equal(dumped.includes('asec.tools'), false);
    const pinned = shelbyCar();
    pinned.evo_configuration = {
      ...pinned.evo_configuration,
      reference_selection: {
        ...pinned.evo_configuration.reference_selection,
        release_id: '42',
        secret: SECRETS[5],
      },
    };
    const pinnedVehicle = exportShelby(pinned, shelbyEvoIndex());
    assert.equal(pinnedVehicle.evo.release_id, '42');
    assert.equal(JSON.stringify(pinnedVehicle).includes(SECRETS[5]), false);
    assert.equal(pinnedVehicle.extended.ground_top_speed.value_mph, null);
    assert.equal(pinnedVehicle.extended.ground_top_speed.availability, 'unavailable');
    const keys = collectKeys(asec);
    for (const banned of ['csrf', 'password', 'session', 'catalog', 'bundles', 'reference_bundle', 'provider_doc', 'secretWallet', 'upgrade_costs']) {
      assert.equal(keys.has(banned), false, banned);
    }

    const a9 = exportShelby(shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: 'a9garage'})}), a9ShelbyIndex());
    assert.equal(a9.extended.ground_top_speed.availability, 'calculated');
    assert.equal(a9.extended.corrected_real_air.availability, 'reference_only');
    assert.equal(a9.extended.corrected_real_air.value_mph, null);
    for (const row of a9.extended.nitro_modes) {
      assert.equal(row.availability, 'calculated');
      assert.equal(row.absolute_mph, 198);
      assert.equal(typeof row.boost_over_ground_mph, 'number');
      assert.equal(row.gold_max_mph, 194.5);
      assert.equal(typeof row.evo_delta_mph, 'number');
    }
    assert.equal(a9.evo.provider, 'a9garage');
    assert.ok(!a9.evo.deltas.some((row) => row.availability === 'reference_only'));
  });

  test('Standard partial, incomplete EVO, manual, and imported keep unknown distinct from zero', () => {
    const standard = exportShelby(shelbyCar({evoConfiguration: null, raw: {evo: false}}), null);
    assert.equal(typeof standard.extended.ground_top_speed.value_mph, 'number');
    assert.equal(standard.extended.maximum_air_speed.value_mph, null);
    assert.equal(standard.extended.maximum_air_speed.availability, 'unavailable');
    assert.ok(standard.extended.nitro_modes.every((row) => row.absolute_mph == null && row.availability === 'unavailable'));
    assert.notEqual(standard.primary.acceleration.value, 0);

    const incomplete = exportShelby(shelbyCar({evoConfiguration: shelbyEvoConfiguration({
      equipped: {...CAST_IRON_EQUIPPED, engine: null},
    })}), shelbyEvoIndex());
    assert.equal(incomplete.evo.incomplete, true);
    assert.equal(incomplete.extended.ground_top_speed.value_mph, null);
    assert.equal(incomplete.extended.ground_top_speed.availability, 'unavailable');
    assert.equal(incomplete.rank.value, null);
    assert.notEqual(incomplete.rank.value, 0);
    assert.notEqual(incomplete.rank.value, 2548);
    assert.ok(incomplete.extended.nitro_modes.every((row) => row.absolute_mph == null));
    assert.equal(incomplete.evo.deltas.length, 0);

    const manual = {
      active: true,
      revision: 2,
      class: 'A',
      maxStars: 4,
      raw: {
        carId: 'manual-1',
        car: 'Manual Car',
        star: 3,
        locked: false,
        performance_source: 'manual',
        manual_performance: {
          rank: 2100,
          top_speed_mph: 150.5,
          acceleration: 60.25,
          handling: 40.5,
          nitro: null,
          configuration_revision: 2,
        },
      },
      parts: {},
    };
    const manualVehicle = buildExportVehicle(manual, {}, {});
    assert.equal(manualVehicle.performance_source.recorded, 'manual');
    assert.equal(manualVehicle.primary.top_speed.value, 150.5);
    assert.equal(manualVehicle.primary.top_speed.availability, 'manual');
    assert.equal(manualVehicle.primary.nitro.value, null);
    assert.notEqual(manualVehicle.primary.nitro.value, 0);
    assert.equal(manualVehicle.rank.value, 2100);
    assert.match(String(manualVehicle.rank.provenance || manualVehicle.primary.top_speed.provenance || ''), /manual/i);

    const imported = {
      active: true,
      revision: 0,
      class: 'C',
      maxStars: 5,
      raw: {
        carId: 'imported-1',
        car: 'Imported Car',
        star: 2,
        locked: false,
        performance_source: 'imported',
        manualRank: 1111,
      },
      parts: {},
    };
    const importedVehicle = buildExportVehicle(imported, {
      'imported-1': {car_id: 'imported-1', class: 'C', max_stars: 5, max_stats: {rank: 9999, top_speed_mph: 186}},
    }, {});
    assert.equal(importedVehicle.performance_source.recorded, 'imported');
    assert.equal(importedVehicle.primary.top_speed.value, null);
    assert.notEqual(importedVehicle.primary.top_speed.value, 0);
    assert.notEqual(importedVehicle.primary.top_speed.value, 186);
    assert.notEqual(importedVehicle.rank.value, 9999);
    assert.equal(importedVehicle.investment.installed_credits, null);
  });

  test('scopes, includeExtended, and durable source never fall back or mutate inputs', () => {
    const active = {active: true, raw: {carId: 'a', locked: false}};
    const inactive = {active: false, raw: {carId: 'b', locked: true}};
    const softRemoved = {active: false, raw: {carId: 'd', locked: false}};
    const activeLocked = {active: true, raw: {carId: 'c', locked: true}};
    const cars = [active, inactive, activeLocked, softRemoved];
    assert.deepEqual(selectExportCars({scope: 'roster', cars}).cars.map((car) => car.raw.carId), ['a', 'c']);
    assert.deepEqual(selectExportCars({scope: 'unlocked', cars}).cars.map((car) => car.raw.carId), ['a']);
    assert.deepEqual(selectExportCars({scope: 'filtered', cars, filteredCars: [inactive]}).cars, [inactive]);
    assert.deepEqual(selectExportCars({scope: 'selection', cars, selectionIds: ['c', 'missing', 'd']}).cars, [activeLocked]);
    assert.equal(selectExportCars({scope: 'roster', cars: [inactive]}).emptyReason, 'roster_empty');
    assert.equal(selectExportCars({scope: 'unlocked', cars: [inactive, softRemoved, activeLocked]}).emptyReason, 'unlocked_empty');
    assert.equal(selectExportCars({scope: 'filtered', cars, filteredCars: []}).emptyReason, 'filtered_empty');
    assert.equal(selectExportCars({scope: 'filtered', cars, filteredCars: null}).emptyReason, 'filtered_unavailable');
    assert.equal(selectExportCars({scope: 'selection', cars, selectionIds: []}).emptyReason, 'selection_empty');
    assert.equal(selectExportCars({scope: 'selection', cars, selectionIds: ['d']}).emptyReason, 'selection_empty');

    const {car, catalog} = poisonedShelby();
    const before = structuredClone(car);
    const beforeCatalog = structuredClone(catalog);
    const frozen = deepFreeze(structuredClone(car));
    const compact = withIndex(shelbyEvoIndex(), () => buildExportVehicle(frozen, catalog, {includeExtended: false}));
    assert.equal(Object.hasOwn(compact, 'extended'), false);
    assert.equal(compact.evo.deltas, undefined);
    const full = withIndex(shelbyEvoIndex(), () => buildExportVehicle(car, catalog, {includeExtended: true, includeInvestment: false, includeBlueprints: false}));
    assert.equal(Object.hasOwn(full, 'extended'), true);
    assert.equal(Object.hasOwn(full, 'investment'), false);
    assert.equal(Object.hasOwn(full, 'blueprints'), false);
    assert.deepEqual(car, before);
    assert.deepEqual(catalog, beforeCatalog);

    const workingCopy = {cars: [{raw: {carId: 'wc'}}], marker: 'working'};
    const durable = {cars: [{raw: {carId: 'pg'}}], marker: 'durable'};
    const blocked = resolveExportState({source: 'durable', workingCopy, durableState: durable, durableAvailable: false, durableRevision: 4});
    assert.equal(blocked.ok, false);
    assert.equal(blocked.state, undefined);
    assert.notEqual(blocked.reason, undefined);
    const missing = resolveExportState({source: 'durable', workingCopy, durableState: null, durableAvailable: true});
    assert.equal(missing.ok, false);
    const chosen = resolveExportState({source: 'durable', workingCopy, durableState: durable, durableAvailable: true, durableRevision: 9});
    assert.equal(chosen.ok, true);
    assert.equal(chosen.state, durable);
    assert.equal(chosen.revision, 9);
    const wc = resolveExportState({source: 'working_copy', workingCopy, durableState: durable, durableAvailable: true, durableRevision: 9});
    assert.equal(wc.state, workingCopy);
  });

  test('download helpers never claim a PDF file and report a blocked print window', () => {
    const created = [];
    const revoked = [];
    const clicks = [];
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const originalOpen = window.open;
    const originalClick = window.HTMLAnchorElement.prototype.click;
    URL.createObjectURL = (blob) => {
      created.push(blob);
      return 'blob:export-test';
    };
    URL.revokeObjectURL = (url) => revoked.push(url);
    window.URL.createObjectURL = URL.createObjectURL;
    window.URL.revokeObjectURL = URL.revokeObjectURL;
    window.HTMLAnchorElement.prototype.click = function click() {
      clicks.push(this.download);
    };
    try {
      const saved = downloadBlob('{"ok":true}', 'garageledger-export.json', 'application/json');
      assert.equal(saved.ok, true);
      assert.equal(clicks[0], 'garageledger-export.json');
      assert.equal(created.length, 1);
      window.open = () => null;
      const blocked = openPrintReport('<html><title>Print / Save as PDF</title></html>');
      assert.deepEqual(blocked, {ok: false, reason: 'popup_blocked'});
      window.open = () => ({
        addEventListener(type, fn) { if (type === 'load') fn(); },
        focus() {},
        print() {},
      });
      const opened = openPrintReport('<html><title>Print / Save as PDF</title></html>');
      assert.equal(opened.ok, true);
      assert.equal(opened.pdf, undefined);
    } finally {
      window.HTMLAnchorElement.prototype.click = originalClick;
      window.open = originalOpen;
      if (originalCreate) URL.createObjectURL = originalCreate;
      if (originalRevoke) URL.revokeObjectURL = originalRevoke;
    }
  });

  test('Export dialog defaults to simplified garage list and hides extended until full', () => {
    const unlocked = {active: true, raw: {carId: 'a', car: 'Alpha', locked: false, star: 1}, class: 'D', parts: {}};
    const locked = {active: false, raw: {carId: 'b', car: 'Beta', locked: true, star: 0}, class: 'D', parts: {}};
    const markup = renderToStaticMarkup(createElement(GarageExportDialog, {
      open: true,
      cars: [unlocked, locked],
      filteredCars: [unlocked],
      selectionIds: [],
      workingCopy: {cars: [unlocked, locked], imports: []},
      durableState: null,
      durableAvailable: false,
      durableRevision: null,
      workspaceDirty: false,
      catalog: {},
      workspaceId: 'ws',
      onClose() {},
    }));
    assert.match(markup, /Selected:\s*1 vehicle/i);
    assert.match(markup, /Source:\s*Working copy/i);
    assert.match(markup, /Scope:\s*Entire roster/i);
    assert.match(markup, /Simplified garage list/);
    assert.match(markup, /Full analysis export \(garageledger-export-1\)/);
    assert.match(markup, /Detail:\s*Simplified garage list/i);
    assert.match(markup, /1 locked \(inactive\) excluded/i);
    assert.doesNotMatch(markup, /Include detailed speed and nitro/);
    assert.match(markup, /Simplified garage list fields only/);
  });

  test('Export dialog chooses scope and source without persisting', async () => {
    const car = {active: true, raw: {carId: 'a', car: 'Alpha', locked: false, star: 1}, class: 'D', parts: {}};
    const dirty = renderToStaticMarkup(createElement(GarageExportDialog, {
      open: true,
      cars: [car],
      filteredCars: [],
      selectionIds: [],
      workingCopy: {cars: [car]},
      durableState: null,
      durableAvailable: false,
      durableRevision: null,
      workspaceDirty: true,
      catalog: {},
      workspaceId: 'ws',
      onClose() {},
      commit() { throw new Error('export must not commit'); },
    }));
    assert.match(dirty, /JSON/);
    assert.match(dirty, /CSV/);
    assert.match(dirty, /Print \/ Save as PDF/);
    assert.match(dirty, /Working copy/);
    assert.match(dirty, /Durable/);
    assert.match(dirty, /No durable/);
    assert.match(dirty, /unsaved/i);
    assert.match(dirty, /Selected:\s*1 vehicle/i);
    assert.match(dirty, /current filters match no cars/i);

    const clicks = [];
    const puts = [];
    const previousFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(init?.method || 'GET').toUpperCase() === 'PUT') puts.push(String(url));
      return {ok: true, status: 200, text: async () => '{}'};
    };
    window.URL.createObjectURL = () => 'blob:dialog';
    window.URL.revokeObjectURL = () => {};
    const originalClick = window.HTMLAnchorElement.prototype.click;
    window.HTMLAnchorElement.prototype.click = function click() { clicks.push(this.download); };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let commits = 0;
    try {
      await act(async () => {
        root.render(createElement(GarageExportDialog, {
          open: true,
          cars: [car],
          filteredCars: [car],
          selectionIds: ['a'],
          workingCopy: {cars: [car]},
          durableState: {cars: [car]},
          durableAvailable: true,
          durableRevision: 2,
          workspaceDirty: false,
          catalog: {},
          workspaceId: 'ws',
          onClose() {},
          commit() { commits += 1; },
        }));
      });
      const confirm = [...host.querySelectorAll('button')].find((button) => button.textContent.includes('Confirm export'));
      assert.ok(confirm);
      assert.equal(confirm.disabled, false);
      await act(async () => { confirm.click(); });
      assert.equal(commits, 0);
      assert.deepEqual(puts, []);
      assert.equal(clicks.length, 1);
      assert.match(clicks[0], /^garageledger-garage-list-.*\.json$/);
      const status = host.querySelector('[role="status"]');
      assert.ok(status);
      assert.match(status.textContent, /Downloaded garage list JSON for 1 vehicle/i);
      assert.ok(host.querySelector('dialog'), 'dialog stays open for confirmation');

      const fullRadio = host.querySelector('input[name="export-detail"][value="full"]');
      assert.ok(fullRadio);
      await act(async () => { fullRadio.click(); });
      assert.match(host.textContent, /Include detailed speed and nitro/);
      clicks.length = 0;
      await act(async () => { confirm.click(); });
      assert.equal(clicks.length, 1);
      assert.match(clicks[0], /^garageledger-export-.*\.json$/);
      assert.match(host.querySelector('[role="status"]').textContent, /Downloaded full analysis JSON for 1 vehicle/i);
    } finally {
      window.HTMLAnchorElement.prototype.click = originalClick;
      globalThis.fetch = previousFetch;
      await act(async () => root.unmount());
      host.remove();
    }
  });

  test('shell keeps Backup JSON and adds Export beside it', async () => {
    const calls = {backup: 0, export: 0};
    const html = renderToStaticMarkup(createElement(AppShell, {
      page: 'Home',
      pages: ['Home'],
      onNav() {},
      saveChip: {label: 'Saved', state: 'saved', title: 'Saved'},
      onBackup() { calls.backup += 1; },
      onExport() { calls.export += 1; },
      bannerKind: 'none',
      workspaceId: 'ws',
      notice: '',
      children: null,
    }));
    assert.match(html, /↓ Backup JSON/);
    assert.match(html, /↓ Export/);
    assert.ok(html.indexOf('↓ Export') < html.indexOf('↓ Backup JSON'));
    const main = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
    assert.match(main, /onBackup=\{\(\)=>download\(state,/);
    window.scrollTo = () => {};
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(createElement(AppShell, {
          page: 'Home',
          pages: ['Home'],
          onNav() {},
          saveChip: {label: 'Saved', state: 'saved', title: 'Saved'},
          onBackup() { calls.backup += 1; },
          onExport() { calls.export += 1; },
          bannerKind: 'none',
          workspaceId: 'ws',
          children: null,
        }));
      });
      const button = (label) => [...host.querySelectorAll('button')].find((node) => node.textContent.trim() === label);
      await act(async () => { button('↓ Export').click(); });
      await act(async () => { button('↓ Backup JSON').click(); });
      assert.equal(calls.export, 1);
      assert.equal(calls.backup, 1);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  test('successful hydrate and save acknowledgement retain a cloned durable snapshot', async () => {
    const serverState = {
      schema: 'garageledger-1',
      cars: [{
        raw: {carId: 'durable-car', car: 'Durable', locked: false, star: 2},
        revision: 0,
        current: null,
        status: 'missing',
        history: [],
        class: 'C',
        maxStars: 4,
        build: 'Unknown',
        parts: {},
        evoParts: {},
        active: true,
      }],
      imports: [],
      catalog: {},
    };
    const previousFetch = globalThis.fetch;
    let fail = false;
    globalThis.fetch = async () => {
      if (fail) throw new Error('hydrate failed');
      return {ok: true, status: 200, text: async () => JSON.stringify({revision: 7, state: serverState})};
    };
    const sink = {current: null};
    const storageKey = `gl-test-durable-${Date.now()}`;
    const setNotice = () => {};
    function Probe() {
      sink.current = useWorkspacePersistence({
        apiBase: 'http://durable.test',
        session: null,
        localOwner: 'owner-durable',
        workspaceId: null,
        storageKey,
        setNotice,
      });
      return null;
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => { root.render(createElement(Probe)); });
      for (let i = 0; i < 20 && !sink.current?.durableAvailable; i++) {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 15)); });
      }
      assert.equal(sink.current.durableAvailable, true);
      assert.equal(sink.current.lastDurableState.cars[0].raw.car, 'Durable');
      serverState.cars[0].raw.car = 'MUTATED SERVER';
      assert.equal(sink.current.lastDurableState.cars[0].raw.car, 'Durable');
      const edited = structuredClone(sink.current.state);
      edited.cars[0].raw.car = 'Edited';
      await act(async () => { sink.current.commit(edited); });
      await act(async () => { sink.current.database.acknowledgePostgresSave(8, {}); });
      assert.equal(sink.current.lastDurableState.cars[0].raw.car, 'Edited');
      sink.current.state.cars[0].raw.car = 'Working copy after ack';
      assert.equal(sink.current.lastDurableState.cars[0].raw.car, 'Edited');
      fail = true;
      await act(async () => { sink.current.retryHydrate(); });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
      assert.equal(sink.current.lastDurableState.cars[0].raw.car, 'Edited');
      await act(async () => { sink.current.database.onServerDeleted(); });
      assert.equal(sink.current.lastDurableState, null);
      assert.equal(sink.current.durableAvailable, false);
    } finally {
      globalThis.fetch = previousFetch;
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
