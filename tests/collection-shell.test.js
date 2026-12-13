import test, {after, before, describe} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {recordBlueprintInventory} from '../src/blueprint-inventory.js';
import {parseBpString} from '../src/blueprint-schedule.js';
import {
  COLLECTION_MODE_PREF_KEY,
  readCollectionMode,
  writeCollectionMode,
} from '../src/collection-display.js';
import {
  COLLECTION_SORT_PREF_KEY,
  collectionImageRegistry,
  filterCollectionProgression,
  readCollectionSortPreference,
  refreshPlanStamp,
  sortCollectionCars,
  writeCollectionSortPreference,
} from '../src/collection-page.js';
import {eligibleRefreshIds, summarizeRefreshPlan} from '../src/refresh-candidates.js';
import {
  accountInitials,
  confirmCandidateApply,
  saveStatusChip,
  saveStatusLabel,
  saveStatusState,
  saveStatusTitle,
  stableStringify,
  workspaceBannerKind,
  workspaceIdentityLabel,
  workspaceSettingsTitle,
} from '../src/shell-chrome.js';

function memoryStorage(seed = {}) {
  const mem = new Map(Object.entries(seed));
  return {
    mem,
    getItem(key) {
      return mem.has(key) ? mem.get(key) : null;
    },
    setItem(key, value) {
      mem.set(key, value);
    },
  };
}

function car(id, name, cls, rank, {
  star = null,
  topSpeed = 1,
  acceleration = 1,
  handling = 1,
  nitro = 1,
  manualRank = null,
} = {}) {
  return {
    raw: {carId: id, car: name, star, upgStar: 1, manualRank},
    class: cls,
    revision: 1,
    quickCandidate: rank == null ? null : {
      revision: 1,
      release: null,
      stats: {rank, top_speed_mph: topSpeed, acceleration, handling, nitro},
    },
  };
}

function goldReference(id, rank) {
  const stats = {rank, top_speed_mph: 200, acceleration: 70, handling: 50, nitro: 40};
  return {
    car_id: id,
    max_stars: 1,
    stock_stats: stats,
    raw: {
      game_version_compatible: true,
      upgrade_costs_complete: true,
      upgrade_costs: [],
      star_profiles: {
        1: {
          stats,
          epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
        },
      },
    },
  };
}

