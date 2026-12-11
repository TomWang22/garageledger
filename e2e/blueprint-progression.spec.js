import {expect, request, test} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, statSync} from 'node:fs';
import path from 'node:path';
import {unpackA9Details} from '../src/a9-details.js';
import {summarizeScheduleCoverage} from '../src/blueprint-schedule.js';
import {refreshCatalogBlueprints} from '../src/catalog-blueprint-refresh.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {evoRecordedInstalled} from '../src/collection-evo.js';
import {stableStringify} from '../src/shell-chrome.js';

const credentialsFile = process.env.GL_VISUAL_CREDENTIALS_FILE;
// Explicit opt-in rehearsal from a private backup, never a fallback for failed authentication.
const offlineBackup = process.env.GL_BLUEPRINT_OFFLINE_BACKUP;
const api = 'http://127.0.0.1:8791';
const owner = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
const expectedBaseline = {
  records: 300, unlocked: 276, locked: 24, maximum: 226, below: 50, balances: 0,
  evo: 13, pending: 227, exact: 227, tracker: 49,
};
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const git = (...args) => execFileSync('git', args, {encoding: 'utf8'}).trim();
const hash = value => createHash('sha256').update(stableStringify(value)).digest('hex');
const card = (page, id) => page.locator(`article.vehicle-card[data-car-id="${id}"]`);
const button = (page, name) => page.getByRole('button', {name, exact: true});

function credentials() {
  expect(statSync(credentialsFile).mode & 0o077).toBe(0);
  const text = readFileSync(credentialsFile, 'utf8');
  const field = name => new RegExp(`^\\s*${name}\\s*[:=]\\s*(.+?)\\s*$`, 'im')
    .exec(text)?.[1]?.replace(/^(["'])(.*)\1$/, '$2');
  const username = field('username'), password = field('password');
  if (username !== 'tw5126' || !password) throw Error('Expected isolated tw5126 credentials');
  return {username, password};
}

function baseline(state) {
  const cars = state.cars.filter(c => c.active && !c.raw.locked);
  const sources = cars.map(car => resolveCollectionStats(car, {mode: 'Auto', catalog: state.catalogViews.asec}).source);
  return {
    records: state.cars.length, unlocked: cars.length, locked: state.cars.filter(c => c.raw.locked).length,
    maximum: cars.filter(c => c.raw.star === c.maxStars).length, below: cars.filter(c => c.raw.star < c.maxStars).length,
    balances: state.cars.filter(c => c.blueprintInventory?.balance != null).length,
    evo: cars.filter(evoRecordedInstalled).length,
    pending: cars.filter(c => c.configurationConfirmation?.kind?.startsWith('acceptance_tooling_')).length,
    exact: sources.filter(s => s === 'reference_endpoint').length, tracker: sources.filter(s => s === 'tracker').length,
  };
}

function refreshOffline(state) {
  const repo = path.dirname(git('rev-parse', '--path-format=absolute', '--git-common-dir'));
  const dir = process.env.GL_PRIVATE_CATALOG_DIR || path.join(repo, 'private');
  const lite = json(path.join(dir, 'api_cars_lite.json'));
  return refreshCatalogBlueprints(state, {
    asecDoc: json(path.join(dir, 'asec-cohort-normalized.json')),
    a9Doc: {
      provider: 'a9garage-details', version: `observed-details-v${lite.v}`,
      cars: unpackA9Details(json(path.join(dir, 'api_cars_details.json')), lite),
    },
  });
}

async function openGarage(page) {
  await page.goto(offlineBackup ? '/app/garage?workspace=validation-rc1-blueprint' : '/app/garage');
  await expect(page.locator('article.vehicle-card')).toHaveCount(276, {timeout: 60_000});
}

async function importBackup(page, state) {
  await button(page, 'Import & Review').click();
  await page.getByRole('tab', {name: 'File import'}).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'refreshed-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(state)),
  });
  await expect(page.getByText('Preview: 276 active cars. Review before applying.')).toBeVisible();
  await button(page, 'Apply import').click();
  await button(page, 'My Garage').click();
}

async function exportBackup(page) {
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: /Backup JSON/}).click();
  return json(await (await download).path());
}

