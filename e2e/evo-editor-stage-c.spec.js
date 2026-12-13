/**
 * Stage C: player-facing EVO editor hierarchy + disposable fixture reference.
 * Injects window.__GL_EVO_REFERENCE_INDEX__ — does not publish operator catalogs.
 * Collection Auto EVO remains gated (no allowEvoProduction on Collection).
 */
import {expect, test} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {empty, ingest} from '../src/model.js';
import {normalizeAsecEvoDocument, buildEvoReferenceDocument} from '../src/evo-reference.js';
import {
  createEvoConfiguration,
  setActiveMode,
  setEquipped,
  setReferenceSelection,
} from '../src/evo-configuration.js';

const CAR = 'ford-shelby-gt350r';
const SCREENSHOTS = process.env.GL_EVO_EDITOR_SCREENSHOTS || '';
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function nitroMode() {
  return {accelBoost: 390, topSpeedBoost: 13.1, time: 5.56};
}

function shelbyRaw() {
  return {
    info: {name: 'Ford Shelby GT350R'},
    stock: {
      weight: 1661,
      rank: 2548,
      topSpeed: {ground: 299.9, air: 387, realAir: 400, time: 10.23},
      accel: {ground: 75.06, air: 2.2},
      handling: {main: 58.97, steer: 40},
      nitro: {
        basic: 52.93,
        nitro: nitroMode(),
        explosive: {accelBoost: 2305, topSpeedBoost: 13.1, time: 2.78},
        perfect: {accelBoost: 1255, topSpeedBoost: 13.1, time: 3.71},
        shock: {accelBoost: 7305, topSpeedBoost: 13.1, time: 2.09},
      },
    },
    archetypes: [
      {id: 'light', minWeight: 1391, maxWeight: 1541, handling: 7, rank: 200},
      {id: 'normal', minWeight: 1542, maxWeight: 1781, handling: 0, rank: 0},
      {id: 'heavy', minWeight: 1782, maxWeight: 2051, handling: -7, rank: -200},
      {id: 'overload', minWeight: 2052, maxWeight: 2231, handling: -12, rank: -350},
    ],
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
        {
          id: 'engine_overload', type: 'overload', name: 'Cast Iron',
          effects: {weight: 120, rank: 200, 'topSpeed.ground': 3.3, 'topSpeed.air': 3.27, 'accel.air': 0.5},
        },
      ],
      drivetrain: [
        {
          id: 'drivetrain_stock', type: 'stock', name: 'Standard',
          effects: {speedCoeff: [0.000127528, 0.0473841, 10.23247]},
        },
        {
          id: 'drivetrain_overload1', type: 'overload', name: 'Heavyweight DT',
          effects: {
            weight: 105, rank: 150, 'accel.ground': 4.5,
            speedCoeff: [0.000270997, 0.0420033, 9.34173],
          },
        },
      ],
      nitroSys: [
        {id: 'nitroSys_stock', type: 'stock', name: 'Basic', effects: {}},
        {
          id: 'nitroSys_light1', type: 'light', name: 'Nextspeed',
          effects: {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 2.3},
        },
      ],
      nitroGainSys: [{id: 'nitroGainSys_stock', type: 'stock', name: 'Basic', effects: {}}],
      specialPack: [{id: 'specialPack_stock', type: 'stock', name: 'Empty', effects: {}}],
    },
  };
}

function goldParts() {
  return Object.fromEntries(METRICS.map((attribute) => [attribute, {
    stage: 5, common: 5, rare: 5, epic: 2,
  }]));
}

function shelbyReference() {
  return {
    car_id: CAR,
    class: 'B',
    max_stars: 5,
    evo_supported: true,
    stock_stats: {rank: 2000, top_speed_mph: 180, acceleration: 70, handling: 50, nitro: 40},
    max_stats: {rank: 2548, top_speed_mph: 186, acceleration: 75, handling: 58.97, nitro: 52.93},
    raw: {
      evo_supported: true,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= 5; slot++) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
        }
        rows.push({metric, kind: 'epic', slot: 1, required_stars: 4, credits: 5000});
        rows.push({metric, kind: 'epic', slot: 2, required_stars: 5, credits: 6000});
        return rows;
      }),
      star_profiles: {
        5: {
          stage: 5,
          common: {top_speed: 5, acceleration: 5, handling: 5, nitro: 5},
          rare: {top_speed: 5, acceleration: 5, handling: 5, nitro: 5},
          epic: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
          stats: {rank: 2548, top_speed_mph: 186, acceleration: 75, handling: 58.97, nitro: 52.93},
        },
      },
    },
  };
}