describe('Collection card progression', () => {
  let vite, CollectionPage, VehicleCard;
  before(async () => {
    vite = await createServer({configFile: false, server: {middlewareMode: true, hmr: false, watch: null, ws: false}});
    ({CollectionPage} = await vite.ssrLoadModule('/src/CollectionPage.jsx'));
    ({VehicleCard} = await vite.ssrLoadModule('/src/VehicleCard.jsx'));
  });
  after(async () => { await vite?.close(); });

  const owner = {
    ...car('example', 'Example', 'B', null),
    raw: {carId: 'example', car: 'Example', star: 2, upgStar: 0, locked: false, manualRank: 1234},
    maxStars: 4,
  };
  const schedule = parseBpString('KEY / 30 / 60 / 75');
  const wallet = (balance, record = owner, keyOwned = null) =>
    recordBlueprintInventory(record, {balance, keyOwned}, '2026-12-11T00:00:00Z');
  function content(element) {
    const markup = renderToStaticMarkup(element).match(/<article\b[^>]*>[\s\S]*?<\/article>/)[0];
    return {markup, text: markup.replace(/<[^>]*>/g, '')};
  }
  function pageCard(record, selectedSchedule = schedule) {
    const catalog = {example: {max_stars: 4, raw: {blueprint_schedule: selectedSchedule}}};
    return content(createElement(CollectionPage, {cars: [record], catalog}));
  }
  const render = (record, blueprintSchedule = schedule) =>
    content(createElement(VehicleCard, {car: record, blueprintSchedule}));

  test('toolbar distinguishes BP star-ups from locks and discloses unsupported to-max sorting', () => {
    const markup = renderToStaticMarkup(createElement(CollectionPage, {cars: [], catalog: {}}));
    const options = label => markup.match(new RegExp(`<select aria-label="${label}"[^>]*>(.*?)</select>`))?.[1] ?? '';
    const filters = options('Filter by progression');
    for (const label of ['Maximum stars', 'Below maximum stars', 'Ready to star up (BP)', 'Unknown inventory', 'Locked / key-required progression']) {
      assert.ok(filters.includes(`>${label}</option>`), `missing progression filter: ${label}`);
    }
    const sorts = options('Sort collection');
    assert.match(sorts, />Next-star shortfall</);
    assert.match(sorts, />Closest to next star</);
    assert.match(sorts, /<option[^>]*disabled[^>]*>Total-to-max shortfall \(unavailable\)</);
  });

  test('shows owned stars, incremental cost, shortfall and a secondary Stock reference', () => {
    const {text, markup} = pageCard(wallet(23, {...owner, raw: {...owner.raw, evo: true}}));
    assert.match(text, /★★☆☆\s*2\/4/);
    assert.match(markup, /aria-label="2 of 4 stars owned"/);
    assert.match(text, /Next 3★.*23\/60 BP.*37 short/);
    assert.match(text, /Upgrade reference · Stock/);
    assert.doesNotMatch(text, /Profile 0|Owned2|Ready/);
    assert.match(markup, /var\(--gl-class-b\)/);
    assert.match(text, /Rank\s*1,?234/);
    assert.match(text, /Imported/);
    assert.match(text, /Imported EVO flag/);
    assert.doesNotMatch(text, /Rank 1234 · Imported/);
    assert.doesNotMatch(text, /Imported rank/);
  });

  test('zeros, unknown and stale inventory give different reports for the same cost', () => {
    const zero = render(wallet(0)).text;
    assert.match(zero, /0\/60 BP.*60 short/);
    const missing = render(owner).text;
    assert.match(missing, /60 BP/);
    assert.match(missing, /BP balance unknown/);
    assert.doesNotMatch(missing, /0\/60|short|Ready/);
    const stale = render({...wallet(99), blueprintInventoryObservedLocked: null}).text;
    assert.match(stale, /re-record inventory/i);
    assert.doesNotMatch(stale, /99\/60|short|Ready/);
  });

  test('uses the selected schedule and withholds readiness for missing or disputed costs', () => {
    assert.match(pageCard(wallet(50), parseBpString('KEY / 30 / 50 / 75')).text, /50\/50 BP.*Ready to star up/);
    for (const reference of [null, {...schedule, conflicts: [{path: 'star3'}]}]) {
      const {text} = pageCard(wallet(99), reference);
      assert.match(text, /99 BP/);
      assert.match(text, /BP requirement review/);
      assert.doesNotMatch(text, /Ready|short|\/60 BP/);
    }
  });

  test('maximum stars is not evidence of full upgrades, gold-max or EVO', () => {
    const {text} = render({...owner, raw: {...owner.raw, star: 4, upgStar: 1}});
    assert.match(text, /★★★★\s*4\/4/);
    assert.match(text, /Maximum stars reached/);
    assert.match(text, /Upgrade reference · Profile 1/);
    assert.doesNotMatch(text, /Next|short|Ready|Gold-max|fully upgraded|Installed \(import\)/i);
  });

  test('owned stars above the stated maximum need review, not a maxed label', () => {
    const {text} = render({...owner, raw: {...owner.raw, star: 5}});
    assert.match(text, /Check maximum stars/);
    assert.doesNotMatch(text, /Maximum stars reached|Next|Ready to star up/);
  });

  test('locked key cars disclose key ownership separately from the next star cost', () => {
    const locked = {...owner, raw: {...owner.raw, locked: true}};
    for (const keyOwned of [false, null]) {
      const {text} = render(wallet(60, locked, keyOwned));
      assert.match(text, /60\/60 BP/);
      assert.match(text, /Locked/);
      assert.match(text, keyOwned === false ? /key not owned/i : /key ownership unknown/i);
      assert.doesNotMatch(text, /Ready to star up|Ready to unlock/);
    }
    const zeroStars = {...owner, raw: {...locked.raw, star: 0}};
    const {text} = render(wallet(null, zeroStars, true));
    assert.match(text, /Ready to unlock/);
    assert.doesNotMatch(text, /BP requirement review|Ready to star up/);
  });

  test('a locked car can still need unlock blueprints at maximum stars', () => {
    const locked = {...owner, raw: {...owner.raw, locked: true, star: 4}};
    const reference = parseBpString('15 / 30 / 60 / 75');
    const {text} = render(wallet(5, locked), reference);
    assert.match(text, /Maximum stars reached/);
    assert.match(text, /Locked.*unlock.*10 short/i);
    assert.doesNotMatch(text, /Next|Ready to star up|Ready to unlock/);
  });

  test('missing owned or maximum stars are not rendered as zero', () => {
    const {text} = render({...owner, raw: {...owner.raw, star: null}});
    assert.match(text, /—\/4/);
    assert.doesNotMatch(text, /[★☆]|Next 1|Maximum stars reached/);
    const unknownMax = render({...owner, maxStars: null}, null).text;
    assert.match(unknownMax, /2\/—/);
    assert.doesNotMatch(unknownMax, /☆|Maximum stars reached/);
  });
});

test('workspace identity labels lab slots; signed-in accounts carry no lab label', () => {
  assert.equal(workspaceIdentityLabel({session: {user: {id: 'u'}}, workspaceId: 'personal-garage'}), null);
  assert.equal(workspaceIdentityLabel({workspaceId: 'personal-garage'}), 'PERSONAL · personal-garage');
  assert.equal(workspaceIdentityLabel({workspaceId: 'personal-garage-hci-accept'}), 'PERSONAL · personal-garage-hci-accept');
  assert.equal(workspaceIdentityLabel({workspaceId: 'validation-rc1-276'}), 'VALIDATION · validation-rc1-276');
  assert.equal(workspaceIdentityLabel({workspaceId: 'other-slot'}), 'NAMED · other-slot');
  assert.equal(workspaceIdentityLabel({}), 'Local workspace');
  assert.equal(workspaceIdentityLabel({localUsername: 'garage_owner', workspaceId: 'personal-garage'}), null);
  for (const label of [workspaceIdentityLabel({}), workspaceIdentityLabel({localUsername: 'garage_owner'})]) {
    assert.doesNotMatch(String(label), /DEVELOPMENT/);
  }
});

