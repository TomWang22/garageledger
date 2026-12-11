import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  COLLECTION_MODE_PREF_KEY,
  readCollectionMode,
  writeCollectionMode,
} from '../src/collection-display.js';
import {collectionImageRegistry, refreshPlanStamp, sortCollectionCars} from '../src/collection-page.js';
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

function car(id, name, cls, rank) {
  return {
    raw: {carId: id, car: name, upgStar: 1, manualRank: null},
    class: cls,
    revision: 1,
    quickCandidate: rank == null ? null : {
      revision: 1,
      release: null,
      stats: {rank, top_speed_mph: 1, acceleration: 1, handling: 1, nitro: 1},
    },
  };
}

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

test('collection sort keeps garage order and orders class and rank', () => {
  const cars = [
    car('b', 'Bravo', 'S', 50),
    car('a', 'Alpine', 'D', null),
    car('c', 'Alpha', 'D', 10),
  ];
  const catalog = {};
  const garage = sortCollectionCars(cars, 'Auto', catalog, 'garage').map((row) => row.car.raw.carId);
  assert.deepEqual(garage, ['b', 'a', 'c']);
  const byClass = sortCollectionCars(cars, 'Auto', catalog, 'class').map((row) => row.car.raw.carId);
  assert.deepEqual(byClass, ['c', 'a', 'b']);
  const byRank = sortCollectionCars(cars, 'Auto', catalog, 'rank').map((row) => row.car.raw.carId);
  assert.deepEqual(byRank, ['c', 'b', 'a']);
  assert.deepEqual(cars.map((item) => item.raw.carId), ['b', 'a', 'c']);
  assert.equal(sortCollectionCars(cars, 'Auto', catalog, 'rank')[0].resolution.source, 'reference_estimate');
  assert.throws(() => sortCollectionCars(cars, 'Auto', catalog, 'price'), /Unknown collection sort/);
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
  assert.match(toolbar, /Collection density/);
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
  assert.match(card, />Unverified</);
  assert.match(card, /Stale tracker/);
  // Card labels come from confirmationStatus ('Pending confirmation' is asserted in configuration-evidence tests).
  assert.match(card, /confirmationStatus\(car\?\.configurationConfirmation\?\.kind\)/);
  assert.match(card, /CONFIRMATION_STATUSES\.PENDING/);
  assert.match(card, /source\.disclosure/);
  assert.ok(lines <= 46, `main.jsx grew to ${lines}`);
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
