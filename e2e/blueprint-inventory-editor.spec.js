import {expect, test} from '@playwright/test';
import {recordBlueprintInventory} from '../src/blueprint-inventory.js';
import {parseBpString, reconcileSchedules} from '../src/blueprint-schedule.js';
import {empty, ingest} from '../src/model.js';

const storageKey = 'garageledger-v01:ws:validation-rc1-bp-editor';
const seed = ingest(empty(), {a9garage_export: 1, cars: [
  {carId: 'coupe', car: 'Test Coupe', star: 2, locked: false, upgStar: 0, manualRank: 1001},
  {carId: 'buggy', car: 'Test Buggy', star: 1, locked: false, upgStar: 0},
  {carId: 'key-car', car: 'Test Key', star: 1, locked: true, upgStar: 0},
  {carId: 'ford', car: 'Test Ford', star: 0, locked: true, upgStar: 0},
  {carId: 'maxed', car: 'Test Maxed', star: 3, locked: false, upgStar: 1},
  {carId: 'archived', car: 'Test Archived', star: 1, locked: false, upgStar: 0},
]});
for (const car of seed.cars) {
  const {carId} = car.raw;
  const schedule = carId === 'ford'
    ? reconcileSchedules({a9: {bp_string: '30/12/50'}, tracker: {scheduleText: '35/12/50'}})
    : parseBpString('KEY/12/50');
  car.class = carId === 'ford' ? 'B' : 'D';
  car.maxStars = 3;
  if (carId === 'archived') car.active = false;
  seed.catalog[carId] = {car_id: carId, max_stars: 3, raw: {blueprint_schedule: schedule}};
}
seed.cars[0].quickCandidate = {revision: 0, release: null, stats: {rank: 1111}};
seed.cars[0].configurationConfirmation = {kind: 'user_confirmed_stock_configuration'};
seed.cars[2] = recordBlueprintInventory(seed.cars[2], {balance: 19}, '2026-01-01');
seed.cars[2].blueprintInventoryObservedLocked = null;
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
const balance = (page, name) => page.getByLabel(`${name} blueprint balance`, {exact: true});
const keyOwned = (page, name) => page.getByLabel(`${name} key owned`, {exact: true});
const save = page => page.getByRole('button', {name: /^Save inventory/});

test.beforeEach(async ({page}) => {
  await page.route('**/health', route => route.fulfill({json: {mode: 'local'}}));
  await page.addInitScript(({key, value}) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value));
  }, {key: storageKey, value: seed});
  await page.goto('/app/garage?workspace=validation-rc1-bp-editor');
  await expect(page.getByRole('heading', {name: 'My Garage', exact: true})).toBeVisible();
});

