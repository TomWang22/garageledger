#!/usr/bin/env node
/**
 * PR #32 browser acceptance: local_account setup → sign in → save → sign out → sign in.
 * Runs API (8799) and Vite (5199) against a throwaway schema; never touches live public rows.
 *
 *   node --env-file=.env tools/pr32_browser_acceptance.mjs
 */
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {chromium} from '@playwright/test';
import {requireGarageLedgerPort} from './require-db-port.mjs';

const schema = `gl_pr32_smoke_${randomBytes(4).toString('hex')}`;
const token = randomBytes(16).toString('hex');
const dbPort = requireGarageLedgerPort();
const pool = new pg.Pool({host: '127.0.0.1', port: dbPort, database: 'garageledger', user: 'garageledger', password: process.env.GL_DB_PASSWORD, options: `-c search_path=${schema},public`});
await pool.query(`CREATE SCHEMA ${schema}`);
const procs = [];
const shots = [];
try {
  for (const f of ['001.sql', '002_personal_normalized.sql', '003_persistence_hardening.sql', '004_tenant_rls.sql', '005_accounts.sql']) {
    await pool.query(readFileSync(`db/${f}`, 'utf8'));
  }
  const baseEnv = {PATH: process.env.PATH, HOME: process.env.HOME};
  procs.push(spawn(process.execPath, ['server/local.mjs'], {env: {...baseEnv, GL_DB_PASSWORD: process.env.GL_DB_PASSWORD, GL_DB_PORT: String(dbPort), GL_API_PORT: '8799', GL_AUTH_MODE: 'local_account', GL_BOOTSTRAP_TOKEN: token, GL_ALLOWED_ORIGINS: 'http://127.0.0.1:5199', PGOPTIONS: `-c search_path=${schema},public`}, stdio: 'inherit'}));
  procs.push(spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5199', '--strictPort'], {env: {...baseEnv, VITE_GL_API_URL: 'http://127.0.0.1:8799'}, stdio: 'ignore'}));
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch('http://127.0.0.1:5199')).ok && (await fetch('http://127.0.0.1:8799/health')).ok) break; } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const browser = await chromium.launch({channel: 'chrome'});
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  page.on('dialog', (d) => d.accept());
  await page.goto('http://127.0.0.1:5199/?workspace=personal-garage');
  await page.getByRole('heading', {name: 'Set up owner account'}).waitFor();
  await page.screenshot({path: 'test-results/pr32-setup.png'}); shots.push('test-results/pr32-setup.png');
  await page.getByLabel('Username').fill('garage_owner');
  await page.getByLabel('Password').fill('owner passphrase 2026');
  await page.getByLabel('Bootstrap token').fill(token);
  await page.getByRole('button', {name: 'Create account'}).click();
  await page.getByText('ACCOUNT · garage_owner').waitFor();
  console.log('url-after-login', page.url(), 'workspace query ignored:', !(await page.getByText('personal-garage').count()));
  await page.getByRole('button', {name: 'Settings'}).click();
  await page.getByRole('button', {name: 'Connect / inspect'}).click();
  await page.getByText(/Connected · account garage_owner revision 0/).waitFor();
  await page.getByRole('button', {name: 'Save to PostgreSQL'}).click();
  await page.getByText(/Database saved · account garage_owner revision 1/).waitFor();
  await page.screenshot({path: 'test-results/pr32-settings.png'}); shots.push('test-results/pr32-settings.png');
  const cookies = await page.context().cookies();
  console.log('cookie', cookies.map((c) => ({name: c.name, httpOnly: c.httpOnly, sameSite: c.sameSite})));
  console.log('localStorage has csrf/password:', await page.evaluate(() => JSON.stringify(localStorage).match(/csrf|passphrase/i) !== null));
  await page.getByRole('button', {name: 'Sign out'}).click();
  await page.getByRole('heading', {name: 'Sign in'}).waitFor();
  await page.getByLabel('Username').fill('garage_owner');
  await page.getByLabel('Password').fill('owner passphrase 2026');
  await page.getByRole('button', {name: 'Sign in'}).click();
  await page.getByText('ACCOUNT · garage_owner').waitFor();
  console.log('smoke: OK');
  await browser.close();
} finally {
  for (const p of procs) p.kill();
  await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  await pool.end();
}
