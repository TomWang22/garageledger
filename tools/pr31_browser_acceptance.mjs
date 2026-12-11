#!/usr/bin/env node
/**
 * Isolated browser acceptance for PR #31 (Giulia configuration editor + Auto order).
 *
 * Copies personal-garage → personal-garage-pr31-accept through the local API (preview + explicit
 * authorization), then drives Collection on the copy only. Every non-GET request is blocked unless
 * it targets the copy. personal-garage, validation-rc1-276, and local are read for fingerprints and
 * never written. The copy exceeds the browser storage quota, so editor commits stay in memory until
 * the explicit Settings → Save to PostgreSQL on the copy; persistence is checked after a reload.
 *
 *   node tools/pr31_browser_acceptance.mjs
 *   GL_API_URL defaults to http://127.0.0.1:8787, GL_APP_URL to http://127.0.0.1:5173.
 *   A non-5173 app origin needs an API started with that origin in GL_ALLOWED_ORIGINS.
 */
import {createHash} from 'node:crypto';
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {authorizeWorkspaceCopy, previewWorkspaceCopy} from '../src/workspace-copy.js';
import {storageKeyForWorkspace} from '../src/workspace-slot.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API = process.env.GL_API_URL || 'http://127.0.0.1:8787';
const APP = process.env.GL_APP_URL || 'http://127.0.0.1:5173';
const SOURCE = 'personal-garage';
const DEST = 'personal-garage-pr31-accept';
const VALIDATION = 'validation-rc1-276';
const PROTECTED = [SOURCE, VALIDATION, 'local'];
const GIULIA = 'alfa-romeo-giulia-gtam';
const OUT_DIR = resolve(ROOT, 'private/hci-audit-2026-12-10/pr31-acceptance');

const fingerprint = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function readJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  return {status: response.status, body};
}

const readNamed = (id) => readJson(`${API}/dev/workspace/${encodeURIComponent(id)}`);

async function snapshot(id) {
  const payload = id === 'local' ? await readJson(`${API}/workspace`) : await readNamed(id);
  if (payload.status !== 200 || !payload.body?.state) throw new Error(`${id} read failed (${payload.status})`);
  return {revision: String(payload.body.revision), fingerprint: fingerprint(payload.body.state), state: payload.body.state};
}

async function protectedSnapshots() {
  return Object.fromEntries(await Promise.all(PROTECTED.map(async (id) => {
    const {revision, fingerprint: print} = await snapshot(id);
    return [id, {revision, fingerprint: print}];
  })));
}

async function createCopy(source) {
  if (DEST === SOURCE || PROTECTED.includes(DEST)) throw new Error(`Refusing to write ${DEST}`);
  const existing = await readNamed(DEST);
  if (existing.status !== 200 && existing.status !== 404) throw new Error(`Copy probe failed (${existing.status})`);
  const destExists = existing.status === 200;
  const preview = previewWorkspaceCopy(source.state, {sourceId: SOURCE, destId: DEST, destExists, allowOverwrite: destExists});
  if (!preview.ok) throw new Error(`Copy preview refused: ${preview.blockers.join(', ')}`);
  const copy = authorizeWorkspaceCopy(source.state, preview, {authorized: true, destId: DEST});
  if (!copy.ok) throw new Error(`Copy refused: ${copy.reasons.join(', ')}`);
  const saved = await readJson(`${API}/dev/workspace/${DEST}`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({revision: destExists ? String(existing.body.revision) : '0', state: copy.state}),
  });
  if (saved.status !== 200) throw new Error(`Copy write failed (${saved.status}): ${saved.body?.error}`);
  return {revision: String(saved.body.revision), preview};
}

