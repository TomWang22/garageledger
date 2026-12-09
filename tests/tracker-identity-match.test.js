import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchOwnershipCard,
  recoverFromConflictHistory,
  dedupeConflictPairs,
  detectEditionMarkers,
} from '../src/tracker-identity-match.js';
import {resolveSpeedEndpoints, dualInterpretSpeed} from '../src/speed-units.js';

const cars = [
  {carId: 'mclaren-senna', car: 'McLaren Senna', locked: false},
  {carId: 'mclaren-senna-gtr', car: 'McLaren Senna GTR', locked: false},
  {carId: 'lego-technic-mclaren-senna-gtr', car: 'LEGO Technic McLaren Senna GTR', locked: true},
  {carId: 'lamborghini-revuelto', car: 'Lamborghini Revuelto', locked: false},
  {carId: 'lego-technic-lamborghini-revuelto', car: 'LEGO Technic Lamborghini Revuelto', locked: false},
  {carId: 'mitsubishi-lancer-evolution-x', car: 'Mitsubishi Lancer Evolution X', locked: false},
  {carId: 'mitsubishi-lancer-evolution-x-tekken-ed', car: 'Mitsubishi Lancer Evolution X Tekken Ed.', locked: false},
];

const regularSenna = `A
MCLAREN
Senna GTR
★★★★★ [4475]
RANK
2783
▸
4475
▸
4525
EDIT
✓ OWNED
TOP SPEED (KM/H)
208.2
▸
222.5
▸
369.3
ACCELERATION
74.80
HANDLING
51.34
NITRO
66.90`;

const legoSenna = `A
LEGO TECHNIC
McLaren Senna GTR
★★★★★ [Stock Upg]
RANK
2594
▸
2594
EDIT
NO KEY
✓ OWNED
TOP SPEED (KM/H)
208.2
▸
208.2
ACCELERATION
74.80
HANDLING
57.64
NITRO
49.12`;

test('LEGO Technic edition is not substring-matched to regular Senna GTR', () => {
  const lego = matchOwnershipCard({rawText: legoSenna, cars});
  assert.equal(lego.status, 'locked_excluded');
  assert.equal(lego.match.carId, 'lego-technic-mclaren-senna-gtr');
  assert.equal(lego.match.capture_eligible, false);

  const regular = matchOwnershipCard({rawText: regularSenna, cars});
  assert.equal(regular.status, 'matched');
  assert.equal(regular.match.carId, 'mclaren-senna-gtr');
});

test('unlocked LEGO edition matches its own id, not the regular car', () => {
  const text = `S
LEGO TECHNIC
Lamborghini Revuelto
RANK
1000
EDIT
✓ OWNED
TOP SPEED (MPH)
100
ACCELERATION
1
HANDLING
1
NITRO
1`;
  const m = matchOwnershipCard({rawText: text, cars});
  assert.equal(m.status, 'matched');
  assert.equal(m.match.carId, 'lego-technic-lamborghini-revuelto');
});

test('Tekken edition does not bind to base Evo X', () => {
  const tekken = `C
MITSUBISHI
Lancer Evolution X Tekken Ed.
RANK
2000
EDIT
✓ OWNED
TOP SPEED (MPH)
150
ACCELERATION
1
HANDLING
1
NITRO
1`;
  const m = matchOwnershipCard({rawText: tekken, cars});
  assert.equal(m.status, 'matched');
  assert.equal(m.match.carId, 'mitsubishi-lancer-evolution-x-tekken-ed');
});

test('conflict history recovers regular Senna and dedupes repeated pairs', () => {
  const conflicts = [];
  for (let i = 0; i < 5; i++) {
    conflicts.push({
      carId: 'mclaren-senna-gtr',
      previous: {carId: 'mclaren-senna-gtr', raw_visible_text: legoSenna},
      next: {carId: 'mclaren-senna-gtr', raw_visible_text: regularSenna},
      flagged_at: `2026-12-09T10:00:0${i}.000Z`,
    });
  }
  // Final overwrite state: last stored was LEGO under regular id
  const recovered = recoverFromConflictHistory(conflicts, cars);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].carId, 'mclaren-senna-gtr');
  assert.match(recovered[0].record.raw_visible_text, /4475/);
  assert.equal(/lego/i.test(recovered[0].record.raw_visible_text), false);
  assert.equal(recovered[0].occurrence_count, 5);

  const deduped = dedupeConflictPairs(conflicts);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].occurrences, 5);
});

test('public car link wins over name heuristic including locked cars', () => {
  const m = matchOwnershipCard({
    rawText: legoSenna,
    hrefs: ['https://a9garage.pages.dev/car/lego-technic-mclaren-senna-gtr'],
    cars,
  });
  assert.equal(m.status, 'locked_excluded');
  assert.equal(m.match.match_method, 'public-car-link');
});

test('endpoint-specific dual interpretation does not force one unit on a mixed row', () => {
  // Synthetic Chiron-like span under a KM/H label: large third value may prefer km/h→mph,
  // while an ambiguous endpoint stays unresolved rather than inheriting a row unit.
  const refs = {stock: 162.2, max: 283.5};
  const resolved = resolveSpeedEndpoints({
    nativeEndpoints: [261.0, 275.5, 456.3],
    displayedUnit: 'km/h',
    requestedPageUnit: 'mph',
    referenceMphValues: refs,
  });
  assert.equal(resolved.row_single_unit_assigned, false);
  assert.equal(resolved.endpoints.length, 3);
  assert.equal(resolved.endpoints[0].native, 261);
  // Each endpoint keeps its own dual status / ambiguity flag.
  assert.ok(resolved.endpoints.every((e) => e.dual && e.dual.status));
  const both = dualInterpretSpeed(162.2, refs);
  assert.equal(both.status, 'prefer_native_as_mph');
});

test('detectEditionMarkers flags LEGO', () => {
  assert.deepEqual(detectEditionMarkers('LEGO Technic McLaren Senna GTR'), ['lego_technic']);
  assert.deepEqual(detectEditionMarkers('McLaren Senna GTR'), []);
});
