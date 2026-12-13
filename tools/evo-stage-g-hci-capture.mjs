#!/usr/bin/env node
/**
 * Stage G desktop / mobile HCI capture for the EVO release path.
 *
 * Starts its own Vite dev server whose API base is unroutable, fulfils every
 * API call from the Stage G synthetic fixture (pins honoured, no activated
 * pointer, no writes), and captures Collection, Compare, EVO reconciliation,
 * the reconcile focus editor, and Import & Review → EVO review at desktop
 * (1440×900) and mobile (390×844 touch) sizes. Per step it records horizontal
 * page overflow, interactive targets under 44 px on mobile, page errors and
 * any write attempts. Output goes outside the repo:
 *   ~/GarageLedger-Backups/evo-stage-g-hci-<sha>/  (screenshots, manifest.json, NOTES.md)
 *
 *   node tools/evo-stage-g-hci-capture.mjs [--out=<dir>]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {SHELBY_DISPLAY, SHELBY_ID} from '../tests/helpers/evo-shelby-fixture.js';
import {RETIRED_ID, mockStageGApi} from '../tests/helpers/evo-stage-g-fixture.js';
import {freePort} from '../tests/helpers/local-account-fixture.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN_TARGET = 44;

export const VIEWPORTS = Object.freeze([
  {name: 'desktop', viewport: {width: 1440, height: 900}},
  {name: 'mobile', viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true},
]);

async function nav(page, name) {
  const target = page.getByRole('navigation', {name: 'Garage sections'}).getByRole('button', {name, exact: true});
  if (!(await target.isVisible())) await page.getByRole('button', {name: 'Toggle primary navigation'}).click();
  await target.click();
}

async function landOnCollection(page) {
  await page.goto('/app/garage');
  await page.locator(`article.vehicle-card[data-car-id="${SHELBY_ID}"] .vehicle-evo-mode[data-evo-calculable="true"]`).waitFor();
}

async function openReconciliation(page) {
  await page.getByRole('button', {name: 'Completion', exact: true}).click();
  await page.getByLabel('Completion category').selectOption('evo_configuration_review');
  const panel = page.getByRole('region', {name: 'EVO reconciliation'});
  await panel.waitFor();
  return panel;
}

/** Ordered capture steps; each leaves the page in the state to photograph. */
export const STEPS = Object.freeze([
  {
    id: 'collection',
    label: 'Collection — EVO Tuned from pinned release, retired pin withheld',
    run: landOnCollection,
  },
  {
    id: 'compare',
    label: 'Compare — EVO calculated vs withheld retired pin',
    run: async (page) => {
      await landOnCollection(page);
      for (const id of [SHELBY_ID, RETIRED_ID]) {
        await page.locator(`article.vehicle-card[data-car-id="${id}"]`).getByRole('button', {name: 'Compare', exact: true}).click();
      }
      await nav(page, 'Compare');
      await page.locator('[data-provenance="evo_calculated"]').first().waitFor();
    },
  },
  {
    id: 'reconciliation',
    label: 'My Garage → Completion → EVO reconciliation (Show resolved)',
    run: async (page) => {
      await landOnCollection(page);
      const panel = await openReconciliation(page);
      await panel.getByLabel('Show resolved').check();
      await panel.locator(`tr[data-car-id="${SHELBY_ID}"]`).waitFor();
    },
    region: (page) => page.getByRole('region', {name: 'EVO reconciliation'}),
  },
  {
    id: 'reconcile-focus',
    label: 'Reconcile focus editor (Shelby, release pinned)',
    run: async (page) => {
      await page.getByRole('button', {name: `Reconcile ${SHELBY_DISPLAY}`}).click();
      await page.getByRole('article', {name: `Reconcile EVO ${SHELBY_DISPLAY}`}).waitFor();
    },
    region: (page) => page.getByRole('article', {name: `Reconcile EVO ${SHELBY_DISPLAY}`}),
  },
  {
    id: 'import-review-evo',
    label: 'Import & Review → EVO review (priority + next step)',
    run: async (page) => {
      await landOnCollection(page);
      await nav(page, 'Import & Review');
      await page.getByRole('tab', {name: 'EVO review', exact: true}).click();
      await page.getByRole('article', {name: 'EVO review'}).waitFor();
    },
    region: (page) => page.getByRole('article', {name: 'EVO review'}),
  },
]);

async function pageMetrics(page, regionLocator, mobile) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  let smallTargets = [];
  if (mobile && regionLocator) {
    smallTargets = await regionLocator.evaluate((root, min) => {
      const out = [];
      for (const el of root.querySelectorAll('button, a[href], input, select, [role="button"], [role="tab"]')) {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        if (box.height < min || (el.tagName !== 'INPUT' && box.width < min)) {
          out.push(`${el.tagName.toLowerCase()}${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''}:${el.textContent.trim().slice(0, 24) || el.type || ''} ${Math.round(box.width)}×${Math.round(box.height)}`);
        }
      }
      return out;
    }, MIN_TARGET);
  }
  return {horizontal_overflow_px: Math.max(0, overflow), small_targets: smallTargets.length, small_target_examples: smallTargets.slice(0, 6)};
}

