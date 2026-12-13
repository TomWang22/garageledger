import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {evaluateEvo} from './evaluate.js';

const recorded = JSON.parse(fs.readFileSync(new URL('./recorded-upstream-cases.json', import.meta.url), 'utf8'));

test('recorded cases are upstream simulator captures', () => {
  assert.match(recorded.method, /_evoComputeBuildStats/);
  assert.equal(recorded.captured, '2026-12-12');
  assert.equal(recorded.cases.length, 26);
});

for (const item of recorded.cases) {
  test(`${item.id} matches the recorded upstream bars`, () => {
    const result = evaluateEvo(item.catalog, item.equipped);
    assert.equal(result.status, 'ok');
    assert.equal(result.rank, item.upstream.rank);
    assert.equal(result.handling, item.upstream.handling);
    assert.equal(result.acceleration, item.upstream.acceleration);
    assert.equal(result.topSpeed, item.upstream.topSpeed);
    assert.equal(result.nitro, item.upstream.nitro);
    assert.equal(result.weight, item.upstream.weight);
    assert.equal(result.archetype.id, item.upstream.archetype);
    assert.deepEqual(result.naive, item.naive);
    assert.deepEqual(result.skipped, item.skipped);
    if (item.published) {
      assert.equal(result.rank, item.published.final_rank);
      assert.equal(result.handling, item.published.handling);
      assert.equal(result.acceleration, item.published.acceleration);
      assert.equal(result.topSpeed, item.published.top_speed);
      assert.equal(result.nitro, item.published.nitro);
      assert.equal(result.weight, item.published.weight_kg);
      assert.equal(result.archetype.id, String(item.published.archetype).toLowerCase());
    }
  });
}

test('recorded source splits are not averaged away', () => {
  const byId = Object.fromEntries(recorded.cases.map((item) => [item.id, item]));
  assert.equal(byId['shelby-cast-iron-heavy-dt'].upstream.rank, 2698);
  assert.equal(byId['shelby-cast-iron-heavy-dt'].upstream.handling, 51.97);
  assert.equal(byId['shelby-cast-iron-heavy-dt'].naive.rank, 2898);
  assert.equal(byId['shelby-cast-iron-heavy-dt-asec'].upstream.rank, 2698);
  assert.equal(byId['murci-stock-a9'].upstream.rank, 3792);
  assert.equal(byId['murci-stock-asec'].upstream.rank, 3934);
  assert.equal(byId['murci-stock-a9'].upstream.weight, byId['murci-stock-asec'].upstream.weight);
  assert.notEqual(byId['chiron-light-dt-a9'].upstream.weight, byId['chiron-light-dt-asec'].upstream.weight);
  assert.equal(byId['valkyrie-overload-asec'].upstream.rank - byId['valkyrie-overload-a9'].upstream.rank, 125);
  assert.equal(byId['porsche-max-rank'].upstream.rank, 2939);
  assert.equal(byId['porsche-arch-heavy'].upstream.rank, 2939);
  assert.equal(byId['porsche-max-rank'].upstream.archetype, 'light');
  assert.equal(byId['porsche-arch-heavy'].upstream.archetype, 'heavy');
  assert.equal(byId['c11-arch-heavy'].skipped.some((item) => item.key === 'handling.steer'), true);
  assert.equal(byId['c11-arch-heavy'].upstream.rank, 4956);
});
