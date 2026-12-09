#!/usr/bin/env node
/**
 * Build a synthetic GarageLedger backup for first-run evaluation.
 * Writes fixtures/demo-workspace.json (safe to commit — synthetic only).
 */
import fs from 'node:fs';
import {empty, ingest, save, updateParts} from '../src/model.js';
import {applyQuick} from '../src/quick-config.js';
import {applyBatch, planBatch} from '../src/batch-config.js';

const garage = JSON.parse(fs.readFileSync('fixtures/demo-garage.json', 'utf8'));
const catalogDoc = JSON.parse(fs.readFileSync('fixtures/demo-catalog.json', 'utf8'));
let state = ingest(empty(), garage);
state.catalog = Object.fromEntries(
  catalogDoc.cars.map((c) => [c.car_id, {...c, raw: c, release_id: `${catalogDoc.provider}:${catalogDoc.version}`}]),
);

// Stock candidate
state = applyQuick(state, 'demo-stock-sprint', 0, {});
// Complete-ish parts for investment illustration
state = updateParts(state, 'demo-stock-sprint', {
  top_speed: {stage: 1, common: 1, rare: 0, epic: 0},
  acceleration: {stage: 1, common: 0, rare: 0, epic: 0},
  handling: {stage: 1, common: 0, rare: 0, epic: 0},
  nitro: {stage: 1, common: 0, rare: 0, epic: 0},
}, {});

// Manual observation on unknown-perf vehicle
state = save(state, 'demo-unknown-perf', {
  stars: 2,
  maxStars: 5,
  class: 'A',
  rank: 2500,
  top_speed_mph: 195,
  acceleration: 66,
  handling: 60,
  nitro: 52,
}, true);

const plans = planBatch(state.cars, state.catalog);
state = applyBatch(state, plans.filter((p) => !p.reason).map((p) => p.id));

state.demo = true;
state.note = 'Synthetic demonstration workspace. Not a real player garage or third-party catalog.';

const out = 'fixtures/demo-workspace.json';
fs.writeFileSync(out, JSON.stringify(state, null, 2));
console.log(JSON.stringify({
  out,
  active: state.cars.filter((c) => c.active).length,
  verified: state.cars.filter((c) => c.status === 'verified').length,
  candidates: state.cars.filter((c) => c.quickCandidate).length,
  catalogCars: Object.keys(state.catalog).length,
}, null, 2));