test.use({trace: 'off', viewport: {width: 1440, height: 1000}});

test.describe(`Star and blueprint progression: ${offlineBackup ? 'offline backup rehearsal' : 'authenticated tw5126'}`, () => {
  test.skip(!credentialsFile && !offlineBackup, 'Requires the isolated account credentials or an explicit offline backup');
  test.describe.configure({mode: 'serial', timeout: 180_000});
  let client, csrf, cookies, original, refreshed, screenshotDir, attemptedHash, writtenRevision;

  async function workspace() {
    const response = await client.get('/workspace');
    expect(response.status()).toBe(200);
    try { return await response.json(); } finally { await response.dispose(); }
  }

  async function put(revision, state) {
    const response = await client.put('/workspace', {
      headers: {'X-CSRF-Token': csrf}, data: {revision, state}, timeout: 60_000,
    });
    expect(response.status()).toBe(200);
    return (await response.json()).revision;
  }

  const capture = (target, name) => target.screenshot({path: path.join(screenshotDir, `${name}.png`), animations: 'disabled'});

  test.beforeAll(async () => {
    expect(process.env.GL_APP_URL).toBe('http://127.0.0.1:5191');
    expect(process.env.GL_API_URL).toBe(api);
    screenshotDir = path.join(path.dirname(credentialsFile || offlineBackup), `star-blueprint-visual-${git('rev-parse', '--short', 'HEAD')}`, offlineBackup ? 'offline-copy' : '');
    mkdirSync(screenshotDir, {recursive: true, mode: 0o700});
    if (offlineBackup) {
      original = {state: json(offlineBackup)};
    } else {
      client = await request.newContext({baseURL: api});
      const login = await client.post('/auth/login', {data: credentials()});
      expect(login.status()).toBe(200);
      const auth = await login.json();
      expect(auth.ownerKey).toBe(owner);
      csrf = auth.csrfToken;
      cookies = (await client.storageState()).cookies;
      original = await workspace();
    }
    expect(baseline(original.state)).toEqual(expectedBaseline);
    refreshed = refreshOffline(original.state);
  });

  test.afterAll(async () => {
    try {
      if (!original || offlineBackup) return;
      let current = await workspace();
      const originalHash = hash(original.state);
      if (hash(current.state) !== originalHash) {
        // A confirmed revision also permits cleanup if the server failed a parity assertion.
        // With a lost PUT response, require both the expected revision and our exact payload.
        if (writtenRevision != null) expect(current.revision).toBe(writtenRevision);
        else {
          expect(hash(current.state)).toBe(attemptedHash);
          expect(Number(current.revision)).toBe(Number(original.revision) + 1);
        }
        await put(current.revision, original.state);
        current = await workspace();
      }
      expect(hash(current.state)).toBe(originalHash);
      expect(baseline(current.state)).toEqual(expectedBaseline);
      console.log(`Restored workspace: revision ${original.revision} → ${current.revision}; SHA-256 ${originalHash}; zero personal balances.`);
    } finally {
      if (csrf) await client.post('/auth/logout', {data: {}, headers: {'X-CSRF-Token': csrf}});
      await client?.dispose();
    }
  });

  test('audits the original garage and the compatible offline catalog refresh', () => {
    expect(hash(refreshed.cars)).toBe(hash(original.state.cars));
    expect(baseline(refreshed)).toEqual(expectedBaseline);
    const schedules = refreshed.cars.map(c => refreshed.catalog[c.raw.carId]?.raw.blueprint_schedule);
    const coverage = summarizeScheduleCoverage(schedules);
    expect(coverage).toEqual({cars: 300, sourceAvailability: {asec: 276, a9: 296, tracker: 276},
      complete: 299, conflictFree: 299, unresolved: {unlock: 2}});
    const ford = refreshed.catalog['ford-gt'].raw.blueprint_schedule;
    expect(ford.unlock.kind).toBe('unknown');
    expect(ford.transitions).toMatchObject({2: 18, 3: 24, 4: 36});
    expect(ford.conflicts.map(c => c.path)).toContain('unlock');
    expect(refreshed.catalogViews.asec['ford-gt'].raw.blueprint_schedule.unlock.cost).toBe(30);
    expect(refreshed.catalogViews.a9['ford-gt'].raw.blueprint_schedule.unlock.cost).toBe(30);
  });

  test('exercises wallet edits, key readiness, reload and changed star context', async ({page}) => {
    let browserFixture = original.state;
    if (offlineBackup) {
      // Serve only the explicit local lab slot. No request in this browser reaches the account API.
      await page.route(`${api}/**`, route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/health') return route.fulfill({json: {mode: 'local'}});
        if (url.pathname === '/dev/workspace/validation-rc1-blueprint' && route.request().method() === 'GET') {
          return route.fulfill({json: {state: browserFixture, revision: 1}});
        }
        return route.fulfill({status: 404, json: {}});
      });
    } else {
      await page.context().addCookies(cookies);
    }
    await openGarage(page);
    await importBackup(page, refreshed);
    const policy = page.getByLabel('Collection reference catalog policy');
    const filter = page.getByLabel('Filter by progression');
    const search = page.getByLabel('Search cars');
    const cards = page.locator('article.vehicle-card');
    const car = card(page, 'ares-panther'), lockedName = 'Arash Imperium';
    const cost = refreshed.catalog['ares-panther'].raw.blueprint_schedule.transitions[2];
    expect(cost).toBeGreaterThan(1);
    await page.locator('.collection-advanced summary').click();
    await policy.selectOption('asec_only');

    await test.step('Identify max stars, the 50 below maximum, Stock and unknown wallets', async () => {
      await filter.selectOption('maximum');
      await expect(cards).toHaveCount(226);
      await expect(card(page, 'ford-gt')).toContainText('Maximum stars reached');
      await expect(card(page, 'ford-gt')).not.toContainText(/Next \d★|Ready to star up/);
      await filter.selectOption('below_maximum');
      await expect(cards).toHaveCount(50);
      await expect(page.locator('.collection-page')).toContainText('50 cars · Auto');
      await capture(page, '05-below-max-filter');
      await expect(car.getByRole('img', {name: '1 of 6 stars owned'})).toContainText('★☆☆☆☆☆');
      await expect(car).toContainText('Upgrade reference · Stock');
      await expect(car).toContainText(`${cost} BP needed · BP balance unknown`);
      await capture(car, '02-stock-upgrade-reference');
    });

    await test.step('Record zero, partial, exactly sufficient and surplus without consuming BP', async () => {
      await button(car, 'Edit').click();
      const editor = page.getByRole('dialog');
      await button(editor, 'Blueprint progression').click();
      const balance = editor.getByLabel('Ares Panther blueprint balance');
      await expect(balance).toHaveValue('');
      await editor.getByText('Reference schedule', {exact: true}).click();
      for (const amount of [0, cost - 1, cost, cost + 7]) {
        await balance.fill(String(amount));
        await button(editor, 'Save inventory (1)').click();
        await expect(editor).toContainText(`${amount}/${cost} BP`);
        await expect(editor.getByRole('img', {name: '1 of 6 stars owned'})).toBeVisible();
        if (amount < cost) {
          await expect(editor).toContainText(`${cost - amount} short`);
          await expect(editor).not.toContainText('Ready to star up');
        } else {
          await expect(editor).toContainText('Ready to star up');
        }
        if (amount === cost - 1) await capture(page, '04-editor-inventory');
      }
      await button(editor, 'Close').click();
      await filter.selectOption('bp_ready');
      await expect(cards).toHaveCount(1);
      await expect(car).toContainText(`${cost + 7}/${cost} BP`);
      await car.scrollIntoViewIfNeeded();
      await capture(page, '01-collection-stars-progression');
      await filter.selectOption('unknown_inventory');
      await expect(car).toHaveCount(0);
      await filter.selectOption('below_maximum');
      await page.getByLabel('Sort collection').selectOption('next_star_shortfall');
      await expect(cards.first()).toHaveAttribute('data-car-id', 'ares-panther');
      await expect(page.locator('option[value="to_max_shortfall"]')).toHaveJSProperty('disabled', true);
    });

    await test.step('Distinguish a BP-ready locked car from a key-ready unlock', async () => {
      await policy.selectOption('merged_strict');
      await button(page, 'Blueprint inventory').click();
      await button(page, 'Locked cars (24)').click();
      await expect(page.getByLabel(/ blueprint balance$/)).toHaveCount(24);
      await button(page, 'Back to collection').click();
      await filter.selectOption('locked_or_key');
      await search.fill(lockedName);
      await page.getByText('Edit locked / key blueprint inventories', {exact: true}).click();
      const row = page.getByRole('group', {name: lockedName, exact: true});
      const key = row.getByLabel(`${lockedName} key owned`);
      const keyCost = refreshed.catalog['arash-imperium'].raw.blueprint_schedule.transitions[3];
      await expect(row).toContainText('Locked · Key ownership unknown');
      await row.getByLabel(`${lockedName} blueprint balance`).fill(String(keyCost));
      await button(page, 'Save inventory (1)').click();
      await expect(row).toContainText(`${keyCost}/${keyCost} BP`);
      await expect(row).not.toContainText(/Ready to unlock|Ready to star up/);
      await key.selectOption('yes');
      await button(page, 'Save inventory (1)').click();
      await expect(row).toContainText('Locked · Key owned');
      await expect(row).toContainText('Ready to unlock');
      await expect(row).not.toContainText('Ready to star up');
      await capture(page, '03-locked-progression');
    });

    await test.step(offlineBackup ? 'Reload the exported fixture in the browser lab' : 'Round-trip the edited backup through authenticated PostgreSQL', async () => {
      const edited = await exportBackup(page);
      const exceptEditedWallets = cars => cars.map(car => {
        if (!['ares-panther', 'arash-imperium'].includes(car.raw.carId)) return car;
        const {blueprintInventory, blueprintInventoryObservedLocked, ...unchanged} = car;
        return unchanged;
      });
      expect(hash(exceptEditedWallets(edited.cars))).toBe(hash(exceptEditedWallets(original.state.cars)));
      expect(baseline(edited)).toEqual({...expectedBaseline, balances: 2});
      const wallets = edited.cars.filter(c => c.blueprintInventory).map(c => [c.raw.carId, c.blueprintInventory]);
      expect(Object.fromEntries(wallets)).toMatchObject({
        'ares-panther': {balance: cost + 7, observedStars: 1, provenance: 'operator_manual'},
        'arash-imperium': {keyOwned: true, observedStars: 2, provenance: 'operator_manual'},
      });
      if (offlineBackup) {
        browserFixture = edited;
      } else {
        attemptedHash = hash(edited);
        writtenRevision = await put(original.revision, edited);
        expect(hash((await workspace()).state)).toBe(attemptedHash);
      }
      await openGarage(page);
      await expect(car).toContainText(`${cost + 7}/${cost} BP`);
    });

    await test.step('A changed ownership star invalidates, but does not spend, the saved wallet', async () => {
      await search.fill('Ares Panther');
      await button(page, 'Bulk edit').click();
      await page.getByLabel('Ares Panther stars', {exact: true}).fill('2');
      await button(page, 'Draft').click();
      await button(page, 'Collection').click();
      await expect(car.getByRole('img', {name: '2 of 6 stars owned'})).toBeVisible();
      await expect(car).toContainText('Re-record inventory');
      await expect(car).not.toContainText('Ready to star up');
      await filter.selectOption('unknown_inventory');
      await expect(car).toHaveCount(1);
      await button(car, 'Edit').click();
      const editor = page.getByRole('dialog');
      await button(editor, 'Blueprint progression').click();
      await expect(editor.getByLabel('Ares Panther blueprint balance')).toHaveValue(String(cost + 7));
      await expect(editor.getByLabel('Reaffirm Ares Panther balance')).toBeVisible();
    });
    if (offlineBackup) {
      browserFixture = original.state;
      await openGarage(page);
      expect(hash(await exportBackup(page))).toBe(hash(original.state));
    }
  });
});