test('lab banners need developer tools and a named workspace; settings title is not validation', () => {
  const devTools = {devTools: true};
  assert.equal(workspaceBannerKind('personal-garage', devTools), 'personal');
  assert.equal(workspaceBannerKind('validation-rc1-276', devTools), 'validation');
  assert.equal(workspaceBannerKind('other-slot', devTools), 'named');
  assert.equal(workspaceBannerKind(null, devTools), 'none');
  assert.equal(workspaceBannerKind('', devTools), 'none');
  assert.equal(workspaceBannerKind('validation-rc1-276'), 'none');
  assert.equal(workspaceBannerKind('personal-garage', {devTools: false}), 'none');
  assert.equal(workspaceBannerKind('personal-garage', {devTools: 'true'}), 'none');
  assert.equal(workspaceSettingsTitle('personal-garage'), 'Personal workspace');
  assert.equal(workspaceSettingsTitle('validation-rc1'), 'Validation workspace');
  assert.equal(workspaceSettingsTitle(null), 'Local workspace');
});

test('save chip is Saving, Save failed, Unsaved, then Saved', () => {
  assert.equal(saveStatusLabel({saving: true, dirty: true, saveError: 'x', dbRevision: '1'}), 'Saving');
  assert.equal(saveStatusLabel({saveError: 'nope', dirty: true, dbRevision: '1'}), 'Save failed');
  assert.equal(saveStatusLabel({dirty: true, dbRevision: '3'}), 'Unsaved');
  assert.equal(saveStatusLabel({dirty: false, dbRevision: null}), 'Unsaved');
  assert.equal(saveStatusLabel({}), 'Unsaved');
  assert.equal(saveStatusLabel({dirty: false, dbRevision: '4'}), 'Saved');
  assert.equal(saveStatusState('Saved'), 'saved');
  assert.equal(saveStatusState('Save failed'), 'failed');
  assert.match(saveStatusTitle({label: 'Saved', dbRevision: '4'}), /PostgreSQL · revision 4/);
  assert.match(saveStatusTitle({label: 'Unsaved', dbRevision: null}), /not saved to PostgreSQL/);
  assert.equal(saveStatusTitle({label: 'Save failed', saveError: 'quota'}), 'quota');
  assert.deepEqual(saveStatusChip({dirty: false, dbRevision: '4'}), {label: 'Saved', state: 'saved', title: 'Saved to PostgreSQL · revision 4'});
  assert.deepEqual(saveStatusChip({saving: true}), {label: 'Saving', state: 'saving', title: 'Saving to PostgreSQL'});
  assert.equal(saveStatusChip().state, 'unsaved');
});

test('delete acknowledgement wins over a prior saved revision; every chip state has a title', () => {
  const deleted = saveStatusChip({noServerCopy: true, dirty: false, dbRevision: '4'});
  assert.deepEqual(deleted, {label: 'No server copy', state: 'absent', title: 'No garage snapshot in PostgreSQL'});
  for (const dbRevision of ['0', undefined, 'invalid']) {
    assert.equal(saveStatusChip({dirty: false, dbRevision}).state, 'unsaved');
  }
  for (const [label, state] of [['Loading', 'loading'], ['Saving', 'saving'], ['Saved', 'saved'],
    ['Unsaved', 'unsaved'], ['No server copy', 'absent'], ['Save failed', 'failed']]) {
    assert.equal(saveStatusState(label), state);
    assert.ok(saveStatusTitle({label}));
  }
  assert.throws(() => saveStatusState('typo'), /Unknown save status/);
  assert.throws(() => saveStatusTitle({label: 'typo'}), /Unknown save status/);
});

test('account initials come from username words or the first two characters', () => {
  assert.equal(accountInitials('garage_owner'), 'GO');
  assert.equal(accountInitials('tom'), 'TO');
  assert.equal(accountInitials('T'), 'T');
  assert.equal(accountInitials('garageOwner'), 'GO');
  assert.equal(accountInitials('jane.doe@example.com'), 'JD');
  assert.equal(accountInitials('racer42'), 'RA');
  assert.equal(accountInitials(''), '?');
  assert.equal(accountInitials(null), '?');
  assert.equal(accountInitials('___'), '?');
});

test('stable stringify ignores key order and undefined fields', () => {
  assert.equal(
    stableStringify({b: 1, a: {d: 2, c: 3}}),
    stableStringify({a: {c: 3, d: 2}, b: 1}),
  );
  assert.equal(stableStringify({a: undefined, b: 1}), stableStringify({b: 1}));
  assert.equal(stableStringify([1, {b: 1, a: 2}]), '[1,{"a":2,"b":1}]');
});

test('collection mode defaults to Auto and stays out of an invalid value', () => {
  const storage = memoryStorage();
  assert.equal(COLLECTION_MODE_PREF_KEY, 'garageledger.ui.collectionMode.v1');
  assert.equal(readCollectionMode(storage), 'Auto');
  assert.equal(writeCollectionMode('Gold-max', storage), 'Gold-max');
  assert.equal(storage.mem.get(COLLECTION_MODE_PREF_KEY), 'Gold-max');
  assert.equal(readCollectionMode(storage), 'Gold-max');
  storage.mem.set(COLLECTION_MODE_PREF_KEY, 'nope');
  assert.equal(readCollectionMode(storage), 'Auto');
  assert.equal(writeCollectionMode('nope', storage), 'Auto');
  assert.equal(storage.mem.get(COLLECTION_MODE_PREF_KEY), 'Auto');
});

