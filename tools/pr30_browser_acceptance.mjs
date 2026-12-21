#!/usr/bin/env node
/**
 * Isolated browser acceptance for PR #30.
 * Loads personal-garage-pr30 (rev-4 copy) via API. Blocks writes to live personal-garage.
 */
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import pg from 'pg';
import {chromium} from 'playwright';
import {storageKeyForWorkspace} from '../src/workspace-slot.js';
import {requireGarageLedgerPort} from './require-db-port.mjs';

function loadEnv() {
  const raw = readFileSync(new URL('../.env', import.meta.url), 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    const k = line.slice(0, i).trim();
    if (!(k in process.env)) process.env[k] = line.slice(i + 1).trim();
  }
}

async function ensureCopy() {
  loadEnv();
  const pool = new pg.Pool({
    host: '127.0.0.1',
    port: requireGarageLedgerPort(),
    database: 'garageledger',
    user: 'garageledger',
    password: process.env.GL_DB_PASSWORD,
  });
  try {
    const live = await pool.query(
      `SELECT revision::text AS revision, state FROM workspaces WHERE id = 'personal-garage'`,
    );
    if (!live.rows[0] || live.rows[0].revision !== '4') {
      throw new Error('Expected live personal-garage revision 4, got ' + live.rows[0]?.revision);
    }
    const copyId = 'personal-garage-pr30';
    await pool.query(
      `INSERT INTO workspaces(id, revision, state) VALUES ($1,$2,$3::jsonb)
       ON CONFLICT (id) DO UPDATE SET revision = EXCLUDED.revision, state = EXCLUDED.state`,
      [copyId, live.rows[0].revision, JSON.stringify(live.rows[0].state)],
    );
    return {copyId, liveRevision: live.rows[0].revision, pool};
  } catch (e) {
    await pool.end();
    throw e;
  }
}

function cardProbe(page, name) {
  return page.evaluate((carName) => {
    const cards = [...document.querySelectorAll('.vehicle-card')];
    const el = cards.find((c) => (c.innerText || '').includes(carName));
    if (!el) return null;
    const text = el.innerText || '';
    const source = (text.match(/\b(Calculated|Tracker|Unavailable|Verified|Reference)\b/) || [])[1] || null;
    const top = (text.match(/([\d.]+)\s*mph/i) || [])[1] || (text.includes('—') ? '—' : null);
    const rank = (text.match(/\b(4702)\b/) || [])[1] || null;
    return {name: carName, source, top, rank, snippet: text.slice(0, 320)};
  }, name);
}