test('Collection Edit records only the wallet, and cancellation and clearing preserve unknown', async ({page}) => {
  const card = page.locator('[data-car-id="coupe"]');
  const open = async () => {
    await card.getByRole('button', {name: 'Edit', exact: true}).click();
    await page.getByRole('button', {name: 'Blueprint progression', exact: true}).click();
  };
  await open();
  await balance(page, 'Test Coupe').fill('23');
  await page.keyboard.press('Escape');
  expect((await stored(page)).cars[0]).toEqual(seed.cars[0]);
  await open();
  await expect(balance(page, 'Test Coupe')).toHaveValue('');
  await balance(page, 'Test Coupe').fill('23');
  await save(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('23/50 BP · 27 short');
  await expect(dialog).not.toContainText(/to max.*\d+ BP/i);
  const {blueprintInventory, blueprintInventoryObservedLocked, ...rest} = (await stored(page)).cars[0];
  expect(rest).toEqual(seed.cars[0]);
  expect(blueprintInventoryObservedLocked).toBe(false);
  expect(blueprintInventory).toMatchObject({balance: 23, observedStars: 2, provenance: 'operator_manual', keyOwned: null});
  expect(Number.isFinite(Date.parse(blueprintInventory.recordedAt))).toBe(true);
  await page.reload();
  await expect(card).toContainText('23/50 BP · 27 short');
  await open();
  await balance(page, 'Test Coupe').fill('');
  await save(page).click();
  await expect(dialog).toContainText('BP balance unknown');
  expect((await stored(page)).cars[0].blueprintInventory.balance).toBe(null);
});

test('locked inventory is searchable, distinguishes key-only edits from reaffirmation and leaves locks intact', async ({page}) => {
  await page.getByRole('button', {name: 'Blueprint inventory', exact: true}).click();
  await page.getByRole('button', {name: /^Locked cars/}).click();
  await expect(balance(page, 'Test Coupe')).toHaveCount(0);
  await page.getByLabel('Search cars').fill('key');
  await expect(balance(page, 'Test Ford')).toHaveCount(0);
  await expect(balance(page, 'Test Key')).toHaveValue('19');
  for (const [option, value] of [['no', false], ['unknown', null], ['yes', true]]) {
    await keyOwned(page, 'Test Key').selectOption(option);
    await save(page).click();
    const updated = (await stored(page)).cars[2];
    expect(updated).toEqual({...seed.cars[2], blueprintInventory: {...seed.cars[2].blueprintInventory, keyOwned: value}});
    await expect(page.getByText('Re-record inventory', {exact: false}).first()).toBeVisible();
  }
  await page.getByLabel('Reaffirm Test Key balance').check();
  await save(page).click();
  await expect(page.getByText(/Ready to unlock/)).toBeVisible();
  const confirmed = (await stored(page)).cars[2];
  expect(confirmed.blueprintInventoryObservedLocked).toBe(true);
  expect(confirmed.blueprintInventory).toMatchObject({balance: 19, observedStars: 1, keyOwned: true});
  expect(confirmed.active).toBe(false);
  expect(confirmed.raw).toEqual(seed.cars[2].raw);
  await page.getByLabel('Search cars').fill('ford');
  await page.getByText('Reference schedule', {exact: true}).click();
  await expect(page.getByText(/Unlock.*conflict/i)).toBeVisible();
  await expect(page.getByText(/a9.*tracker/i).first()).toBeVisible();
  await expect(page.getByText(/2★.*12 BP/)).toBeVisible();
});

test('a second import removes omitted locked cars from the inventory queue, not from history', async ({page}) => {
  const inventory = page.getByRole('button', {name: 'Blueprint inventory', exact: true});
  await inventory.click();
  await page.getByRole('button', {name: 'Locked cars (2)'}).click();
  await expect(balance(page, 'Test Key')).toHaveValue('19');

  const next = ingest(seed, {a9garage_export: 1, cars: seed.imports[0].source.cars.filter(c => c.carId !== 'key-car')});
  expect(next.cars.find(c => c.raw.carId === 'key-car')).toMatchObject({raw: {locked: true}, blueprintInventory: {balance: 19}});
  await page.evaluate(({key, value}) => localStorage.setItem(key, JSON.stringify(value)), {key: storageKey, value: next});
  await page.reload();
  await inventory.click();
  await page.getByRole('button', {name: /^Locked cars/}).click();
  await expect(balance(page, 'Test Key')).toHaveCount(0);
  await expect(balance(page, 'Test Ford')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Locked cars (1)'})).toBeVisible();
});

test('collection and blueprint inventory share unsaved drafts and save only visible wallets', async ({page}) => {
  await page.getByLabel('Filter by progression').selectOption('locked_or_key');
  await page.getByText('Edit locked / key blueprint inventories', {exact: true}).click();
  await balance(page, 'Test Coupe').fill('13');
  await balance(page, 'Test Ford').fill('27');
  await page.getByRole('button', {name: 'Blueprint inventory', exact: true}).click();

  await expect(balance(page, 'Test Coupe')).toHaveValue('13');
  await expect(page.getByText('1 hidden draft(s) excluded')).toBeVisible();
  expect(await stored(page)).toEqual(seed);
  await save(page).click();
  const saved = await stored(page);
  expect(saved.cars[0].blueprintInventory.balance).toBe(13);
  expect(saved.cars[3]).toEqual(seed.cars[3]);

  await page.getByRole('button', {name: /^Locked cars/}).click();
  await expect(balance(page, 'Test Ford')).toHaveValue('27');
  await balance(page, 'Test Ford').fill('28');
  await page.getByRole('button', {name: 'Back to collection'}).click();
  await page.getByText('Edit locked / key blueprint inventories', {exact: true}).click();
  await expect(balance(page, 'Test Ford')).toHaveValue('28');
  expect(await stored(page)).toEqual(saved);
  await page.getByRole('button', {name: 'Save inventory (1)'}).click();
  expect((await stored(page)).cars[3].blueprintInventory.balance).toBe(28);
  await expect(save(page)).toBeDisabled();
});

test('bulk entry saves only changed visible wallets, rejects a bad row atomically, and preserves explicit zero', async ({page}) => {
  await page.getByRole('button', {name: 'Blueprint inventory', exact: true}).click();
  await expect(balance(page, 'Test Maxed')).toHaveCount(0);
  await expect(balance(page, 'Test Archived')).toHaveCount(0);
  await expect(balance(page, 'Test Key')).toHaveCount(0);
  await balance(page, 'Test Coupe').fill('0');
  await balance(page, 'Test Buggy').fill('-1');
  await save(page).click();
  await expect(page.getByRole('alert')).toContainText(/non-negative whole number/);
  expect(await stored(page)).toEqual(seed);
  await balance(page, 'Test Buggy').fill('14');
  await page.getByLabel('Search cars').fill('buggy');
  await save(page).click();
  expect((await stored(page)).cars[0]).toEqual(seed.cars[0]);
  await page.getByLabel('Search cars').fill('');
  await expect(balance(page, 'Test Coupe')).toHaveValue('0');
  await balance(page, 'Test Buggy').fill('15');
  await save(page).click();
  const {cars} = await stored(page);
  expect(cars[0].blueprintInventory).toMatchObject({balance: 0, observedStars: 2});
  expect(cars[1].blueprintInventory).toMatchObject({balance: 15, observedStars: 1});
  expect(cars.slice(2)).toEqual(seed.cars.slice(2));
  await expect(save(page)).toBeDisabled();
});

test('all 50 below-max and 24 locked entries are reachable even before a catalog refresh', async ({page}) => {
  const garage = ingest(empty(), {a9garage_export: 1, cars: Array.from({length: 300}, (_, i) => ({
    carId: `car-${i}`, car: `Car ${i}`, star: i < 226 ? 4 : 2, locked: i >= 276, upgStar: 0,
  }))});
  for (const car of garage.cars) car.maxStars = 4;
  await page.evaluate(({key, value}) => localStorage.setItem(key, JSON.stringify(value)), {key: storageKey, value: garage});
  await page.reload();
  await page.getByRole('button', {name: 'Blueprint inventory', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Below maximum stars (50)'})).toBeVisible();
  await expect(page.getByLabel(/ blueprint balance$/)).toHaveCount(50);
  await page.getByRole('button', {name: 'Locked cars (24)'}).click();
  await expect(page.getByLabel(/ blueprint balance$/)).toHaveCount(24);
  await balance(page, 'Car 299').fill('32');
  await expect.poll(() => save(page).evaluate(button => {
    const header = document.querySelector('.app-topnav').getBoundingClientRect();
    return button.getBoundingClientRect().top >= header.bottom;
  })).toBe(true);
  await save(page).click();
  const restored = await stored(page);
  expect(restored.cars.slice(0, -1)).toEqual(garage.cars.slice(0, -1));
  expect(restored.cars.at(-1)).toMatchObject({
    active: false, raw: garage.cars.at(-1).raw,
    blueprintInventory: {balance: 32, observedStars: 2, provenance: 'operator_manual'},
  });
});