function garageState({withEvoConfig = false, gold = true} = {}) {
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [{
      carId: CAR,
      car: 'Ford Shelby GT350R (fixture)',
      manualRank: 2548,
      star: 5,
      upgStar: 5,
      locked: false,
      evo: true,
      performance_source: 'calculated',
    }],
  });
  state.catalog = {[CAR]: shelbyReference()};
  for (const car of state.cars) {
    car.maxStars = 5;
    car.parts = gold ? goldParts() : {};
    if (withEvoConfig) {
      let config = createEvoConfiguration({carId: CAR, catalogCapability: true, historicalRawEvo: true});
      config = setReferenceSelection(config, {
        provider: 'asec', mode: 'asec_only', car_id: CAR, version: 'fixture-t0',
      });
      config = setActiveMode(config, 'evo');
      for (const [category, id] of Object.entries({
        engine: 'engine_overload',
        drivetrain: 'drivetrain_overload1',
        nitroSys: 'nitroSys_stock',
        nitroGainSys: 'nitroGainSys_stock',
        specialPack: 'specialPack_stock',
      })) {
        config = setEquipped(config, category, id);
      }
      car.evo_configuration = config;
    }
  }
  return state;
}

function evoIndex() {
  const asec = normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21, acquiredAt: 'fixture-t0'});
  const doc = buildEvoReferenceDocument({asecVehicles: [asec], a9Vehicles: [], acquiredAt: 'fixture-t0'});
  const row = doc.vehicles[0];
  return {[CAR]: row};
}

async function mockApi(page, baseURL, state) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    if (url.pathname === '/health') return route.fulfill({json: {mode: 'local_account'}});
    if (url.pathname === '/auth/me') {
      return route.fulfill({json: {
        authenticated: true,
        account: {id: 'offline', username: 'offline_fixture'},
        ownerKey: 'account:offline',
        csrfToken: 'fixture',
      }});
    }
    if (url.pathname === '/workspace') return route.fulfill({json: {revision: 3, state}});
    return route.fulfill({status: 404, json: {}});
  });
}

async function capture(dialog, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await dialog.screenshot({path: join(SCREENSHOTS, `${name}.png`), animations: 'disabled'});
}

test.use({viewport: {width: 1440, height: 1100}, trace: 'off'});

test('EVO editor hierarchy, Shelby tuned result, cancel preserves prior state', async ({page, baseURL}) => {
  test.setTimeout(90_000);
  const state = garageState({withEvoConfig: false, gold: true});
  const index = evoIndex();
  await mockApi(page, baseURL, state);
  await page.addInitScript((payload) => {
    window.__GL_EVO_REFERENCE_INDEX__ = payload;
  }, index);

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await page.goto('/app/garage');
  await expect(page.locator(`article.vehicle-card[data-car-id="${CAR}"]`)).toBeVisible();
  await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await expect(dialog.getByRole('radiogroup', {name: 'Performance source mode'})).toBeVisible();
  await expect(dialog.getByRole('region', {name: 'Active configuration'})).toBeVisible();
  await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
  await expect(dialog.getByRole('region', {name: 'EVO reference'})).toBeVisible();
  await dialog.getByRole('radiogroup', {name: 'EVO provider'}).getByRole('radio', {name: /ASEC/}).click();
  await dialog.getByLabel('Engine equipped').selectOption('engine_overload');
  await dialog.getByLabel('Transmission / drivetrain equipped').selectOption('drivetrain_overload1');
  await dialog.getByLabel('Nitro system equipped').selectOption('nitroSys_stock');
  await dialog.getByLabel('Nitro gain system equipped').selectOption('nitroGainSys_stock');
  await dialog.getByLabel('Special pack equipped').selectOption('specialPack_stock');

  const compare = dialog.getByRole('region', {name: 'EVO performance comparison'});
  await expect(compare).toContainText(/2,?698/);
  await expect(compare).toContainText('51.97');
  await expect(compare).toContainText('heavy');
  await expect(compare).not.toContainText(/2,?898/);
  await capture(dialog, 'evo-editor-shelby-tuned');

  await dialog.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(dialog).toBeHidden();

  await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
  const reopened = page.getByRole('dialog');
  await expect(
    reopened.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'Standard'}),
  ).toBeChecked();
  expect(pageErrors).toEqual([]);
});

test('missing gold-max shows reconciliation; incomplete EVO withholds tuned rank', async ({page, baseURL}) => {
  test.setTimeout(90_000);
  const state = garageState({withEvoConfig: false, gold: false});
  await mockApi(page, baseURL, state);
  await page.addInitScript((payload) => {
    window.__GL_EVO_REFERENCE_INDEX__ = payload;
  }, evoIndex());

  await page.goto('/app/garage');
  await page.locator(`article.vehicle-card[data-car-id="${CAR}"]`).getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}).click();
  await expect(dialog.getByRole('region', {name: 'Gold-max reconciliation'})).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Apply Full gold-max draft (explicit)'})).toBeVisible();
  await dialog.getByRole('radiogroup', {name: 'EVO provider'}).getByRole('radio', {name: /ASEC/}).click();
  await expect(dialog.getByRole('region', {name: 'EVO performance comparison'})).toContainText('Tuned performance unavailable');
  await capture(dialog, 'evo-editor-gold-max-reconcile');
});
