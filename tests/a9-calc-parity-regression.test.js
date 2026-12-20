/**
 * Regression input from the 25-case A9Garage calculator parity investigation.
 * Illegal (clamped) configs must withhold — not count as exact for the original request.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  calculateReferenceRank,
  importUnlockCapsForStage,
} from '../src/reference-rank.js';

const PARITY = '/Users/tom/GarageLedger-Backups/calc-parity-4b8543c/parity-results.json';
const CASES = '/Users/tom/GarageLedger-Backups/calc-parity-4b8543c/cases.json';
const DETAILS = '/Users/tom/garageledger-rc/private/a9-details-normalized.json';
const RANK = '/tmp/a9-rank-backup.json';

function load() {
  if (!fs.existsSync(PARITY) || !fs.existsSync(CASES) || !fs.existsSync(DETAILS) || !fs.existsSync(RANK)) {
    return null;
  }
  return {
    parity: JSON.parse(fs.readFileSync(PARITY, 'utf8')),
    cases: JSON.parse(fs.readFileSync(CASES, 'utf8')),
    details: JSON.parse(fs.readFileSync(DETAILS, 'utf8')),
    rank: JSON.parse(fs.readFileSync(RANK, 'utf8')),
  };
}

function referenceFor(carId, details, rank) {
  const car = details.cars.find((row) => row.car_id === carId);
  if (!car) return null;
  const rec = rank.d[String(car.provider_car_id)];
  if (!rec) return null;
  const rank_effects = Object.fromEntries(
    ['top_speed', 'acceleration', 'handling', 'nitro'].map((attribute, index) => [
      attribute,
      {common: rec.pr[index][0], rare: rec.pr[index][1], epic: rec.pr[index][2]},
    ]),
  );
  return {
    ...car,
    rank_stages: rec.rk,
    rank_effects,
    raw: {
      ...car,
      rank_stages: rec.rk,
      rank_effects,
      star_profiles: car.star_profiles,
      upgrade_costs: car.upgrade_costs,
      upgrade_costs_complete: car.upgrade_costs_complete,
    },
  };
}

function importsLegal(reference, installed) {
  for (const attribute of ['top_speed', 'acceleration', 'handling', 'nitro']) {
    const unlock = importUnlockCapsForStage(reference, attribute, installed[attribute].stage);
    if (!unlock.ok) return false;
    for (const kind of ['common', 'rare', 'epic']) {
      if (installed[attribute][kind] > unlock[kind]) return false;
    }
  }
  return true;
}

test('25-case parity: legal configs match; illegal originals withhold', () => {
  const data = load();
  if (!data) {
    test.skip('parity artifacts unavailable');
    return;
  }
  const byId = Object.fromEntries(data.cases.cases.map((row) => [row.id, row]));
  let legal = 0;
  let illegal = 0;
  let matched = 0;
  let withheldIllegal = 0;

  for (const result of data.parity.results) {
    const c = byId[result.id];
    assert.ok(c, result.id);
    const reference = referenceFor(c.car_id, data.details, data.rank);
    assert.ok(reference, c.car_id);
    const legalConfig = importsLegal(reference, c.installed);
    const out = calculateReferenceRank({
      reference,
      ownedStars: c.owned_stars,
      installed: c.installed,
      evo: false,
      oc: false,
    });
    if (!legalConfig) {
      illegal += 1;
      assert.equal(out.status, 'withheld', result.id);
      assert.equal(out.invalid_configuration, true, result.id);
      withheldIllegal += 1;
      // Do not treat A9 clamped rank as parity for the illegal request.
      continue;
    }
    legal += 1;
    if (result.a9_rank == null) continue;
    assert.equal(out.status, 'calculated', result.id);
    assert.equal(out.predicted_rank, result.a9_rank, result.id);
    assert.equal(out.rank_validated, false);
    matched += 1;
  }

  assert.ok(legal >= 22, `expected ≥22 legal cases, got ${legal}`);
  assert.ok(illegal >= 1, 'expected at least one illegal prerequisite case');
  assert.equal(withheldIllegal, illegal);
  assert.equal(matched, legal - data.parity.results.filter((row) => {
    const c = byId[row.id];
    const reference = referenceFor(c.car_id, data.details, data.rank);
    return importsLegal(reference, c.installed) && row.a9_rank == null;
  }).length);
});
