import {expect, test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, freePort, startApi} from '../tests/helpers/local-account-fixture.js';

test.use({trace: 'off', screenshot: 'off', video: 'off'});
const screenshotDir = process.env.GL_ACCOUNT_SECURITY_SCREENSHOTS;

async function keyboardToggle(page, label, autocomplete, noun = 'password') {
  const field = page.getByLabel(label, {exact: true});
  await expect(field).toHaveAttribute('type', 'password');
  await expect(field).toHaveAttribute('autocomplete', autocomplete);
  await field.focus();
  await page.keyboard.press('Tab');
  const toggle = page.locator(':focus');
  await expect(toggle).toHaveAccessibleName(`Show ${noun}`);
  await page.keyboard.press('Space');
  await expect(field).toHaveAttribute('type', 'text');
  await expect(toggle).toHaveAccessibleName(`Hide ${noun}`);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(field).toHaveAttribute('type', 'password');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
}

async function capture(page, name) {
  if (!screenshotDir) return;
  await mkdir(screenshotDir, {recursive: true});
  await page.screenshot({path: join(screenshotDir, `${name}.png`), fullPage: true, animations: 'disabled'});
}

test('disposable owner: setup, Settings, delete reauthentication, password change and login', async ({page}) => {
  test.skip(!process.env.GL_DB_PASSWORD, 'Requires PostgreSQL for a disposable schema and API');
  page.setDefaultTimeout(8000);
  const db = await createIsolatedSchema();
  let api, vite;
  try {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    api = await startApi(db.schema, {GL_ALLOWED_ORIGINS: url});
    vite = await createServer({configFile: false, envFile: false,
      define: {'import.meta.env.VITE_GL_API_URL': JSON.stringify(api.base)},
      cacheDir: 'node_modules/.vite-account-security', server: {host: '127.0.0.1', port, strictPort: true, hmr: false}});
    await test.step('Start the isolated UI server', () => vite.listen());
    const username = 'settings_fixture';
    const password = randomBytes(20).toString('hex');
    const replacement = randomBytes(20).toString('hex');
    await test.step('Open first-time setup', () => page.goto(`${url}/setup`, {waitUntil: 'domcontentloaded'}));
    await keyboardToggle(page, 'Password', 'new-password');
    await expect(page.getByText('Forgot password?')).toHaveCount(0);
    await keyboardToggle(page, 'Bootstrap token', 'off', 'bootstrap token');
    await capture(page, 'setup');
    await page.getByLabel('Username', {exact: true}).fill(username);
    await page.getByLabel('Password', {exact: true}).fill(password);
    await page.getByLabel('Bootstrap token', {exact: true}).fill(BOOTSTRAP_TOKEN);
    await page.getByRole('button', {name: 'Create owner account'}).click();
    await expect(page).toHaveURL(`${url}/app`);
    await page.goto(`${url}/app/settings`);
    const chip = page.locator('.save-chip');
    await expect(chip).toHaveText('No server copy');
    const save = page.getByRole('button', {name: 'Save to PostgreSQL'});
    await page.getByRole('button', {name: 'Connect / inspect'}).click();
    let acknowledge;
    const release = new Promise((resolve) => { acknowledge = resolve; });
    await page.route(api.base + '/workspace', async (route) => {
      if (route.request().method() === 'PUT') await release;
      await route.continue();
    });
    page.once('dialog', (d) => d.accept());
    await save.click();
    try { await expect(chip).toHaveText('Saving'); } finally { acknowledge(); }
    await expect(chip).toHaveText('Saved');
    await page.unroute(api.base + '/workspace');
    await page.reload();
    await expect(chip).toHaveAttribute('title', /revision 1/);
    await expect(page.getByText('Your account garage loaded from PostgreSQL.')).toBeVisible();
    await expect(page.getByText('Not inspected', {exact: false})).toBeVisible();
    await expect(page.locator('.settings-sections h2')).toHaveText(
      ['Account identity', 'Security', 'Preferences', 'Storage & backups', 'Advanced administration', 'Danger zone']);
    for (const [label, autocomplete] of [['Current password', 'current-password'], ['New password', 'new-password'],
      ['Confirm new password', 'new-password'], ['Current password for deletion', 'current-password']]) {
      await keyboardToggle(page, label, autocomplete);
    }

    for (const [name, width, height] of [['desktop', 1280, 900], ['mobile', 390, 844]]) {
      await page.setViewportSize({width, height});
      await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await capture(page, `settings-${name}`);
    }
    // A server-acknowledged copy and a browser-cache quota warning can coexist.
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key.startsWith('garageledger-v01:')) throw new DOMException('Full', 'QuotaExceededError');
        return original.call(this, key, value);
      };
    });
    await page.reload();
    await expect(page.getByText(/loaded from PostgreSQL into memory/)).toBeVisible();
    await expect(chip).toHaveText('Saved');
    const danger = page.getByRole('form', {name: 'Delete server garage'});
    const remove = danger.getByRole('button', {name: 'Delete server garage'});
    await expect(remove).toBeDisabled();
    const deletionPassword = danger.getByLabel('Current password for deletion', {exact: true});
    await deletionPassword.fill(replacement);
    page.once('dialog', (d) => d.dismiss());
    await remove.click();
    await expect(chip).toHaveText('Saved');
    page.once('dialog', (d) => d.accept());
    await remove.click();
    await expect(page.getByText('Current password is incorrect')).toBeVisible();
    await expect(chip).toHaveText('Saved');
    await deletionPassword.fill(password);
    const dialogPromise = page.waitForEvent('dialog');
    const click = remove.click();
    const dialog = await dialogPromise;
    expect(dialog.message()).toContain(username);
    await dialog.accept();
    await click;
    await expect(chip).toHaveText('No server copy');
    await expect(save).toBeDisabled();
    await expect(page.getByRole('button', {name: 'Restore inspected snapshot'})).toBeDisabled();

    await page.getByLabel('Current password', {exact: true}).fill(password);
    await page.getByLabel('New password', {exact: true}).fill(replacement);
    await page.getByLabel('Confirm new password', {exact: true}).fill(password);
    await page.getByRole('button', {name: 'Change password'}).click();
    await expect(page.getByRole('alert')).toHaveText('New passwords do not match.');
    await page.getByLabel('Confirm new password', {exact: true}).fill(replacement);
    await page.getByRole('button', {name: 'Change password'}).click();
    await expect(page).toHaveURL(`${url}/login`);
    await keyboardToggle(page, 'Password', 'current-password');
    await test.step('Forgot password discloses CLI help without a reset form', async () => {
      const help = page.locator('details').filter({has: page.getByText('Forgot password?', {exact: true})});
      const instructions = help.getByText(/administrative CLI in docs\/AUTH.md/);
      await expect(instructions).toBeHidden();
      await help.locator('summary').focus();
      await page.keyboard.press('Enter');
      await expect(instructions).toBeVisible();
      await expect(help).toContainText('There is no email reset link or online reset form');
      await expect(help.locator('input, form, button, a')).toHaveCount(0);
      await expect(page.locator('.auth-card form')).toHaveCount(1);
      await help.locator('summary').click();
      await expect(instructions).toBeHidden();
    });
    await capture(page, 'login');
    await page.getByLabel('Username', {exact: true}).fill(username);
    await page.getByLabel('Password', {exact: true}).fill(replacement);
    await page.locator('.auth-card').getByRole('button', {name: 'Sign in', exact: true}).click();
    await expect(page).toHaveURL(/\/app(?:\/settings)?$/);
  } finally {
    await vite?.close();
    await api?.stop();
    await db.drop();
  }
});
