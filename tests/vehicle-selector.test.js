import test from 'node:test';
import assert from 'node:assert/strict';
import {activeIndexForQuery, filterVehicleOptions, optionOnEnter, reconcileSlots, removeSlot, stableBaseline} from '../src/vehicle-selector.js';

function car(id, name, cls, stars, extra = {}) {
  return {
    raw: {carId: id, car: name, star: stars, upgStar: extra.profileStars ?? stars},
    class: cls,
    maxStars: extra.maxStars ?? null,
    manufacturer: extra.manufacturer,
    model: extra.model,
  };
}

const garage = [
  car('veneno', 'Lamborghini Veneno', 'A', 4, {maxStars: 6}),
  car('nsx', 'Acura NSX', 'C', 2, {maxStars: 5}),
  car('chiron', 'Bugatti Chiron', 'S', 3, {maxStars: 6}),
  car('aventador', 'Lamborghini Aventador', 'A', 5, {maxStars: 6}),
  car('honda-nsx', 'Honda NSX', 'B', 1, {maxStars: 4}),
];

test('filterVehicleOptions lists every car by name when the query is empty', () => {
  const options = filterVehicleOptions(garage, '   ');
  assert.deepEqual(options.map((option) => option.id), [
    'nsx',
    'chiron',
    'honda-nsx',
    'aventador',
    'veneno',
  ]);
  assert.deepEqual(options[0], {
    id: 'nsx',
    name: 'Acura NSX',
    class: 'C',
    stars: 2,
    maxStars: 5,
    profileStars: 2,
    manufacturer: 'Acura',
    model: 'NSX',
  });
});

test('filterVehicleOptions keeps input order when names tie', () => {
  const twins = [
    car('z1', 'Mazda MX-5', 'D', 1),
    car('z2', 'Mazda MX-5', 'C', 2),
  ];
  assert.deepEqual(filterVehicleOptions(twins, '').map((option) => option.id), ['z1', 'z2']);
  assert.deepEqual(filterVehicleOptions(twins, 'mazda').map((option) => option.id), ['z1', 'z2']);
});

test('filterVehicleOptions matches manufacturer or model substrings and ranks prefixes first', () => {
  // Prefix on Veneno outranks the later "ven" inside Aventador.
  assert.deepEqual(filterVehicleOptions(garage, 'ven').map((option) => option.id), ['veneno', 'aventador']);
  assert.equal(filterVehicleOptions(garage, 'ven')[0].stars, 4);
  assert.equal(filterVehicleOptions(garage, 'ven')[0].class, 'A');

  assert.deepEqual(filterVehicleOptions(garage, 'lamb').map((option) => option.id), [
    'aventador',
    'veneno',
  ]);

  // "a" prefixes Acura, then Aventador, then other manufacturer substrings by name.
  assert.deepEqual(filterVehicleOptions(garage, 'a').map((option) => option.id), [
    'nsx',
    'aventador',
    'chiron',
    'honda-nsx',
    'veneno',
  ]);

  assert.deepEqual(filterVehicleOptions(garage, 'acura nsx').map((option) => option.id), ['nsx']);

  // Equal model match, then name.
  assert.deepEqual(filterVehicleOptions(garage, 'nsx').map((option) => option.id), [
    'nsx',
    'honda-nsx',
  ]);

  // Mid-model substring still matches, behind nothing else here.
  assert.deepEqual(filterVehicleOptions(garage, 'iron').map((option) => option.id), ['chiron']);
});

test('filterVehicleOptions is case-insensitive, trims, and does not mutate the garage', () => {
  const snapshot = JSON.stringify(garage);
  assert.deepEqual(filterVehicleOptions(garage, '  VENENO ').map((option) => option.id), ['veneno']);
  assert.deepEqual(filterVehicleOptions(garage, 'porsche'), []);
  assert.equal(JSON.stringify(garage), snapshot);
});

