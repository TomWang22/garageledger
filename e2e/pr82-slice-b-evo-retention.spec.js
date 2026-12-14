/**
 * PR #82 Slice B — EVO confirmation footer tone + ASEC/A9Garage labels + durable retention.
 * Shelby + McLaren Senna GTR against disposable published+activated fixture releases
 * (CI-safe). Uses Custom Build "Save changes" durable path. Never touches tw5126.
 */
import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir, readFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';
import {shelbyRaw} from '../tests/helpers/evo-shelby-fixture.js';
import {
  buildEvoReferenceDocument,
  normalizeA9EvoDocument,
  normalizeAsecEvoDocument,
} from '../src/evo-reference.js';
import {buildEvoReleases} from '../src/evo-catalog-release.js';
import {activateEvoRelease, publishEvoReleases} from '../server/evo-catalog-store.mjs';
import {empty, ingest} from '../src/model.js';

const SCREENSHOTS = process.env.GL_PR83_SCREENSHOTS || '';
async function capture(page, name) {
  if (!SCREENSHOTS) return;
  await mkdir(SCREENSHOTS, {recursive: true});
  await page.screenshot({path: join(SCREENSHOTS, `${name}.png`), fullPage: true, animations: 'disabled'});
}

const SHELBY = {
  id: 'ford-shelby-gt350r',
  name: 'Ford Shelby GT350R',
  maxStars: 5,
  class: 'B',
  manualRank: 3048,
  engineUpgrade: 'engine_overload',
  asecId: 21,
};
const SENNA = {
  id: 'mclaren-senna-gtr',
  name: 'McLaren Senna GTR',
  maxStars: 5,
  class: 'A',
  manualRank: 4475,
  engineUpgrade: 'engine_heavy',
  asecId: 190,
};
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const FIXTURE_AT = '2026-12-14T05:00:00.000Z';

function sennaRaw() {
  const raw = shelbyRaw();
  raw.info = {name: SENNA.name};
  const upgrade = raw.parts.engine.find((part) => part.id === 'engine_overload');
  if (upgrade) {
    upgrade.id = 'engine_heavy';
    upgrade.type = 'heavy';
    upgrade.name = 'V8 Biturbo 4.0L Apex';
  }
  return raw;
}

function starReference({id, maxStars, class: carClass}) {
  const stats = {rank: 2548, top_speed_mph: 186.3, acceleration: 75.06, handling: 58.97, nitro: 52.93};
  const fill = Object.fromEntries(METRICS.map((metric) => [metric, maxStars]));
  const epic = Object.fromEntries(METRICS.map((metric) => [metric, 2]));
  return {
    car_id: id,
    class: carClass,
    max_stars: maxStars,
    evo_supported: true,
    stock_stats: {rank: 2000, top_speed_mph: 180, acceleration: 70, handling: 50, nitro: 40},
    max_stats: stats,
    raw: {
      evo_supported: true,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= maxStars; slot++) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 500});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 800});
        }
        rows.push({metric, kind: 'epic', slot: 1, required_stars: maxStars - 1, credits: 5000});
        rows.push({metric, kind: 'epic', slot: 2, required_stars: maxStars, credits: 6000});
        return rows;
      }),
      star_profiles: {
        [maxStars]: {
          stage: maxStars,
          common: fill,
          rare: fill,
          epic,
          stats,
        },
      },
    },
  };
}

/** Historical raw.evo=false — must not block supported actual EVO configuration. */
function dualCarGarage() {
  const cars = [SHELBY, SENNA].map((spec) => ({
    carId: spec.id,
    car: spec.name,
    locked: false,
    star: spec.maxStars,
    upgStar: spec.maxStars,
    evo: false,
    manualRank: spec.manualRank,
    class: spec.class,
    performance_source: 'calculated',
  }));
  const state = ingest(empty(), {a9garage_export: 1, cars});
  state.catalog = {
    [SHELBY.id]: starReference(SHELBY),
    [SENNA.id]: starReference(SENNA),
  };
  for (const spec of [SHELBY, SENNA]) {
    const car = state.cars.find((row) => row.raw.carId === spec.id);
    car.class = spec.class;
    car.maxStars = spec.maxStars;
    car.parts = {};
  }
  return state;
}