test('collection mode ignores storage failures', () => {
  const storage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  assert.equal(readCollectionMode(storage), 'Auto');
  assert.equal(writeCollectionMode('Tracker', storage), 'Tracker');
});

test('collection sort supports every numeric key in both directions with missing values last', () => {
  const cars = [
    car('b', 'Bravo', 'S', 50, {star: 2, topSpeed: 120, acceleration: 4, handling: 30, nitro: 20, manualRank: 500}),
    car('a', 'Alpine', 'D', null),
    car('c', 'Alpha', 'D', 10, {star: 4, topSpeed: 100, acceleration: 8, handling: 20, nitro: 40, manualRank: 300}),
  ];
  const ids = (key, direction) => sortCollectionCars(cars, 'Auto', {}, key, direction).map((row) => row.car.raw.carId);

  assert.deepEqual(ids('garage_rank', 'asc'), ['c', 'b', 'a']);
  assert.deepEqual(ids('garage_rank', 'desc'), ['b', 'c', 'a']);
  assert.deepEqual(ids('top_speed', 'asc'), ['c', 'b', 'a']);
  assert.deepEqual(ids('top_speed', 'desc'), ['b', 'c', 'a']);
  assert.deepEqual(ids('accel', 'asc'), ['b', 'c', 'a']);
  assert.deepEqual(ids('accel', 'desc'), ['c', 'b', 'a']);
  assert.deepEqual(ids('handling', 'asc'), ['c', 'b', 'a']);
  assert.deepEqual(ids('handling', 'desc'), ['b', 'c', 'a']);
  assert.deepEqual(ids('nitro', 'asc'), ['b', 'c', 'a']);
  assert.deepEqual(ids('nitro', 'desc'), ['c', 'b', 'a']);
  assert.deepEqual(ids('owned_stars', 'asc'), ['b', 'c', 'a']);
  assert.deepEqual(ids('owned_stars', 'desc'), ['c', 'b', 'a']);
  assert.deepEqual(cars.map((item) => item.raw.carId), ['b', 'a', 'c']);
});

test('gold-max sorting is separate from garage rank and name ties use canonical id', () => {
  const cars = [
    car('z-id', 'Same', 'A', null, {manualRank: 900, star: 1}),
    car('a-id', 'Same', 'A', null, {manualRank: 100, star: 1}),
    car('missing', 'Missing', 'A', null),
  ];
  const catalog = {
    'z-id': goldReference('z-id', 2000),
    'a-id': goldReference('a-id', 3000),
  };
  const ids = (key, direction) => sortCollectionCars(cars, 'Auto', catalog, key, direction).map((row) => row.car.raw.carId);

  assert.deepEqual(ids('garage_rank', 'asc'), ['a-id', 'z-id', 'missing']);
  assert.deepEqual(ids('gold_max_rank', 'desc'), ['a-id', 'z-id', 'missing']);
  assert.deepEqual(ids('name', 'asc'), ['missing', 'a-id', 'z-id']);
  assert.deepEqual(ids('name', 'desc'), ['a-id', 'z-id', 'missing']);
});

function progressionCar(id, {star = 1, locked = false, balance, keyOwned, cls = 'D', rank = 100, evo = false} = {}) {
  const record = car(id, id, cls, null, {star, manualRank: rank});
  record.raw = {...record.raw, locked, evo};
  record.active = !locked;
  record.maxStars = 3;
  return balance === undefined && keyOwned === undefined ? record
    : recordBlueprintInventory(record, {balance: balance ?? null, keyOwned: keyOwned ?? null}, '2026-12-11');
}

function progressionCatalog(cars, overrides = {}) {
  return Object.fromEntries(cars.map(({raw: {carId}}) => [carId, {
    raw: {blueprint_schedule: parseBpString(overrides[carId] ?? '5 / 10 / 25')},
  }]));
}

test('progression filters distinguish star count, wallet knowledge, BP readiness and unlock readiness', () => {
  const stale = {...progressionCar('stale', {balance: 100}), blueprintInventoryObservedLocked: null};
  const cars = [
    progressionCar('ready', {balance: 10}), progressionCar('zero', {balance: 0}), stale,
    progressionCar('absent'), progressionCar('max', {star: 3, balance: 99}),
    progressionCar('no-stars', {star: null}), progressionCar('review', {balance: 99}),
    progressionCar('key-model', {balance: 0}), progressionCar('key-ready', {star: 0, locked: true, keyOwned: true}),
    progressionCar('locked-bp', {locked: true, balance: 99}), progressionCar('archived', {locked: true}),
  ];
  const catalog = progressionCatalog(cars, {'key-model': 'KEY / 10 / 25', 'key-ready': 'KEY / 10 / 25', review: '5 / ? / 25'});
  const active = cars.filter(c => c.active);
  const roster = cars.filter(c => c.raw.carId !== 'archived').map(c => c.raw);
  const state = {cars, imports: [{source: {a9garage_export: 1, cars: roster}}]};
  const ids = filter => filterCollectionProgression(active, catalog, {filter, state}).map(c => c.raw.carId);
  assert.deepEqual(ids('maximum'), ['max']);
  assert.deepEqual(ids('below_maximum'), ['ready', 'zero', 'stale', 'absent', 'review', 'key-model']);
  assert.deepEqual(ids('bp_ready'), ['ready']);
  assert.deepEqual(ids('unknown_inventory'), ['stale', 'absent', 'no-stars']);
  assert.deepEqual(ids('locked_or_key'), ['key-model', 'key-ready', 'locked-bp']);
  assert.deepEqual(ids('all'), active.map(c => c.raw.carId));
});