test('filterVehicleOptions prefers explicit manufacturer and model fields', () => {
  const ds = car('ds', 'DS Automobiles DS E-Tense', 'B', 3, {
    manufacturer: 'DS Automobiles',
    model: 'DS E-Tense',
  });
  const hit = filterVehicleOptions([ds], 'automobiles')[0];
  assert.equal(hit.id, 'ds');
  assert.equal(hit.manufacturer, 'DS Automobiles');
  assert.equal(hit.model, 'DS E-Tense');
  assert.deepEqual(filterVehicleOptions([ds], 'tense').map((option) => option.id), ['ds']);
});

test('filterVehicleOptions skips records without an id', () => {
  assert.deepEqual(filterVehicleOptions([{raw: {car: 'Ghost'}, class: 'D'}], ''), []);
});

test('reconcileSlots keeps an added empty selector until the selection is cleared', () => {
  assert.deepEqual(reconcileSlots(['a', 'b', null], ['a', 'b']), ['a', 'b', null]);
  assert.deepEqual(reconcileSlots(['a', 'b', null], []), [null, null]);
});

test('reconcileSlots keeps two selectors and places new ids into empty slots', () => {
  assert.deepEqual(reconcileSlots([null, null], []), [null, null]);
  assert.deepEqual(reconcileSlots([null, null], ['a', 'b']), ['a', 'b']);
  assert.deepEqual(reconcileSlots(['a', null], ['a', 'b']), ['a', 'b']);
  assert.deepEqual(reconcileSlots(['a', 'b', 'c'], ['a', 'c']), ['a', null, 'c']);
  assert.deepEqual(reconcileSlots(['a', null, 'c'], ['a', 'c', 'd']), ['a', 'd', 'c']);
});

test('removeSlot clears a default slot and drops extras', () => {
  assert.deepEqual(removeSlot(['a', 'b'], 0), [null, 'b']);
  assert.deepEqual(removeSlot(['a', 'b', 'c'], 1), ['a', 'c']);
  assert.deepEqual(removeSlot([null, null], 1), [null, null]);
});

test('optionOnEnter keeps the current car when the query is the selected name', () => {
  const options = filterVehicleOptions(garage, '');
  assert.notEqual(options[0].id, 'veneno');
  assert.equal(activeIndexForQuery(options, 'Lamborghini Veneno', 'Lamborghini Veneno', 'veneno'), options.findIndex((option) => option.id === 'veneno'));
  assert.equal(activeIndexForQuery(options, 'ven', 'Lamborghini Veneno', 'veneno'), 0);

  const retyped = optionOnEnter({
    query: 'Lamborghini Veneno',
    selectedName: 'Lamborghini Veneno',
    selectedId: 'veneno',
    options,
    activeIndex: 0,
    arrowNavigated: false,
  });
  assert.equal(retyped.id, 'veneno');

  const arrowed = optionOnEnter({
    query: 'Lamborghini Veneno',
    selectedName: 'Lamborghini Veneno',
    selectedId: 'veneno',
    options,
    activeIndex: 0,
    arrowNavigated: true,
  });
  assert.equal(arrowed.id, options[0].id);

  const typed = optionOnEnter({
    query: 'ven',
    selectedName: 'Lamborghini Veneno',
    selectedId: 'veneno',
    options: filterVehicleOptions(garage, 'ven'),
    activeIndex: 0,
    arrowNavigated: false,
  });
  assert.equal(typed.id, 'veneno');
});

test('stableBaseline keeps the current car and otherwise uses garage order', () => {
  const cars = [{raw: {carId: 'b'}}, {raw: {carId: 'a'}}, {raw: {carId: 'c'}}];
  assert.equal(stableBaseline('a', ['b', 'a', 'c'], cars), 'a');
  assert.equal(stableBaseline('b', ['a', 'c'], cars), 'a');
  assert.equal(stableBaseline('', ['c', 'a'], cars), 'a');
  assert.equal(stableBaseline('a', [], cars), '');
  assert.equal(stableBaseline('c', ['a', 'c']), 'c');
  assert.equal(stableBaseline('b', ['a', 'c']), 'a');
});
