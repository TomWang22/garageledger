import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchOwnershipCard,
  recoverFromConflictHistory,
  dedupeConflictPairs,
  detectEditionMarkers,
  stripStatusTokens,
  normName,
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

test('ELITE status infix matches ownership name without ELITE', () => {
  const carsElite = [
    {carId: 'lotus-e-r9', car: 'Lotus E-R9', locked: false},
    {carId: 'kimera-evo37', car: 'Kimera EVO37', locked: false},
    {carId: 'lamborghini-temerario', car: 'Lamborghini Temerario', locked: false},
    {carId: 'devel-sixteen', car: 'Devel Sixteen', locked: false},
  ];
  for (const c of carsElite) {
    const brand = c.car.split(' ')[0];
    const model = c.car.split(' ').slice(1).join(' ');
    const raw = `B\n${brand}\nELITE ${model}\nRANK\n3000\nEDIT\n✓ OWNED\nTOP SPEED (MPH)\n200\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1`;
    const m = matchOwnershipCard({rawText: raw, cars: carsElite});
    assert.equal(m.status, 'matched', c.carId);
    assert.equal(m.match.carId, c.carId);
  }
});

test('EXPIRED status infix matches unlocked ownership name', () => {
  const carsExp = [
    {carId: 'infiniti-project-black-s', car: 'Infiniti Project Black S', locked: false},
    {carId: 'brabham-bt62', car: 'Brabham BT62', locked: false},
  ];
  const raw = `C\nInfiniti\nEXPIRED Project Black S\nRANK\n1000\nEDIT\n✓ OWNED\nTOP SPEED (MPH)\n150\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1`;
  const m = matchOwnershipCard({rawText: raw, cars: carsExp});
  assert.equal(m.status, 'matched');
  assert.equal(m.match.carId, 'infiniti-project-black-s');
});

test('ELITE does not break LEGO exclusivity', () => {
  const raw = `S\nLEGO TECHNIC\nELITE Lamborghini Revuelto\nRANK\n1000\nEDIT\n✓ OWNED\nTOP SPEED (MPH)\n100\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1`;
  const m = matchOwnershipCard({rawText: raw, cars});
  assert.equal(m.status, 'matched');
  assert.equal(m.match.carId, 'lego-technic-lamborghini-revuelto');
});

test('classification token between manufacturer and model lines still matches', () => {
  const fleet = [{carId: 'devel-sixteen', car: 'Devel Sixteen', locked: false}];
  const raw = `S\nDevel\nELITE\nSixteen\nRANK\n4000\nEDIT\n✓ OWNED\nTOP SPEED (MPH)\n250\nACCELERATION\n1\nHANDLING\n1\nNITRO\n1`;
  assert.equal((` ${normName(raw)} `).includes(` ${normName('Devel Sixteen')} `), false);
  const m = matchOwnershipCard({rawText: raw, cars: fleet});
  assert.equal(m.status, 'matched');
  assert.equal(m.match.carId, 'devel-sixteen');
  assert.match(m.hints.raw_visible_text, /ELITE/);
  assert.match(raw, /ELITE/);
});

test('stripStatusTokens does not remove genuine edition or model words', () => {
  assert.equal(stripStatusTokens('Mitsubishi Lancer Evolution X Tekken Ed.'), 'mitsubishi lancer evolution x tekken ed');
  assert.equal(stripStatusTokens('Mercedes-Benz Mercedes-AMG GT Black Series'), 'mercedes benz mercedes amg gt black series');
  assert.equal(stripStatusTokens('LEGO Technic McLaren Senna GTR'), 'lego technic mclaren senna gtr');
  assert.equal(stripStatusTokens('Lotus ELITE E-R9'), 'lotus e r9');
  assert.equal(stripStatusTokens('Infiniti EXPIRED Project Black S'), 'infiniti project black s');
});

test('regular Senna GTR still preferred over locked LEGO after status strip', () => {
  const m = matchOwnershipCard({rawText: regularSenna, cars});
  assert.equal(m.status, 'matched');
  assert.equal(m.match.carId, 'mclaren-senna-gtr');
  const lego = matchOwnershipCard({rawText: legoSenna, cars});
  assert.equal(lego.status, 'locked_excluded');
  assert.equal(lego.match.carId, 'lego-technic-mclaren-senna-gtr');
});