export async function captureHci({out}) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  process.env.VITE_GL_API_URL = 'http://127.0.0.1:9';
  const vite = await createServer({
    configFile: path.join(REPO_ROOT, 'vite.config.js'),
    root: REPO_ROOT,
    logLevel: 'silent',
    cacheDir: 'node_modules/.vite-evo-stage-g-hci',
    server: {host: '127.0.0.1', port, strictPort: true, hmr: false},
  });
  await vite.listen();
  const browser = await chromium.launch({channel: process.env.GL_PLAYWRIGHT_CHANNEL || 'chrome'});
  const results = [];
  try {
    for (const {name, viewport, isMobile = false, hasTouch = false} of VIEWPORTS) {
      const context = await browser.newContext({baseURL: origin, viewport, isMobile, hasTouch});
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('dialog', (dialog) => dialog.accept());
      const api = await mockStageGApi(page, origin);
      for (const step of STEPS) {
        const entry = {viewport: name, step: step.id, label: step.label};
        try {
          await step.run(page);
          const file = `${name}-${step.id}.png`;
          await page.screenshot({path: path.join(out, file), fullPage: true});
          entry.screenshot = file;
          Object.assign(entry, await pageMetrics(page, step.region?.(page) ?? page.locator('main'), isMobile));
        } catch (error) {
          await page.screenshot({path: path.join(out, `${name}-${step.id}-error.png`), fullPage: true}).catch(() => {});
          entry.error = String(error.message ?? error).split('\n')[0];
        }
        results.push(entry);
      }
      results.push({viewport: name, step: 'session', page_errors: errors, writes: api.writes, evo_requests: api.evoRequests});
      await context.close();
    }
  } finally {
    await browser.close();
    await vite.close();
  }
  return results;
}

function notes(results, sha) {
  const rows = results.filter((r) => r.step !== 'session').map((r) => (
    `| ${r.viewport} | ${r.step} | ${r.error ? `ERROR: ${r.error}` : r.screenshot} | ${r.horizontal_overflow_px ?? '–'} | ${r.small_targets ?? '–'} |`
  ));
  const sessions = results.filter((r) => r.step === 'session').map((r) => (
    `- **${r.viewport}**: page errors ${r.page_errors.length}, write attempts ${r.writes.length}, EVO loads ${r.evo_requests.length} (${[...new Set(r.evo_requests)].join(', ')})`
  ));
  return [
    `# Stage G EVO HCI capture (${sha})`,
    '',
    'Synthetic fixture only; mocked API; no pointer activated; no writes. Reviewer fills the verdict column per screenshot.',
    '',
    '| Viewport | Step | Screenshot | H-overflow px | <44px targets (mobile) |',
    '|---|---|---|---|---|',
    ...rows,
    '',
    '## Sessions',
    ...sessions,
    '',
    '## Reviewer acceptance (fill in)',
    '- [ ] Collection: EVO Tuned chip + 2,698 on the pinned car; retired-pin car shows no EVO calculated rank',
    '- [ ] Compare: provenance "EVO calculated" only on the pinned car',
    '- [ ] Reconciliation: calculable row resolved; retired pin and flag-only car blocked with a clear next step',
    '- [ ] Focus editor: provider, mode, equipped, ownership legible and operable at 390 px',
    '- [ ] Import & Review: EVO review ordered by priority; deep link works',
    '',
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const arg = process.argv.slice(2).find((a) => a.startsWith('--out='));
    const sha = execFileSync('git', ['-C', REPO_ROOT, 'rev-parse', '--short', 'HEAD'], {encoding: 'utf8'}).trim();
    const out = path.resolve(arg ? arg.slice('--out='.length) : path.join(os.homedir(), 'GarageLedger-Backups', `evo-stage-g-hci-${sha}`));
    if (out.startsWith(REPO_ROOT + path.sep)) throw new Error('Refusing to write captures into the repository tree');
    fs.mkdirSync(out, {recursive: true, mode: 0o700});
    const results = await captureHci({out});
    fs.writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify({sha, generated_at: new Date().toISOString(), results}, null, 2)}\n`);
    fs.writeFileSync(path.join(out, 'NOTES.md'), notes(results, sha));
    console.log(JSON.stringify({out, results}, null, 2));
    if (results.some((r) => r.error || r.page_errors?.length || r.writes?.length)) process.exitCode = 1;
  } catch (error) {
    console.error(`evo-stage-g-hci-capture: ${error.message}`);
    process.exitCode = 1;
  }
}
