import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseCard, attachCapture, candidateFields} from '../src/display-capture.js';
import {empty, ingest, save, actual} from '../src/model.js';

const text = 'CAMARO LT TOP SPEED (MPH) 164.7 › 176.5 › 181.3 ACCELERATION 51.40 64.81 71.96 HANDLING 41.17 48.39 58.39 NITRO 48.53 63.29 76.19';
const doc = {a9garage_export: 1, exported_at: 'fixture', cars: [{car: 'Camaro LT', carId: 'camaro', star: 3, locked: false}]};
const capture = {schema: 'garageledger-display-capture-1', exported_at: 'fixture', records: [{carId: 'camaro', raw_visible_text: text}]};

test('three columns remain distinct', () => {
  const p = parseCard(text);
  assert.deepEqual(p.metrics.top_speed, {stock: 164.7, displayed: 176.5, additional: 181.3, ambiguous: false, extras: []});
});

test('reject non-numeric garbage layouts', () => {
  assert.throws(() => parseCard('CAMARO TOP SPEED (MPH) nope ACCELERATION 1 2 HANDLING 1 2 NITRO 1 2'));
});

test('SF90 extra speed fragment preserves leading endpoints with field ambiguity', () => {
  const raw = fs.readFileSync(new URL('../fixtures/tracker-card-sf90-extra-speed-fragment.txt', import.meta.url), 'utf8');
  const p = parseCard(raw);
  assert.equal(p.speed_unit, 'km/h');
  assert.equal(p.metrics.top_speed.stock, 211.3);
  assert.equal(p.metrics.top_speed.displayed, 220.8);
  assert.equal(p.metrics.top_speed.additional, 376.4);
  assert.equal(p.metrics.top_speed.ambiguous, true);
  assert.deepEqual(p.metrics.top_speed.extras, [235.5]);
  assert.equal(p.field_issues.top_speed.code, 'extra_numeric_fragments');
  assert.equal(p.metrics.acceleration.displayed, 86.83);
  assert.equal(p.metrics.handling.displayed, 93.51);
  assert.equal(p.metrics.nitro.displayed, 69.90);
});

test('capture does not promote candidate or overwrite verified data', () => {
  let s = save(ingest(empty(), doc), 'camaro', {rank: 2000, top_speed_mph: 180, acceleration: 70, handling: 50, nitro: 65}, true);
  const r = attachCapture(s, capture);
  assert.equal(r.accepted, 1);
  assert.equal(actual(r.state.cars[0]).top_speed_mph, 180);
  assert.equal(candidateFields(r.state.cars[0]).top_speed_mph, 176.5);
});

test('capture requires matching export and unique IDs', () => {
  assert.throws(() => attachCapture(empty(), capture));
  assert.throws(() => attachCapture(ingest(empty(), doc), {...capture, records: [...capture.records, ...capture.records]}));
});

test('configuration revision invalidates candidate', () => {
  let s = attachCapture(ingest(empty(), doc), capture).state;
  s = ingest(s, {...doc, cars: [{...doc.cars[0], star: 4}]});
  assert.equal(candidateFields(s.cars[0]), null);
});