async function main() {
  const {copyId, liveRevision, pool} = await ensureCopy();
  const app = process.env.GL_APP_URL || 'http://127.0.0.1:5174';
  const outDir = resolve('private/hci-audit-2026-12-10/pr30-browser-acceptance');
  mkdirSync(outDir, {recursive: true});

  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const context = await browser.newContext();
  await context.route('**/dev/workspace/**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.includes('/personal-garage') && !url.includes('personal-garage-pr30') && req.method() !== 'GET') {
      return route.fulfill({status: 403, body: 'blocked live personal-garage write'});
    }
    return route.continue();
  });
  const page = await context.newPage();

  await page.goto(`${app}/?workspace=${copyId}`, {waitUntil: 'domcontentloaded'});
  // Force PostgreSQL load: clear bloated/cached localStorage for this workspace.
  await page.evaluate((workspaceId) => {
    const key = `garageledger-v01:ws:${workspaceId}`;
    localStorage.removeItem(key);
    localStorage.removeItem(`garageledger.ui.catalogPolicy.v1:${workspaceId}`);
    localStorage.removeItem('garageledger.ui.collectionMode.v1');
  }, copyId);
  await page.reload({waitUntil: 'networkidle'});
  await page.waitForTimeout(1500);
  const notice = await page.locator('.notice').allTextContents();
  await page.getByRole('button', {name: 'My Garage', exact: true}).click();
  await page.waitForSelector('.collection-page', {timeout: 15000});
  await page.waitForTimeout(800);

  const cardCount = await page.locator('.vehicle-card').count();
  const beforePolicy = await page.locator('[data-catalog-policy]').first().getAttribute('data-catalog-policy');
  const recoveryVisible = await page.locator('[data-policy-recovery="asec"]').count();

  if (recoveryVisible) {
    await page.getByRole('button', {name: 'Use ASEC-only profiles'}).click();
  } else {
    await page.getByLabel('Collection reference catalog policy').selectOption('asec_only');
  }
  await page.waitForTimeout(600);

  const afterPolicy = await page.locator('[data-catalog-policy]').first().getAttribute('data-catalog-policy');
  const pref = await page.evaluate(
    () => localStorage.getItem('garageledger.ui.catalogPolicy.v1:personal-garage-pr30'),
  );

  await page.getByRole('button', {name: 'Auto', exact: true}).click();
  await page.waitForTimeout(400);

  const names = [
    'Acura 2017 NSX',
    'Acura NSX GT3 Evo',
    'Ajlani Drakuma',
    'Alfa Romeo Giulia GTAm',
  ];
  const autoAsec = {};
  for (const name of names) autoAsec[name] = await cardProbe(page, name);
  await page.screenshot({path: resolve(outDir, 'collection-asec-only-auto.png')});

  await page.getByRole('button', {name: 'Tracker', exact: true}).click();
  await page.waitForTimeout(500);
  const trackerMode = {};
  for (const name of names) trackerMode[name] = await cardProbe(page, name);
  await page.screenshot({path: resolve(outDir, 'collection-tracker-mode.png')});

  await page.reload({waitUntil: 'networkidle'});
  await page.getByRole('button', {name: 'My Garage', exact: true}).click();
  await page.waitForSelector('.collection-page');
  const afterReload = await page.locator('[data-catalog-policy]').first().getAttribute('data-catalog-policy');
  const prefAfterReload = await page.evaluate(
    () => localStorage.getItem('garageledger.ui.catalogPolicy.v1:personal-garage-pr30'),
  );

  await page.goto(`${app}/?workspace=validation-rc1-276`);
  await page.waitForTimeout(400);
  const validationPref = await page.evaluate(
    () => localStorage.getItem('garageledger.ui.catalogPolicy.v1:validation-rc1-276'),
  );
  const personalPrefStill = await page.evaluate(
    () => localStorage.getItem('garageledger.ui.catalogPolicy.v1:personal-garage-pr30'),
  );

  const liveCheck = await pool.query(`SELECT revision::text AS revision FROM workspaces WHERE id = 'personal-garage'`);
  await pool.end();

  const report = {
    copyId,
    live_revision_before: liveRevision,
    live_revision_after: liveCheck.rows[0].revision,
    notices: notice,
    card_count: cardCount,
    before_policy: beforePolicy,
    recovery_banner: recoveryVisible > 0,
    after_policy: afterPolicy,
    pref,
    after_reload_policy: afterReload,
    pref_after_reload: prefAfterReload,
    validation_pref: validationPref,
    personal_pref_still: personalPrefStill,
    auto_asec: autoAsec,
    tracker_mode: trackerMode,
  };
  writeFileSync(resolve(outDir, 'browser-assertions.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();

  const evo = autoAsec['Acura NSX GT3 Evo'];
  const giulia = autoAsec['Alfa Romeo Giulia GTAm'];
  const drakuma = autoAsec['Ajlani Drakuma'];
  const nsxTracker = trackerMode['Acura 2017 NSX'];
  const ok = cardCount > 0
    && afterReload === 'asec_only'
    && evo?.source === 'Calculated'
    && Number(evo?.top) > 190 && Number(evo?.top) < 192
    && giulia?.source === 'Calculated'
    && Number(giulia?.top) > 191 && Number(giulia?.top) < 193
    && drakuma?.source === 'Calculated'
    && Number(drakuma?.top) > 273 && Number(drakuma?.top) < 275
    && nsxTracker?.source === 'Tracker'
    && Number(nsxTracker?.top) > 200 && Number(nsxTracker?.top) < 202
    && liveCheck.rows[0].revision === '4';
  if (!ok) {
    console.error('ACCEPTANCE_SOFT_FAIL');
    process.exit(2);
  }
  console.log('ACCEPTANCE_OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