test('locked/key progression preserves garage order across interleaved locked and owned key cars', () => {
  const cars = [
    progressionCar('first-locked', {locked: true}), progressionCar('first-key'),
    progressionCar('ordinary'), progressionCar('second-locked', {locked: true}), progressionCar('second-key'),
  ];
  const catalog = progressionCatalog(cars, {'first-key': 'KEY / 10 / 25', 'second-key': 'KEY / 10 / 25'});
  const filtered = filterCollectionProgression(cars.filter(c => c.active), catalog, {
    filter: 'locked_or_key', state: {cars, imports: []},
  });
  assert.deepEqual(filtered.map(c => c.raw.carId), ['first-locked', 'first-key', 'second-locked', 'second-key']);
});

test('locked progression extends the class/search slice without adding active or historical cars to it', () => {
  const cars = [
    progressionCar('alpha-unlocked-key'), progressionCar('alpha-locked', {locked: true, rank: 300}),
    progressionCar('beta-locked', {locked: true}), progressionCar('alpha-other-class', {locked: true, cls: 'S'}),
  ];
  const catalog = progressionCatalog(cars, {'alpha-unlocked-key': 'KEY / 10 / 25'});
  const state = {cars, imports: []};
  const slice = [cars[0]];
  const filtered = filterCollectionProgression(slice, catalog, {filter: 'locked_or_key', state, classFilter: 'D', search: 'ALPHA'});
  assert.deepEqual(sortCollectionCars(filtered, 'Auto', catalog, 'garage_rank', 'desc').map(row => row.car.raw.carId),
    ['alpha-locked', 'alpha-unlocked-key']);
  assert.deepEqual(slice, [cars[0]]);
  assert.equal(cars[1].active, false);
});

test('progression sorts separate BP distance from fractional progress, with unknown always last', () => {
  const cars = [
    progressionCar('absent'),
    progressionCar('five-short', {balance: 5}),
    progressionCar('ten-short', {balance: 90, cls: 'S'}),
    progressionCar('ready', {balance: 99}),
    progressionCar('zero', {balance: 0}),
    progressionCar('max', {star: 3, balance: 99}),
  ];
  const catalog = progressionCatalog(cars, {'ten-short': '5 / 100 / 25'});
  const order = (key, direction, group = false) => sortCollectionCars(cars, 'Auto', catalog, key, direction, group)
    .map(row => row.car.raw.carId);
  assert.deepEqual(order('next_star_shortfall', 'asc'), ['ready', 'five-short', 'ten-short', 'zero', 'absent', 'max']);
  assert.deepEqual(order('next_star_shortfall', 'desc'), ['ten-short', 'zero', 'five-short', 'ready', 'absent', 'max']);
  assert.deepEqual(order('closest_to_next_star', 'desc'), ['ready', 'ten-short', 'five-short', 'zero', 'absent', 'max']);
  assert.deepEqual(order('closest_to_next_star', 'asc'), ['zero', 'five-short', 'ten-short', 'ready', 'absent', 'max']);
  for (const key of ['next_star_shortfall', 'closest_to_next_star']) {
    for (const direction of ['asc', 'desc']) {
      assert.deepEqual(order(key, direction, true).slice(-2), ['absent', 'max']);
      const storage = memoryStorage();
      const preference = {sortKey: key, direction, groupByClass: true};
      writeCollectionSortPreference(preference, storage);
      assert.deepEqual(readCollectionSortPreference(storage), preference);
    }
  }
});

test('collection rows retain garage-rank disclosure when sorted by another field', () => {
  const [row] = sortCollectionCars(
    [car('ranked', 'Ranked', 'A', null, {manualRank: 900})],
    'Auto',
    {},
    'name',
    'asc',
  );

  assert.deepEqual(row.garageRank, {
    rank: 900,
    source: 'imported_manual_rank',
    label: 'Imported',
  });
});

test('class grouping uses D through Unknown and is a no-op for one selected class', () => {
  const cars = [
    car('s', 'S car', 'S', null, {manualRank: 900}),
    car('d-low', 'D low', 'D', null, {manualRank: 100}),
    car('d-high', 'D high', 'D', null, {manualRank: 500}),
    car('unknown', 'Unknown car', 'X', null, {manualRank: 1000}),
  ];
  const grouped = sortCollectionCars(cars, 'Auto', {}, 'garage_rank', 'desc', true)
    .map((row) => row.car.raw.carId);
  assert.deepEqual(grouped, ['d-high', 'd-low', 's', 'unknown']);

  const selectedClass = cars.filter((item) => item.class === 'D');
  const groupedSelected = sortCollectionCars(selectedClass, 'Auto', {}, 'garage_rank', 'desc', true)
    .map((row) => row.car.raw.carId);
  const ungroupedSelected = sortCollectionCars(selectedClass, 'Auto', {}, 'garage_rank', 'desc', false)
    .map((row) => row.car.raw.carId);
  assert.deepEqual(groupedSelected, ungroupedSelected);
});