const checks = [];
function check(name, ok, detail) {
  checks.push({name, ok: !!ok, ...(detail === undefined ? {} : {detail})});
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail)}`);
}

const number = (text) => {
  const match = /-?\d+(?:\.\d+)?/.exec(String(text || '').replace(/,/g, ''));
  return match ? Number(match[0]) : null;
};

async function cardProbe(page) {
  const card = page.locator(`.vehicle-card[data-car-id="${GIULIA}"]`);
  await card.scrollIntoViewIfNeeded();
  return card.evaluate((el) => ({
    source: el.querySelector('.vehicle-source')?.textContent?.trim() || null,
    notes: [...el.querySelectorAll('.vehicle-source-note')].map((node) => node.textContent.trim()),
    top: el.querySelector('.stat[data-stat="top_speed_mph"] b')?.textContent?.trim() || null,
    rank: el.querySelector('.stat[data-stat="rank"] b')?.textContent?.trim() || null,
    importedRank: el.querySelector('.stat[data-stat="manualRank"] b')?.textContent?.trim() || null,
  }));
}

async function previewProbe(dialog) {
  return dialog.evaluate((el) => {
    const section = el.querySelector('section[aria-label="Preview"]') || el.querySelector('section[aria-label="Review changes"]');
    const stats = Object.fromEntries([...(section?.querySelectorAll('.stat') || [])].map((node) => [
      node.getAttribute('data-stat'),
      node.querySelector('b')?.textContent?.trim() || null,
    ]));
    return {
      label: section?.querySelector('.vehicle-source')?.textContent?.trim() || null,
      outcome: section?.querySelector('.vehicle-source')?.getAttribute('data-evidence') || null,
      note: section?.querySelector('.config-plan-note')?.textContent?.trim() || null,
      stats,
    };
  });
}

/** Giulia as persisted in the copy. The copy exceeds the browser quota, so edits live in memory until saved. */
async function copyGiulia() {
  const {revision, state} = await snapshot(DEST);
  const car = state.cars.find((item) => item.raw?.carId === GIULIA);
  return {
    workspaceRevision: revision,
    revision: car.revision,
    status: car.status,
    parts: car.parts,
    upgStar: car.raw.upgStar,
    manualRank: car.raw.manualRank,
    qcRevision: car.quickCandidate?.revision ?? null,
    qcEvidenceClass: car.quickCandidate?.evidenceClass ?? null,
    displayCapture: fingerprint(car.displayCapture ?? null),
  };
}

async function editorFacts(dialog) {
  return dialog.locator('dl.config-facts').first().innerText();
}

async function chooseMode(page, mode) {
  await page.getByRole('group', {name: 'Collection display mode'}).getByRole('button', {name: mode, exact: true}).click();
  await page.waitForTimeout(300);
}

async function openEditor(page) {
  const card = page.locator(`.vehicle-card[data-car-id="${GIULIA}"]`);
  await card.scrollIntoViewIfNeeded();
  await card.getByRole('button', {name: 'Edit', exact: true}).click();
  const dialog = page.locator('dialog.config-editor');
  await dialog.waitFor({state: 'visible'});
  return dialog;
}

async function preset(dialog, name) {
  await dialog.getByRole('group', {name: 'Draft presets'}).getByRole('button', {name, exact: true}).click();
  await dialog.page().waitForTimeout(150);
}

async function setField(dialog, label, value) {
  await dialog.getByLabel(label, {exact: true}).fill(value);
  await dialog.page().waitForTimeout(150);
}

async function gotoCollection(page) {
  await page.getByRole('button', {name: 'My Garage', exact: true}).click();
  await page.waitForSelector('.collection-page', {timeout: 20000});
  await page.waitForSelector(`.vehicle-card[data-car-id="${GIULIA}"]`, {timeout: 20000});
}

async function main() {
  const health = await readJson(`${API}/health`);
  if (health.status !== 200 || health.body?.mode !== 'local') throw new Error(`Local API unavailable at ${API}`);
  const before = await protectedSnapshots();
  if (before[SOURCE].revision !== '4') throw new Error(`Expected live ${SOURCE} revision 4, got ${before[SOURCE].revision}`);
  const source = await snapshot(SOURCE);
  const copy = await createCopy(source);
  console.log(`Copy ${DEST} at revision ${copy.revision}`);
  mkdirSync(OUT_DIR, {recursive: true});
  const shot = (name) => resolve(OUT_DIR, name);

  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
  const writes = [];
  const blocked = [];
  await context.route('**/*', async (route) => {
    const request = route.request();
    if (request.method() === 'GET' || request.method() === 'OPTIONS') return route.continue();
    const url = new URL(request.url());
    if (url.origin !== new URL(API).origin) return route.continue();
    if (url.pathname === `/dev/workspace/${DEST}`) {
      writes.push({method: request.method(), path: url.pathname});
      return route.continue();
    }
    blocked.push({method: request.method(), path: url.pathname});
    return route.fulfill({status: 403, contentType: 'application/json', body: '{"error":"blocked by PR #31 acceptance"}'});
  });
  const page = await context.newPage();
  page.on('dialog', async (dialog) => {
    if (dialog.message().includes(DEST)) await dialog.accept();
    else await dialog.dismiss();
  });

  await page.goto(`${APP}/?workspace=${DEST}`, {waitUntil: 'domcontentloaded'});
  await page.evaluate((key) => {
    localStorage.removeItem(key);
    localStorage.removeItem('garageledger.ui.collectionMode.v1');
  }, storageKeyForWorkspace(null, DEST));
  await page.evaluate((id) => localStorage.removeItem(`garageledger.ui.catalogPolicy.v1:${id}`), DEST);
  await page.reload({waitUntil: 'networkidle'});
  await page.waitForTimeout(1200);
  await gotoCollection(page);
  if (await page.locator('[data-policy-recovery="asec"]').count()) {
    await page.getByRole('button', {name: 'Use ASEC-only profiles'}).click();
  } else {
    await page.getByLabel('Collection reference catalog policy').selectOption('asec_only');
  }
  await page.waitForTimeout(500);
  check('policy_asec_only', (await page.locator('.collection-page').getAttribute('data-catalog-policy')) === 'asec_only');

  // a. Auto prefers tracker over the empty-parts estimate; Calculated still discloses the estimate.
  await chooseMode(page, 'Auto');
  const autoInitial = await cardProbe(page);
  await page.locator(`.vehicle-card[data-car-id="${GIULIA}"]`).screenshot({path: shot('a-giulia-auto-tracker-card.png')});
  await page.screenshot({path: shot('a-collection-auto-giulia.png')});
  check('a_auto_tracker_over_estimate', autoInitial.source === 'Tracker' && Math.abs(number(autoInitial.top) - 194.8) < 0.05, autoInitial);
  check('a_manual_rank_preserved', number(autoInitial.importedRank) === 2844, autoInitial.importedRank);
  await chooseMode(page, 'Calculated');
  const calculatedInitial = await cardProbe(page);
  await page.locator(`.vehicle-card[data-car-id="${GIULIA}"]`).screenshot({path: shot('a2-giulia-calculated-estimate-card.png')});
  check('a2_calculated_is_reference_profile_estimate', calculatedInitial.source === 'Reference-profile estimate'
    && calculatedInitial.notes.includes('Installed configuration unknown')
    && calculatedInitial.notes.includes('Unverified')
    && Math.abs(number(calculatedInitial.top) - 191.9) < 0.05, calculatedInitial);
  await chooseMode(page, 'Auto');

  const savedBefore = await copyGiulia();
  check('copy_giulia_parts_unknown', Object.keys(savedBefore.parts || {}).length === 0 && savedBefore.revision === 0, savedBefore);

  // b. Editor on unknown parts.
  let dialog = await openEditor(page);
  const inputs = await dialog.locator('table.config-parts input').evaluateAll((nodes) => nodes.map((node) => node.value));
  const factsText = await editorFacts(dialog);
  const unknownPreview = await previewProbe(dialog);
  await dialog.screenshot({path: shot('b-editor-giulia-unknown-parts.png')});
  check('b_inputs_blank_unknown', inputs.length > 0 && inputs.every((value) => value === ''), {fields: inputs.length});
  check('b_saved_parts_unknown', factsText.includes('Installed configuration unknown'));
  check('b_preview_estimate_not_exact', unknownPreview.outcome === 'estimate', unknownPreview);
  check('b_review_disabled_without_changes', await dialog.getByRole('button', {name: 'Review & confirm'}).isDisabled());
  const comparisonText = await dialog.locator('table.config-compare').innerText();
  check('b_comparisons_visible', ['194.8', '191.9', '194.4', '195.1', '2895', '2761', '2386', '8,607,360'].every((token) => comparisonText.includes(token)), comparisonText.replace(/\s+/g, ' '));

  // c. Gold-max draft preset → supported exact endpoint.
  await preset(dialog, 'Gold-max');
  const goldPreview = await previewProbe(dialog);
  await dialog.screenshot({path: shot('c-editor-gold-max-exact.png')});
  check('c_gold_max_exact', goldPreview.outcome === 'exact' && Math.abs(number(goldPreview.stats.top_speed_mph) - 195.1) < 0.05, goldPreview);

  // d. Partial EIP and arbitrary stage → unsupported, dashes.
  await setField(dialog, 'Top speed epic', '1');
  const partialPreview = await previewProbe(dialog);
  await dialog.screenshot({path: shot('d-editor-partial-eip-unsupported.png')});
  check('d_partial_eip_unsupported_dashes', partialPreview.outcome === 'unsupported'
    && ['top_speed_mph', 'acceleration', 'handling', 'nitro'].every((key) => partialPreview.stats[key] === '—'), partialPreview);
  await preset(dialog, 'Gold-max');
  await setField(dialog, 'Top speed stage', '9');
  const stagePreview = await previewProbe(dialog);
  await dialog.screenshot({path: shot('d2-editor-arbitrary-stage-unsupported.png')});
  check('d2_arbitrary_stage_unsupported_dashes', stagePreview.outcome === 'unsupported'
    && ['top_speed_mph', 'acceleration', 'handling', 'nitro'].every((key) => stagePreview.stats[key] === '—'), stagePreview);

  // e. No-EIP and explicit zero drafts.
  await preset(dialog, 'No-EIP max');
  const noEipPreview = await previewProbe(dialog);
  await dialog.screenshot({path: shot('e-editor-no-eip-exact.png')});
  check('e_no_eip_exact', noEipPreview.outcome === 'exact' && Math.abs(number(noEipPreview.stats.top_speed_mph) - 194.4) < 0.05, noEipPreview);
  await preset(dialog, 'Stock (all zero)');
  const stockPreview = await previewProbe(dialog);
  await dialog.getByLabel('Selected reference profile').selectOption('4');
  await dialog.page().waitForTimeout(150);
  const zeroPreview = await previewProbe(dialog);
  const zeroInputs = await dialog.locator('table.config-parts input').evaluateAll((nodes) => nodes.map((node) => node.value));
  await dialog.screenshot({path: shot('e2-editor-explicit-zero-profile4.png')});
  check('e2_stock_profile_explicit_zero_exact', stockPreview.outcome === 'exact', stockPreview);
  check('e2_explicit_zero_profile4_unsupported_with_hint', zeroInputs.every((value) => value === '0')
    && zeroPreview.outcome === 'unsupported' && /select Stock/.test(zeroPreview.note || ''), zeroPreview);

  // Cancel → nothing recorded: no request, card unchanged, reopened editor starts from saved (unknown) parts.
  await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
  await page.waitForTimeout(300);
  check('cancel_closes_editor', (await page.locator('dialog.config-editor').count()) === 0);
  const autoAfterCancel = await cardProbe(page);
  dialog = await openEditor(page);
  const reopenedInputs = await dialog.locator('table.config-parts input').evaluateAll((nodes) => nodes.map((node) => node.value));
  const reopenedFacts = await editorFacts(dialog);
  check('cancel_no_write', writes.length === 0 && JSON.stringify(autoAfterCancel) === JSON.stringify(autoInitial)
    && reopenedInputs.every((value) => value === '') && reopenedFacts.includes('Installed configuration unknown'), {writes, autoAfterCancel});

  // Confirm gold-max with a fresh candidate (revision 0 → 1).
  await preset(dialog, 'Gold-max');
  await dialog.getByRole('button', {name: 'Review & confirm'}).click();
  const writeBox = dialog.getByRole('checkbox');
  const reviewText = await dialog.locator('section[aria-label="Review changes"]').innerText();
  await dialog.screenshot({path: shot('f-review-gold-max-confirm.png')});
  check('f_review_unknown_to_value_and_revision', reviewText.includes('unknown') && reviewText.includes('Records revision 0 → 1')
    && (await writeBox.isChecked()) && !(await writeBox.isDisabled()));
  await dialog.getByRole('button', {name: 'Confirm & record'}).click();
  await page.waitForTimeout(500);
  const autoGold = await cardProbe(page);
  await page.locator(`.vehicle-card[data-car-id="${GIULIA}"]`).screenshot({path: shot('g-giulia-auto-exact-after-confirm.png')});
  check('g_auto_exact_endpoint_after_confirm', autoGold.source === 'Exact reference endpoint'
    && Math.abs(number(autoGold.top) - 195.1) < 0.05 && autoGold.notes.includes('Unverified')
    && number(autoGold.importedRank) === 2844, autoGold);

  // Parts change to an unsupported mix (revision 1 → 2) → no candidate written, prior candidate stale.
  dialog = await openEditor(page);
  check('h_saved_parts_now_recorded', (await editorFacts(dialog)).includes('Installed configuration fully recorded'));
  await setField(dialog, 'Top speed epic', '1');
  await dialog.getByRole('button', {name: 'Review & confirm'}).click();
  const staleBox = dialog.getByRole('checkbox');
  const staleReview = await dialog.locator('section[aria-label="Review changes"]').innerText();
  check('h_unsupported_candidate_write_disabled', staleReview.includes('Records revision 1 → 2')
    && (await staleBox.isDisabled()) && !(await staleBox.isChecked()));
  await dialog.getByRole('button', {name: 'Confirm & record'}).click();
  await page.waitForTimeout(500);
  const autoStale = await cardProbe(page);
  await chooseMode(page, 'Calculated');
  const calculatedStale = await cardProbe(page);
  await page.locator(`.vehicle-card[data-car-id="${GIULIA}"]`).screenshot({path: shot('h-giulia-stale-candidate-after-parts-change.png')});
  await chooseMode(page, 'Auto');
  check('h_stale_candidate_not_shown', !['Exact reference endpoint', 'Reference-profile estimate'].includes(autoStale.source)
    && calculatedStale.source === 'Unavailable', {autoStale, calculatedStale});

  // Back to a supported package (revision 2 → 3) → fresh candidate.
  dialog = await openEditor(page);
  await preset(dialog, 'Gold-max');
  await dialog.getByRole('button', {name: 'Review & confirm'}).click();
  const freshReview = await dialog.locator('section[aria-label="Review changes"]').innerText();
  check('i_review_fresh_candidate_offered', freshReview.includes('Records revision 2 → 3') && (await dialog.getByRole('checkbox').isChecked()));
  await dialog.getByRole('button', {name: 'Confirm & record'}).click();
  await page.waitForTimeout(500);
  const autoFresh = await cardProbe(page);
  await page.locator(`.vehicle-card[data-car-id="${GIULIA}"]`).screenshot({path: shot('i-giulia-fresh-candidate-supported.png')});
  check('i_fresh_candidate_when_supported', autoFresh.source === 'Exact reference endpoint', autoFresh);
  check('no_api_writes_before_explicit_save', writes.length === 0, writes);
  check('copy_unchanged_in_postgres_before_save', JSON.stringify(await copyGiulia()) === JSON.stringify(savedBefore));

  // Explicit save of the copy to PostgreSQL (the confirm dialog must name the copy).
  await page.getByRole('button', {name: 'Settings', exact: true}).click();
  await page.getByRole('button', {name: 'Connect / inspect'}).click();
  await page.waitForTimeout(800);
  const saveResponse = page.waitForResponse(
    (response) => response.request().method() === 'PUT' && new URL(response.url()).pathname === `/dev/workspace/${DEST}`,
    {timeout: 180000},
  );
  await page.getByRole('button', {name: 'Save to PostgreSQL'}).click();
  const saveStatus = (await saveResponse).status();
  await page.waitForTimeout(800);
  await page.screenshot({path: shot('j-settings-saved-copy.png')});
  check('j_save_response_ok', saveStatus === 200, saveStatus);

  const persisted = await copyGiulia();
  check('j_copy_saved_to_postgres', writes.length === 1 && writes[0].method === 'PUT'
    && persisted.revision === 3 && persisted.qcRevision === 3
    && persisted.qcEvidenceClass === 'exact_reference_endpoint' && persisted.status !== 'verified'
    && persisted.manualRank === 2844 && persisted.displayCapture === savedBefore.displayCapture, {writes, persisted});

  // Reload from PostgreSQL: the confirmed configuration persists on the copy.
  await page.evaluate((key) => localStorage.removeItem(key), storageKeyForWorkspace(null, DEST));
  await page.reload({waitUntil: 'networkidle'});
  await page.waitForTimeout(1200);
  await gotoCollection(page);
  await chooseMode(page, 'Auto');
  const reloaded = await cardProbe(page);
  await page.locator(`.vehicle-card[data-car-id="${GIULIA}"]`).screenshot({path: shot('k-giulia-after-reload-from-postgres.png')});
  check('k_persisted_on_copy_after_reload', reloaded.source === 'Exact reference endpoint'
    && Math.abs(number(reloaded.top) - 195.1) < 0.05, reloaded);
  await browser.close();
  check('no_blocked_write_attempts', blocked.length === 0, blocked);

  const after = await protectedSnapshots();
  for (const id of PROTECTED) {
    check(`protected_${id}_unchanged`, after[id].revision === before[id].revision && after[id].fingerprint === before[id].fingerprint,
      {before: before[id].revision, after: after[id].revision});
  }

  const report = {
    generated_at: new Date().toISOString(),
    app: APP,
    api: API,
    copy: {id: DEST, revision_at_start: copy.revision, revision_after_save: persisted.workspaceRevision},
    protected_before: Object.fromEntries(PROTECTED.map((id) => [id, before[id].revision])),
    protected_after: Object.fromEntries(PROTECTED.map((id) => [id, after[id].revision])),
    copy_writes: writes,
    blocked_writes: blocked,
    checks,
    ok: checks.every((item) => item.ok),
  };
  writeFileSync(resolve(OUT_DIR, 'browser-assertions.json'), JSON.stringify(report, null, 2));
  console.log(report.ok ? 'ACCEPTANCE_OK' : 'ACCEPTANCE_FAIL');
  if (!report.ok) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