async function publishActivatedFixtureCatalog(pool) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  for (const file of ['db/006_evo_catalog_publication.sql', 'db/007_evo_pointer_deactivate.sql']) {
    await pool.query(await readFile(join(root, file), 'utf8'));
  }
  const shelby = shelbyRaw();
  const senna = sennaRaw();
  const doc = buildEvoReferenceDocument({
    asecVehicles: [
      normalizeAsecEvoDocument(shelby, {asecId: SHELBY.asecId, acquiredAt: FIXTURE_AT}),
      normalizeAsecEvoDocument(senna, {asecId: SENNA.asecId, acquiredAt: FIXTURE_AT}),
    ],
    a9Vehicles: [
      normalizeA9EvoDocument(shelby, {displayName: SHELBY.name, acquiredAt: FIXTURE_AT}),
      normalizeA9EvoDocument(senna, {displayName: SENNA.name, acquiredAt: FIXTURE_AT}),
    ],
    acquiredAt: FIXTURE_AT,
  });
  const published = await publishEvoReleases(pool, buildEvoReleases(doc), {
    publishedBy: 'pr82-slice-b',
    reuseAttestation: true,
  });
  const byProvider = Object.fromEntries(published.map((row) => [row.provider, row.release_id]));
  expect(byProvider['asec-evo'], 'asec-evo published').toBeTruthy();
  expect(byProvider['a9garage-evo'], 'a9garage-evo published').toBeTruthy();
  await activateEvoRelease(pool, {
    provider: 'asec-evo',
    releaseId: byProvider['asec-evo'],
    actor: 'pr82-slice-b',
  });
  await activateEvoRelease(pool, {
    provider: 'a9garage-evo',
    releaseId: byProvider['a9garage-evo'],
    actor: 'pr82-slice-b',
  });
}

async function openCarEditor(page, carId) {
  const card = page.locator(`article.vehicle-card[data-car-id="${carId}"]`);
  await expect(card).toBeVisible();
  await card.getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

async function configureActualEvoAndDurableSave(page, dialog, spec) {
  await dialog.getByRole('radiogroup', {name: /Performance source/i})
    .getByRole('radio', {name: /Calculated/i}).click();

  // Historical evo=false still offers Actual EVO when catalog-capable.
  await dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'})
    .getByRole('radio', {name: 'EVO Tuned'}).click();
  await dialog.getByRole('button', {name: /Confirm actual EVO Tuned and apply gold-max/i}).click();

  const footerOk = dialog.locator('footer [data-footer-tone="success"]');
  await expect(footerOk).toBeVisible();
  await expect(footerOk).toHaveClass(/config-ok/);
  await expect(footerOk).toContainText(/Actual EVO Tuned confirmed/i);
  await expect(dialog.locator('footer .config-error')).toHaveCount(0);
  await capture(page, `${spec.id}-01-success-tone`);

  const providerDetails = dialog.locator('details.cb-evo-provider-details');
  await providerDetails.locator('summary').click();
  await expect(providerDetails).toHaveAttribute('open', '');
  const pref = dialog.getByRole('radiogroup', {name: 'Workspace catalog preference'});
  await expect(pref.getByText('Prefer ASEC catalog', {exact: true})).toBeVisible();
  await expect(pref.getByText('Prefer A9Garage catalog', {exact: true})).toBeVisible();
  await expect(pref.getByText(/primary catalog/i)).toHaveCount(0);
  await expect(pref.getByText(/secondary catalog/i)).toHaveCount(0);

  const providerGroup = dialog.getByRole('radiogroup', {name: 'EVO provider'});
  const asecRadio = providerGroup.getByRole('radio', {name: /ASEC/});
  const a9Radio = providerGroup.getByRole('radio', {name: /A9Garage/});
  if (await asecRadio.isEnabled()) await asecRadio.click();
  else if (await a9Radio.isEnabled()) await a9Radio.click();
  else throw new Error(`No enabled EVO provider for ${spec.id}`);
  await dialog.getByRole('button', {name: /Set all EVO components to stock/i}).click();
  const engine = dialog.getByLabel('Engine equipped');
  const engineValues = await engine.evaluate((select) => [...select.options].map((opt) => opt.value));
  const engineChoice = engineValues.find((value) => value.includes(spec.engineUpgrade))
    || engineValues.find((value) => /overload|heavy|apex|cast.?iron/i.test(value) && !/stock/i.test(value))
    || engineValues.find((value) => value && !/stock/i.test(value));
  expect(engineChoice, `upgrade engine option for ${spec.id}`).toBeTruthy();
  await engine.selectOption(engineChoice);
  await expect(dialog).toContainText(/Owned \(equipped\)/);

  await expect(
    dialog.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}),
  ).toBeChecked();
  await expect(dialog).toContainText(/rank|EVO Tuned|calculated/i);
  await capture(page, `${spec.id}-02-equipped`);

  await dialog.locator('footer').getByRole('button', {name: 'Save changes', exact: true}).click();
  const confirm = dialog.getByRole('group', {name: 'Confirm save'});
  await expect(confirm).toContainText('PostgreSQL');
  await capture(page, `${spec.id}-03-durable-confirm`);
  await confirm.getByRole('button', {name: 'Confirm and save to PostgreSQL', exact: true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, {timeout: 30_000});
  await expect(page.locator('.save-chip')).toHaveText('Saved', {timeout: 30_000});
  await capture(page, `${spec.id}-04-saved`);
  return engineChoice;
}

test.use({viewport: {width: 1440, height: 1000}, trace: 'off'});

