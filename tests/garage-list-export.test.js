/**
 * Simplified garage list export (garageledger-garage-list-1).
 * Shared projection feeds JSON and CSV; full garageledger-export-1 is unchanged.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {
  GARAGE_LIST_COLUMNS,
  GARAGE_LIST_SCHEMA,
  buildGarageListCsv,
  buildGarageListDocument,
  buildGarageListSummary,
  projectGarageListRow,
  projectGarageListRows,
  serializeGarageListJson,
} from '../src/garage-list-export.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(ROOT, 'fixtures/export/rev81-variant-c-garage-list.json');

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
          i++;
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
  return rows;
}

function vehicleStub(overrides = {}) {
  const base = {
    identity: {
      car_id: 'stub-car',
      name: 'Stub Car',
      class: 'B',
      owned_stars: 4,
      max_stars: 5,
      locked: false,
    },
    package: {
      parts: {
        top_speed: {stage: 10, common: 4, rare: 2, epic: 1},
        acceleration: {stage: 10, common: 4, rare: 2, epic: 0},
        handling: {stage: 10, common: 4, rare: 2, epic: 2},
        nitro: {stage: 10, common: 4, rare: 2, epic: 3},
      },
    },
    rank: {value: 3000, target: 3100},
    primary: {
      top_speed: {value: 200.123},
      acceleration: {value: 80.126},
      handling: {value: 70.124},
      nitro: {value: 60.125},
    },
    extended: {
      ground_top_speed: {value_mph: 201.156},
      nitro_modes: [
        {mode: 'nitro', absolute_mph: 210.4},
        {mode: 'explosive', absolute_mph: 215.9},
        {mode: 'perfect', absolute_mph: null},
        {mode: 'shock', absolute_mph: 212.1},
      ],
    },
  };
  return structuredClone({
    ...base,
    ...overrides,
    identity: {...base.identity, ...(overrides.identity || {})},
    package: {...base.package, ...(overrides.package || {})},
    rank: {...base.rank, ...(overrides.rank || {})},
    primary: {...base.primary, ...(overrides.primary || {})},
    extended: overrides.extended === null ? null : {...base.extended, ...(overrides.extended || {})},
  });
}

describe('garageledger-garage-list-1 projection', () => {
  test('schema id is versioned and distinct from export-1', () => {
    assert.equal(GARAGE_LIST_SCHEMA, 'garageledger-garage-list-1');
    assert.deepEqual(GARAGE_LIST_COLUMNS, [
      'class',
      'car_name_as_visible',
      'current_rank',
      'max_rank_as_shown',
      'stars',
      'top_speed_mph',
      'acceleration',
      'handling',
      'nitro',
      'best_nitro_speed_mph',
      'eip_top_speed',
      'eip_acceleration',
      'eip_handling',
      'eip_nitro',
    ]);
  });

  test('maps fields, rounds, preserves zeros, and takes max nitro absolute mph', () => {
    const row = projectGarageListRow(vehicleStub());
    assert.equal(row.class, 'B');
    assert.equal(row.car_name_as_visible, 'Stub Car');
    assert.equal(row.current_rank, 3000);
    assert.equal(row.max_rank_as_shown, 3100);
    assert.equal(row.stars, 4);
    assert.equal(row.top_speed_mph, 201.2);
    assert.equal(row.acceleration, 80.13);
    assert.equal(row.handling, 70.12);
    assert.equal(row.nitro, 60.13);
    assert.equal(row.best_nitro_speed_mph, 215.9);
    assert.equal(row.eip_top_speed, 1);
    assert.equal(row.eip_acceleration, 0);
    assert.equal(row.eip_handling, 2);
    assert.equal(row.eip_nitro, 3);
  });

  test('does not clamp current rank above owned-star target (EVO case)', () => {
    const row = projectGarageListRow(vehicleStub({
      rank: {value: 5205, target: 4755},
    }));
    assert.equal(row.current_rank, 5205);
    assert.equal(row.max_rank_as_shown, 4755);
  });

  test('preserves null for missing rank, nitro modes, and missing EIP parts', () => {
    const row = projectGarageListRow(vehicleStub({
      rank: {value: null, target: 2948},
      package: {parts: null},
      extended: {
        ground_top_speed: {value_mph: null},
        nitro_modes: [
          {mode: 'nitro', absolute_mph: null},
          {mode: 'explosive', absolute_mph: null},
        ],
      },
      primary: {
        top_speed: {value: null},
        acceleration: {value: null},
        handling: {value: null},
        nitro: {value: null},
      },
    }));
    assert.equal(row.current_rank, null);
    assert.equal(row.max_rank_as_shown, 2948);
    assert.equal(row.top_speed_mph, null);
    assert.equal(row.acceleration, null);
    assert.equal(row.best_nitro_speed_mph, null);
    assert.equal(row.eip_top_speed, null);
    assert.equal(row.eip_acceleration, null);
  });

  test('falls back to primary top speed when ground extended is absent', () => {
    const row = projectGarageListRow(vehicleStub({
      extended: {ground_top_speed: null, nitro_modes: []},
      primary: {
        top_speed: {value: 188.66},
        acceleration: {value: 70},
        handling: {value: 60},
        nitro: {value: 50},
      },
    }));
    assert.equal(row.top_speed_mph, 188.7);
    assert.equal(row.best_nitro_speed_mph, null);
  });

  test('sorts by class order, rank desc, missing ranks last, car_id tie-break', () => {
    const rows = projectGarageListRows([
      vehicleStub({identity: {car_id: 'b-low', name: 'B Low', class: 'B'}, rank: {value: 1000, target: 1000}}),
      vehicleStub({identity: {car_id: 's-hi', name: 'S High', class: 'S'}, rank: {value: 5000, target: 5000}}),
      vehicleStub({identity: {car_id: 'b-missing', name: 'B Missing', class: 'B'}, rank: {value: null, target: 2000}}),
      vehicleStub({identity: {car_id: 'b-hi-z', name: 'B High Z', class: 'B'}, rank: {value: 4000, target: 4000}}),
      vehicleStub({identity: {car_id: 'b-hi-a', name: 'B High A', class: 'B'}, rank: {value: 4000, target: 4000}}),
      vehicleStub({identity: {car_id: 'd-car', name: 'D Car', class: 'D'}, rank: {value: 1500, target: 1500}}),
    ]);
    assert.deepEqual(rows.map((r) => r.car_name_as_visible), [
      'D Car',
      'B High A',
      'B High Z',
      'B Low',
      'B Missing',
      'S High',
    ]);
  });

  test('summary is derived from rows, not hardcoded', () => {
    const noNitro = {ground_top_speed: {value_mph: 100}, nitro_modes: []};
    const rows = projectGarageListRows([
      vehicleStub({
        identity: {car_id: 'a', name: 'Alpha', class: 'S'},
        rank: {value: 100, target: 100},
        primary: {acceleration: {value: 10}, handling: {value: 1}, nitro: {value: 1}, top_speed: {value: 1}},
        extended: noNitro,
      }),
      vehicleStub({
        identity: {car_id: 'b', name: 'Beta', class: 'S'},
        rank: {value: 200, target: 200},
        primary: {acceleration: {value: 20}, handling: {value: 1}, nitro: {value: 1}, top_speed: {value: 1}},
        extended: noNitro,
      }),
      vehicleStub({
        identity: {car_id: 'c', name: 'Gamma', class: 'A'},
        rank: {value: null, target: 50},
        primary: {acceleration: {value: null}, handling: {value: 1}, nitro: {value: 1}, top_speed: {value: 1}},
        extended: {ground_top_speed: {value_mph: 100}, nitro_modes: [{absolute_mph: 111}]},
      }),
    ]);
    const summary = buildGarageListSummary(rows);
    assert.equal(summary.total_cars, 3);
    assert.equal(summary.unique_car_names, 3);
    assert.equal(summary.top_5_combined_rank, 300);
    assert.deepEqual(summary.top_5_cars, ['Beta', 'Alpha']);
    assert.equal(summary.average_acceleration, 15);
    assert.equal(summary.cars_with_rank, 2);
    assert.equal(summary.cars_missing_rank, 1);
    assert.equal(summary.cars_with_best_nitro_speed, 1);
    assert.equal(summary.class_counts.S, 2);
    assert.equal(summary.class_counts.A, 1);
  });

  test('JSON and CSV share identical field values for every vehicle', () => {
    const vehicles = [
      vehicleStub({identity: {car_id: 'comma', name: 'Car, "Quoted"', class: 'C'}}),
      vehicleStub({
        identity: {car_id: 'formula', name: '=CMD()', class: 'D'},
        rank: {value: null, target: 100},
        package: {parts: {top_speed: {epic: 0}, acceleration: {epic: 0}, handling: {epic: 0}, nitro: {epic: 0}}},
        extended: {ground_top_speed: {value_mph: 100}, nitro_modes: []},
      }),
    ];
    const rows = projectGarageListRows(vehicles);
    const doc = buildGarageListDocument({
      cars: rows,
      meta: {
        exported_at: '2026-12-16T00:00:00.000Z',
        scope: 'roster',
        source: 'durable',
        workspace_revision: 81,
        workspace_id: 'account:test',
      },
    });
    assert.equal(doc.schema, GARAGE_LIST_SCHEMA);
    assert.equal(doc.vehicle_count ?? doc.summary_as_shown.total_cars, 2);
    assert.match(doc.notes.join(' '), /owned-star reference/i);
    assert.match(doc.notes.join(' '), /not a full workspace recovery|not a backup/i);

    const csv = buildGarageListCsv(rows);
    const parsed = parseCsv(csv);
    assert.deepEqual(parsed[0], [...GARAGE_LIST_COLUMNS]);
    assert.equal(parsed.length - 1, rows.length);

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const cells = parsed[i + 1];
      for (let c = 0; c < GARAGE_LIST_COLUMNS.length; c++) {
        const key = GARAGE_LIST_COLUMNS[c];
        const raw = cells[c];
        const expected = row[key];
        if (expected == null) {
          assert.equal(raw, '', `${key} should be empty CSV for null`);
        } else if (key === 'car_name_as_visible' && /^[=+\-@]/.test(String(expected))) {
          // Spreadsheet formula guard prefixes a leading apostrophe in CSV only.
          assert.equal(raw, `'${expected}`, `${key} CSV formula guard`);
        } else {
          assert.equal(raw, String(expected), `${key} CSV parity`);
        }
      }
    }
    assert.ok(csv.includes('"Car, ""Quoted"""') || csv.includes('Car, "Quoted"'));
    assert.match(csv, /'=CMD\(\)/);
    const json = JSON.parse(serializeGarageListJson(doc));
    assert.equal(json.cars.length, 2);
    assert.deepEqual(json.cars[0], rows[0]);
  });
});

describe('Rev 81 Variant C acceptance fixture', () => {
  test('matches frozen simplified garage list expectations', () => {
    const golden = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    assert.equal(golden.cars.length, 276);
    assert.equal(new Set(golden.cars.map((c) => c.car_name_as_visible)).size, 276);

    const summary = buildGarageListSummary(golden.cars);
    assert.equal(summary.total_cars, 276);
    assert.deepEqual(summary.class_counts, {D: 41, C: 54, B: 69, A: 57, S: 55});
    assert.equal(summary.cars_with_rank, 274);
    assert.equal(summary.cars_missing_rank, 2);
    assert.equal(summary.cars_with_best_nitro_speed, 15);
    assert.equal(summary.top_5_combined_rank, 25240);
    assert.equal(summary.average_acceleration, 78.47);

    const missing = golden.cars.filter((c) => c.current_rank == null).map((c) => c.car_name_as_visible).sort();
    assert.deepEqual(missing, ['Chevrolet Corvette C7.R', 'Ferrari F40']);

    // Re-sort golden cars through projector sort path via document builder input order scramble
    const scrambled = golden.cars.slice().reverse();
    const resorted = projectGarageListRows(scrambled.map((car) => ({
      identity: {
        car_id: car.car_name_as_visible.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'),
        name: car.car_name_as_visible,
        class: car.class,
        owned_stars: car.stars,
      },
      rank: {value: car.current_rank, target: car.max_rank_as_shown},
      primary: {
        top_speed: {value: car.top_speed_mph},
        acceleration: {value: car.acceleration},
        handling: {value: car.handling},
        nitro: {value: car.nitro},
      },
      package: {
        parts: {
          top_speed: {epic: car.eip_top_speed},
          acceleration: {epic: car.eip_acceleration},
          handling: {epic: car.eip_handling},
          nitro: {epic: car.eip_nitro},
        },
      },
      extended: {
        ground_top_speed: {value_mph: car.top_speed_mph},
        nitro_modes: car.best_nitro_speed_mph == null
          ? []
          : [{absolute_mph: car.best_nitro_speed_mph}],
      },
    })));
    assert.equal(resorted.length, 276);
    assert.deepEqual(
      resorted.map((c) => [c.class, c.car_name_as_visible, c.current_rank]),
      golden.cars.map((c) => [c.class, c.car_name_as_visible, c.current_rank]),
    );

    const csv = buildGarageListCsv(golden.cars);
    const parsed = parseCsv(csv);
    assert.equal(parsed.length - 1, 276);
    for (let i = 0; i < golden.cars.length; i++) {
      const car = golden.cars[i];
      const cells = parsed[i + 1];
      for (let c = 0; c < GARAGE_LIST_COLUMNS.length; c++) {
        const key = GARAGE_LIST_COLUMNS[c];
        const raw = cells[c];
        const expected = car[key];
        if (expected == null) assert.equal(raw, '');
        else assert.equal(raw, String(expected), `${car.car_name_as_visible}.${key}`);
      }
    }
  });
});