test('garage order remains stable and invalid sort options fail closed', () => {
  const cars = [car('b', 'Bravo', 'S', 50), car('a', 'Alpine', 'D', null), car('c', 'Alpha', 'D', 10)];
  assert.deepEqual(
    sortCollectionCars(cars, 'Auto', {}, 'garage', 'desc', false).map((row) => row.car.raw.carId),
    ['b', 'a', 'c'],
  );
  assert.deepEqual(
    sortCollectionCars(cars, 'Auto', {}, 'garage', 'desc', true).map((row) => row.car.raw.carId),
    ['b', 'a', 'c'],
  );
  assert.throws(() => sortCollectionCars(cars, 'Auto', {}, 'price', 'asc'), /Unknown collection sort/);
  assert.throws(() => sortCollectionCars(cars, 'Auto', {}, 'name', 'sideways'), /Unknown sort direction/);
});

test('collection sort preferences default, persist, validate, and ignore storage failures', () => {
  const storage = memoryStorage();
  const defaults = {sortKey: 'garage_rank', direction: 'desc', groupByClass: true};
  assert.equal(COLLECTION_SORT_PREF_KEY, 'garageledger.ui.collectionSort.v1');
  assert.deepEqual(readCollectionSortPreference(storage), defaults);
  assert.deepEqual(
    writeCollectionSortPreference({sortKey: 'handling', direction: 'asc', groupByClass: false}, storage),
    {sortKey: 'handling', direction: 'asc', groupByClass: false},
  );
  assert.deepEqual(JSON.parse(storage.mem.get(COLLECTION_SORT_PREF_KEY)), {
    sortKey: 'handling',
    direction: 'asc',
    groupByClass: false,
  });
  storage.mem.set(COLLECTION_SORT_PREF_KEY, JSON.stringify({
    sortKey: 'nope',
    direction: 'sideways',
    groupByClass: 'yes',
  }));
  assert.deepEqual(readCollectionSortPreference(storage), defaults);

  const broken = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  assert.deepEqual(readCollectionSortPreference(broken), defaults);
  assert.deepEqual(writeCollectionSortPreference(defaults, broken), defaults);
});

test('refresh preview summary and eligible ids skip blocked and unchanged', () => {
  const plan = {
    eligible: [{id: 'a'}, {id: 'b'}],
    blocked: [{id: 'c', reason: 'modifier configuration'}, {id: 'e', reason: 'Unknown installed epics'}, {id: 'f', reason: 'modifier configuration'}],
    unchanged: [{id: 'd'}],
  };
  const summary = summarizeRefreshPlan(plan);
  assert.equal(summary.eligible, 2);
  assert.equal(summary.blocked, 3);
  assert.equal(summary.unchanged, 1);
  assert.deepEqual(
    Object.fromEntries(summary.reasons.map((item) => [item.reason, item.count])),
    {'Unknown installed epics': 1, 'modifier configuration': 2},
  );
  assert.deepEqual(eligibleRefreshIds(plan), ['a', 'b']);
});

test('refresh stamp changes with catalog policy, revision, and installed epics', () => {
  const cars = [{raw: {carId: 'a', upgStar: 1}, revision: 1, parts: {top_speed: {epic: 1}}}];
  const catalog = {a: {release_id: 'asec:1'}};
  const base = refreshPlanStamp(cars, catalog, 'merged_strict');
  assert.notEqual(base, refreshPlanStamp(cars, catalog, 'asec_only'));
  assert.notEqual(base, refreshPlanStamp([{...cars[0], revision: 2}], catalog, 'merged_strict'));
  assert.notEqual(base, refreshPlanStamp([{...cars[0], parts: {top_speed: {epic: 0}}}], catalog, 'merged_strict'));
});

test('image registry stays unauthorized when private/ cannot be read and is not attached to state', () => {
  const state = {cars: [{raw: {carId: 'a'}}]};
  const before = structuredClone(state);
  assert.deepEqual(collectionImageRegistry(() => {
    throw new Error('no fs');
  }), {authorized: false, byCarId: {}});
  assert.deepEqual(collectionImageRegistry(() => ({authorized: false, byCarId: {a: {remoteUrl: 'https://example.invalid/x'}}})), {
    authorized: false,
    byCarId: {},
  });
  const table = {a: {remoteUrl: 'https://example.invalid/a.jpg'}};
  const registry = collectionImageRegistry(() => ({authorized: true, byCarId: table}));
  assert.equal(registry.authorized, true);
  assert.equal(registry.byCarId, table);
  assert.equal(JSON.stringify(state).includes('example.invalid'), false);
  assert.deepEqual(state, before);
});

test('collection registry keeps per-asset local artwork when the provider gate is closed', () => {
  const registry = collectionImageRegistry(() => ({
    authorized: false,
    byCarId: {
      'demo-car': {
        source: 'operator_local',
        localOverride: 'file://local/demo.webp',
        authorized: true,
      },
      leaked: {remoteUrl: 'https://example.invalid/x.webp'},
    },
  }));
  assert.equal(registry.authorized, false);
  assert.equal(registry.byCarId['demo-car'].localOverride, 'file://local/demo.webp');
  assert.equal(registry.byCarId['demo-car'].authorized, true);
  assert.equal(registry.byCarId.leaked, undefined);
  assert.equal(JSON.stringify(registry).includes('example.invalid'), false);
});

