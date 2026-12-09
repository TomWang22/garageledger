import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseTrackerCardText, splitEndpoints} from '../src/tracker-display-parse.js';
import {emptySession, mergePass, exportPayload, ownershipContentHash} from '../src/tracker-capture-session.js';

const fix = (name) => fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

test('splitEndpoints tolerates missing arrows between values', () => {
  assert.deepEqual(splitEndpoints('151.9\n172.1'), [151.9, 172.1]);
  assert.deepEqual(splitEndpoints('467 ▸ 1381'), [467, 1381]);
});

test('two-value MPH layout (Lancer-style)', () => {
  const p = parseTrackerCardText(fix('tracker-card-lancer-two-value.txt'));
  assert.equal(p.ownership_label, 'MAXED');
  assert.deepEqual(p.rank.endpoints, [467, 1381]);
  assert.equal(p.performance.top_speed.unit, 'mph');
  assert.deepEqual(p.performance.top_speed.endpoints, [155.3, 167.8]);
  assert.equal(p.performance.top_speed.arrow_separated, true);
});

test('three-value layout with manual rank annotation (Camaro-style)', () => {
  const p = parseTrackerCardText(fix('tracker-card-camaro-three-value.txt'));
  assert.equal(p.manual_rank_annotation, 2046);
  assert.equal(p.ownership_label, 'OWNED');
  assert.deepEqual(p.rank.endpoints, [556, 2046, 2246]);
  assert.deepEqual(p.performance.top_speed.endpoints, [164.7, 176.5, 181.3]);
  assert.equal(p.performance.top_speed.unit, 'mph');
});

test('third speed without arrow separator (Leaf-style)', () => {
  const p = parseTrackerCardText(fix('tracker-card-leaf-no-arrow-third.txt'));
  assert.deepEqual(p.performance.top_speed.endpoints, [136.7, 151.9, 172.1]);
  assert.equal(p.performance.acceleration.endpoints.length, 2);
});

test('Stock Upg + KM/H labels preserved (Emeya-style)', () => {
  const p = parseTrackerCardText(fix('tracker-card-emeya-stock-upg-kmh.txt'));
  assert.equal(p.stock_upg_label, true);
  assert.equal(p.performance.top_speed.unit, 'km/h');
  assert.deepEqual(p.rank.endpoints, [899, 899]);
});

test('wide speed span flagged without silent unit conversion (Porsche-style)', () => {
  const p = parseTrackerCardText(fix('tracker-card-porsche-wide-span-kmh.txt'));
  assert.equal(p.manual_rank_annotation, 2939);
  assert.equal(p.performance.top_speed.unit, 'km/h');
  assert.deepEqual(p.performance.top_speed.endpoints, [167.8, 184.5, 308.3]);
  assert.ok(p.issues.includes('wide_speed_endpoint_span_review'));
});

test('cumulative session dedupes, flags conflicts, and exports completeness', () => {
  const doc = {
    a9garage_export: 1,
    exported_at: '2026-12-08T00:00:00.000Z',
    cars: [
      {car: 'A', carId: 'car-a', locked: false},
      {car: 'B', carId: 'car-b', locked: false},
      {car: 'C', carId: 'car-c', locked: true},
    ],
  };
  let session = emptySession(doc);
  assert.equal(session.expected_unlocked, 2);
  ({session} = mergePass(session, {
    source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
    scanned_edit_buttons: 1,
    unmatched_controls: 0,
    records: [{carId: 'car-a', raw_visible_text: 'v1', match_method: 'name-heuristic'}],
  }));
  ({session} = mergePass(session, {
    source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
    scanned_edit_buttons: 2,
    unmatched_controls: 0,
    records: [
      {carId: 'car-a', raw_visible_text: 'v1', match_method: 'name-heuristic'},
      {carId: 'car-b', raw_visible_text: 'b1', match_method: 'name-heuristic'},
    ],
  }));
  assert.equal(Object.keys(session.records_by_id).length, 2);
  ({session} = mergePass(session, {
    source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
    scanned_edit_buttons: 1,
    unmatched_controls: 0,
    records: [{carId: 'car-a', raw_visible_text: 'v2-changed', match_method: 'name-heuristic'}],
  }));
  assert.equal(session.conflicts.length, 1);
  const exp = exportPayload(session);
  assert.equal(exp.records.length, 2);
  assert.deepEqual(exp.missing_car_ids, []);
  assert.equal(exp.progress.conflicts, 1);
  assert.equal(exp.schema, 'garageledger-display-capture-1');
  assert.equal(exp.unit_policy.display_preference, 'mph');
  assert.equal(exp.records[0].requested_page_unit, 'mph');
});

test('unit triad fields distinguish page request from displayed label', () => {
  const doc = {
    a9garage_export: 1,
    exported_at: '2026-12-08T00:00:00.000Z',
    cars: [{car: 'A', carId: 'car-a', locked: false}],
  };
  let session = emptySession(doc);
  ({session} = mergePass(session, {
    source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
    scanned_edit_buttons: 1,
    unmatched_controls: 0,
    records: [{
      carId: 'car-a',
      raw_visible_text: 'A\nTOP SPEED (KM/H) 250 › 260\nACCELERATION 1\nHANDLING 1\nNITRO 1',
      match_method: 'name-heuristic',
      source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
    }],
  }));
  const rec = session.records_by_id['car-a'];
  assert.equal(rec.requested_page_unit, 'mph');
  assert.equal(rec.displayed_speed_unit, 'km/h');
  assert.equal(rec.resolved_numerical_unit, null);
});