test('disposable: Shelby + Senna durable EVO Save changes retention', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD || Number(process.env.GL_DB_PORT) !== 5556,
    'Requires GL_DB_PASSWORD and GL_DB_PORT=5556');
  test.setTimeout(360_000);
  page.setDefaultTimeout(25_000);

  const db = await createIsolatedSchema();
  let api;
  let vite;
  const equippedEngines = {};
  try {
    await publishActivatedFixtureCatalog(db.pool);

    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({
      configFile: join(process.cwd(), 'vite.config.js'),
      envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-pr82-slice-b',
      server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
    });
    await vite.listen();

    const username = `b82_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(20).toString('hex');
    await page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'});
    await page.getByLabel('Username', {exact: true}).fill(username);
    await page.getByLabel('Password', {exact: true}).fill(password);
    await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
    await page.getByRole('button', {name: 'Create owner account'}).click();
    await expect(page).toHaveURL(`${url}/app`);

    const putStatus = await page.evaluate(async ({apiBase, state}) => {
      const me = await (await fetch(`${apiBase}/auth/me`, {credentials: 'include'})).json();
      const put = await fetch(`${apiBase}/workspace`, {
        method: 'PUT',
        credentials: 'include',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken},
        body: JSON.stringify({revision: 0, state}),
      });
      return put.status;
    }, {apiBase: api.base, state: dualCarGarage()});
    expect(putStatus).toBe(200);

    await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});

    for (const spec of [SHELBY, SENNA]) {
      await test.step(`${spec.name}: actual EVO + durable Save changes`, async () => {
        const dialog = await openCarEditor(page, spec.id);
        equippedEngines[spec.id] = await configureActualEvoAndDurableSave(page, dialog, spec);
        await page.evaluate(async ({apiBase, carId, engineUpgrade}) => {
          const remote = await (await fetch(`${apiBase}/workspace`, {credentials: 'include'})).json();
          const saved = remote.state.cars.find((row) => row.raw.carId === carId);
          if (!saved?.evo_configuration) throw new Error(`no evo_configuration for ${carId}`);
          const blob = JSON.stringify(saved.evo_configuration);
          if (!blob.includes(engineUpgrade)) {
            throw new Error(`engine ${engineUpgrade} missing in ${blob.slice(0, 400)}`);
          }
        }, {apiBase: api.base, carId: spec.id, engineUpgrade: equippedEngines[spec.id]});
      });
    }

    await test.step('PostgreSQL reload retains both EVO configurations', async () => {
      await page.evaluate(() => localStorage.clear());
      await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
      await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();

      for (const spec of [SHELBY, SENNA]) {
        const again = await openCarEditor(page, spec.id);
        await expect(
          again.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}),
        ).toBeChecked();
        await expect(again.getByLabel('Engine equipped')).toHaveValue(equippedEngines[spec.id]);
        const againDetails = again.locator('details.cb-evo-provider-details');
        await againDetails.locator('summary').click();
        await expect(
          again.getByRole('radiogroup', {name: 'Workspace catalog preference'})
            .getByText('Prefer ASEC catalog', {exact: true}),
        ).toBeVisible();
        await again.locator('footer').getByRole('button', {name: 'Cancel', exact: true}).click();
        await expect(again).toHaveCount(0);
      }
    });

    await test.step('Manual performance source durable round-trip (Shelby)', async () => {
      const dialog = await openCarEditor(page, SHELBY.id);
      await dialog.getByRole('radio', {name: /Manual/i}).check();
      await dialog.getByLabel('Manual rank', {exact: true}).fill('3100');
      await dialog.getByLabel('Manual top_speed_mph', {exact: true}).fill('200');
      await dialog.getByLabel('Manual acceleration', {exact: true}).fill('80');
      await dialog.getByLabel('Manual handling', {exact: true}).fill('70');
      await dialog.getByLabel('Manual nitro', {exact: true}).fill('60');
      await dialog.locator('footer').getByRole('button', {name: 'Save changes', exact: true}).click();
      await dialog.getByRole('button', {name: 'Confirm and save to PostgreSQL', exact: true}).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, {timeout: 30_000});
      await page.evaluate(() => localStorage.clear());
      await page.goto(`${url}/app/garage`, {waitUntil: 'domcontentloaded'});
      const card = page.locator(`article.vehicle-card[data-car-id="${SHELBY.id}"]`);
      await expect(card.locator('[data-stat="rank"] b')).toHaveText('3,100');
      // Slice D may place Manual on the rank foot or as shared card provenance.
      await expect(card).toContainText(/Manual/i);
      const again = await openCarEditor(page, SHELBY.id);
      await expect(
        again.getByRole('radiogroup', {name: 'Standard or EVO Tuned'}).getByRole('radio', {name: 'EVO Tuned'}),
      ).toBeChecked();
      await expect(again.getByRole('radio', {name: /Manual/i})).toBeChecked();
    });
  } finally {
    await vite?.close().catch(() => {});
    await api?.close?.().catch(() => {});
    await db?.drop?.().catch(() => {});
  }
});