test('candidate apply requires confirm and fails closed for personal-garage', () => {
  assert.equal(confirmCandidateApply({
    workspaceId: 'personal-garage',
    count: 3,
    policyLabel: 'ASEC-only profiles',
    confirmFn: null,
  }), false);
  assert.equal(confirmCandidateApply({
    workspaceId: 'validation-rc1-276',
    count: 3,
    policyLabel: 'Strict merged (default)',
    confirmFn: undefined,
  }), false);
  let personal = '';
  assert.equal(confirmCandidateApply({
    workspaceId: 'personal-garage',
    count: 2,
    policyLabel: 'ASEC-only profiles',
    confirmFn(message) {
      personal = message;
      return false;
    },
  }), false);
  assert.match(personal, /personal-garage/);
  assert.match(personal, /never refreshed automatically/i);
  let validation = '';
  assert.equal(confirmCandidateApply({
    workspaceId: 'validation-rc1-276',
    count: 4,
    policyLabel: 'ASEC-only profiles',
    confirmFn(message) {
      validation = message;
      return true;
    },
  }), true);
  assert.match(validation, /ASEC-only profiles/);
  assert.equal(/never refreshed automatically/i.test(validation), false);
  assert.equal(confirmCandidateApply({
    workspaceId: 'personal-garage-hci-accept',
    count: 1,
    policyLabel: 'ASEC-only profiles',
    confirmFn: () => true,
  }), true);
});