test('ownership content hash ignores exported_at drift; unmatched signatures reach export', () => {
  const cars = [
    {car: 'Lotus E-R9', carId: 'lotus-e-r9', locked: false, star: 6, rank: 3000},
    {car: 'Locked', carId: 'locked-car', locked: true, star: 1, rank: 100},
  ];
  const a = {a9garage_export: 1, exported_at: '2026-12-08T07:12:02.698Z', cars};
  const b = {a9garage_export: 1, exported_at: '2026-12-09T01:37:55.846Z', cars};
  assert.equal(ownershipContentHash(a), ownershipContentHash(b));
  assert.notEqual(a.exported_at, b.exported_at);

  let session = emptySession(a);
  assert.equal(session.ownership_content_hash, ownershipContentHash(a));
  ({session} = mergePass(session, {
    source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
    scanned_edit_buttons: 2,
    unmatched_controls: 2,
    unmatched_details: [
      {
        raw_visible_text: 'B\nLotus\nELITE E-R9\nEDIT\nTOP SPEED (MPH)\n1\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1',
        manufacturer: 'Lotus',
        model: 'ELITE E-R9',
        page_class_guess: 'B',
        rejection_reason: 'no_name_candidate',
        candidate_ids: [],
        status_tokens_present: ['elite'],
      },
      {
        raw_visible_text: 'D\nLocked\nNO KEY\nEDIT\nTOP SPEED (MPH)\n1\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1',
        manufacturer: 'Locked',
        model: null,
        rejection_reason: 'key_locked_excluded',
        matched_locked_id: 'locked-car',
        candidate_ids: ['locked-car'],
        lock_indicators: ['NO_KEY'],
      },
      {
        raw_visible_text: 'B\nLotus\nELITE E-R9\nEDIT\nTOP SPEED (MPH)\n1\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1',
        manufacturer: 'Lotus',
        model: 'ELITE E-R9',
        rejection_reason: 'no_name_candidate',
        candidate_ids: [],
        status_tokens_present: ['elite'],
      },
    ],
    records: [],
  }));
  const exp = exportPayload(session);
  assert.equal(exp.ownership_content_hash, ownershipContentHash(a));
  assert.equal(exp.unmatched_details.signature_count, 2);
  assert.equal(exp.unmatched_details.locked_exclusions.length, 1);
  assert.equal(exp.unmatched_details.unresolved_unlocked_or_unknown.length, 1);
  assert.equal(exp.unmatched_details.unresolved_unlocked_or_unknown[0].occurrence_count, 2);
  assert.equal(exp.unmatched_details.unresolved_unlocked_or_unknown[0].rejection_reason, 'no_name_candidate');
});

test('0.10.2 session without content hash or unmatched_details still exports under 0.10.3', () => {
  const doc = {
    a9garage_export: 1,
    exported_at: '2026-12-08T07:12:02.698Z',
    cars: [
      {car: 'A', carId: 'car-a', locked: false},
      {car: 'B', carId: 'car-b', locked: false},
    ],
  };
  // Simulate a session persisted by extension 0.10.2 (no ownership_content_hash field).
  let session = {
    schema: 'garageledger-display-capture-session-1',
    started_at: '2026-12-09T00:00:00.000Z',
    updated_at: '2026-12-09T00:00:00.000Z',
    ownership_exported_at: doc.exported_at,
    expected_unlocked: 2,
    expected_ids: ['car-a', 'car-b'],
    records_by_id: {
      'car-a': {
        carId: 'car-a',
        raw_visible_text: 'A\nTOP SPEED (MPH)\n100\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1',
        match_method: 'name-heuristic',
        source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
        captured_at: '2026-12-09T00:00:00.000Z',
      },
    },
    conflicts: [],
    passes: [{
      at: '2026-12-09T00:00:00.000Z',
      source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
      scanned_edit_buttons: 1,
      unmatched_controls: 0,
      batch_records: 1,
      mode: 'live',
      added: 1,
      refreshed: 0,
      conflicted: 0,
    }],
    live: {active: false, paused: false, started_at: null, stopped_at: null, last_scan_at: null, scans: 10},
  };
  ({session} = mergePass(session, {
    source_url: 'https://a9garage.pages.dev/cars?garage=1&unit=mph',
    scanned_edit_buttons: 1,
    unmatched_controls: 0,
    records: [{
      carId: 'car-b',
      raw_visible_text: 'B\nTOP SPEED (MPH)\n110\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1',
      match_method: 'name-heuristic',
    }],
  }));
  assert.equal(Object.keys(session.records_by_id).length, 2);
  const exp = exportPayload(session);
  assert.equal(exp.records.length, 2);
  assert.equal(exp.ownership_content_hash, null);
  assert.equal(exp.unmatched_details.signature_count, 0);
  assert.deepEqual(exp.missing_car_ids, []);
});