test('collection host previews before apply and does not grow main.jsx', () => {
  const dialog = fs.readFileSync(new URL('../src/RefreshCandidatesDialog.jsx', import.meta.url), 'utf8');
  const panel = fs.readFileSync(new URL('../src/RefreshCandidatesPanel.jsx', import.meta.url), 'utf8');
  const page = fs.readFileSync(new URL('../src/CollectionPage.jsx', import.meta.url), 'utf8');
  const card = fs.readFileSync(new URL('../src/VehicleCard.jsx', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const lines = main.endsWith('\n') ? main.split('\n').length - 1 : main.split('\n').length;
  assert.equal(dialog.includes('useEffect'), false);
  assert.equal(panel.includes('useEffect'), false);
  assert.equal(panel.includes('planCandidateRefresh'), false);
  assert.equal(panel.includes('applyCandidateRefresh'), false);
  assert.match(panel, /Refresh…/);
  assert.match(panel, /RefreshCandidatesDialog/);
  assert.equal(page.includes('applyCandidateRefresh'), false);
  assert.equal(page.includes('Nothing is written until you apply'), false);
  assert.match(page, /registry=\{registry\}/);
  assert.match(page, /readCollectionMode/);
  assert.match(page, /className="collection-toolbar"/);
  const toolbar = page.slice(page.indexOf('className="collection-toolbar"'), page.indexOf('rows.length'));
  assert.match(toolbar, /Collection display mode/);
  assert.match(toolbar, /Sort collection/);
  assert.match(toolbar, /Sort direction/);
  assert.match(toolbar, /Group by class/);
  assert.match(toolbar, /Collection view/);
  assert.match(toolbar, /<RefreshCandidatesPanel/);
  assert.match(dialog, /planCandidateRefresh/);
  assert.match(dialog, /summarizeRefreshPlan/);
  assert.match(dialog, /<details/);
  assert.match(dialog, /Nothing is written until you apply/);
  const previewAt = dialog.indexOf('function preview');
  const applyAt = dialog.indexOf('function apply');
  assert.ok(previewAt !== -1 && applyAt > previewAt);
  const applyBody = dialog.slice(applyAt);
  assert.match(applyBody, /confirmCandidateApply/);
  assert.match(applyBody, /eligibleRefreshIds\(plan\)/);
  assert.match(applyBody, /applyCandidateRefresh\(state,/);
  assert.equal(dialog.slice(previewAt, applyAt).includes('applyCandidateRefresh('), false);
  assert.equal(dialog.includes('state.catalog'), false);
  assert.doesNotMatch(card, />Unverified</);
  assert.match(card, /data-resolution-source/);
  assert.match(card, /data-resolution-label/);
  assert.match(card, /Stale tracker/);
  // Card labels come from confirmationStatus ('Pending confirmation' is asserted in configuration-evidence tests).
  assert.match(card, /confirmationStatus\(car\?\.configurationConfirmation\?\.kind\)/);
  assert.match(card, /CONFIRMATION_STATUSES\.PENDING/);
  assert.match(card, /garageRank=\{rankDisclosure\}/);
  assert.match(card, /rankDisclosure/);
  assert.match(page, /rankDisclosure=\{garageRank\}/);
  assert.doesNotMatch(page, /rankDisclosure=\{sortKey === 'garage_rank'/);
  assert.ok(lines <= 47, `main.jsx grew to ${lines}`);
  assert.match(main, /<CollectionPage /);
  assert.match(main, /workspaceIdentityLabel/);
  assert.match(main, /<AppShell /);
  assert.match(main, /workspaceBannerKind\(workspaceId,\{devTools\}\)/);
  assert.equal(main.includes('className="cards">{filtered.map'), false);
  assert.equal(main.includes('VALIDATION · ${workspaceId}'), false);
});

test('app shell hosts the save chip and account menu without development labels', () => {
  const shell = fs.readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  const menu = fs.readFileSync(new URL('../src/AccountMenu.jsx', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(shell, /className="save-chip"/);
  assert.match(shell, /<AccountMenu /);
  assert.match(shell, /const unknown = kind;/);
  assert.match(menu, /aria-haspopup="menu"/);
  assert.match(menu, /Profile &amp; password/);
  assert.match(menu, /Log out/);
  assert.match(main, /onProfile:\(\)=>nav\('Settings'\)/);
  for (const src of [shell, menu, main]) {
    assert.doesNotMatch(src, /ACCOUNT DEVELOPMENT|LOCAL DEVELOPMENT|WORKSPACE \//);
  }
});

test('authenticated shell uses horizontal primary navigation with an accessible mobile menu', () => {
  const shell = fs.readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  const menu = fs.readFileSync(new URL('../src/AccountMenu.jsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const mobileTopnav = css.match(/@media\(max-width:980px\)\{[\s\S]*?\.app-topnav\{([^}]*)\}/)?.[1];
  assert.match(shell, /className="app-topnav"/);
  assert.match(shell, /aria-label="GarageLedger home"/);
  assert.match(shell, /navigate\('Home'\)/);
  assert.doesNotMatch(shell, /<aside/);
  assert.match(shell, /p === 'Overview' \? 'Analytics' : p/);
  assert.match(shell, /aria-controls="primary-navigation"/);
  assert.match(shell, /aria-expanded=\{mobileOpen\}/);
  assert.match(shell, /event\.key === 'Escape'/);
  assert.match(shell, /menuButtonRef\.current\?\.focus\(\)/);
  assert.match(shell, /const navigated = onNav\(target\);\s+if \(navigated\) setMobileOpen\(false\);/);
  assert.match(menu, /className="account-separator"/);
  assert.match(css, /\.shell\{display:flex;flex-direction:column/);
  assert.match(css, /\.mobile-nav-toggle\{display:none/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /\.app-nav\[data-open=false\]\{display:none\}/);
  assert.doesNotMatch(css, /\.backup-button\{display:none\}/);
  assert.match(css, /\.app-topnav\{\s*position:sticky;top:0/);
  assert.ok(mobileTopnav, 'mobile app-topnav rule should exist');
  assert.doesNotMatch(mobileTopnav, /position\s*:\s*relative/, 'mobile top nav must remain sticky');
});

test('collection acceptance screenshots default to a repository-private path', () => {
  const acceptance = fs.readFileSync(new URL('../e2e/collection-usability.spec.js', import.meta.url), 'utf8');
  assert.match(acceptance, /private\/hci-audit-2026-12-11\/pr39-collection-usability/);
  assert.doesNotMatch(acceptance, /\/Users\/tom\//);
});

test('workspace wires primary pages, Home content, and landing garage actions to Home', () => {
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /import \{APP_PAGES,PRIMARY_NAV_PAGES,/);
  assert.match(main, /pages=\{accountMenu\?PRIMARY_NAV_PAGES:APP_PAGES\}/);
  assert.match(main, /page==='Home'/);
  assert.match(main, /import \{AuthenticatedHome\}/);
  assert.match(main, /page==='Home'&&<AuthenticatedHome/);
  assert.doesNotMatch(main, /home-placeholder/);
  assert.doesNotMatch(main, /go\('Overview'\)/);
  assert.doesNotMatch(main, /openLocal\('Overview'\)/);
});

test('Supabase account landing offers Open Home while signed-out landing keeps guest entry', () => {
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /headerAction=\{session\?\{label:'Open Home',onClick:\(\)=>go\('Home'\)\}:\{label:'Sign in'/);
  assert.match(main, /actions=\{session\?\[\{label:'Open Home',primary:true,onClick:\(\)=>go\('Home'\)\}\]:\[\{label:'Open local workspace →',primary:true/);
});

test('Settings joins shell navigation only when no account menu is available', () => {
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /import \{APP_PAGES,PRIMARY_NAV_PAGES,/);
  assert.match(main, /pages=\{accountMenu\?PRIMARY_NAV_PAGES:APP_PAGES\}/);
});

test('local-account landing offers Sign in when signed out and Open Home when signed in', () => {
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /local\.session\?\{label:'Open Home',onClick:\(\)=>go\('Home'\)\}:\{label:'Sign in'/);
  assert.match(main, /local\.session\?\[\{label:'Open Home',primary:true,onClick:\(\)=>go\('Home'\)\}\]:\[\{label:'Sign in',primary:true/);
  assert.match(main, /label:'First-time setup',onClick:\(\)=>go\('Setup'\)/);
  assert.doesNotMatch(main, /Open garage|Open your garage/);
});

test('landing shows marketing previews only, with original artwork and no remote images', () => {
  const landing = fs.readFileSync(new URL('../src/LandingPage.jsx', import.meta.url), 'utf8');
  assert.match(landing, /Collection/);
  assert.match(landing, /Compare/);
  assert.match(landing, /Investment/);
  assert.doesNotMatch(landing, /<img|https?:\/\//);
  assert.doesNotMatch(landing, /state|cars\b|catalog/);
});
