import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const homeModel = await import('../src/authenticated-home-cards.js').catch(() => ({}));

function car(id, {locked = false, active = !locked} = {}) {
  return {
    active,
    raw: {carId: id, car: `Car ${id}`, locked},
  };
}

test('home model exposes six distinct feature destinations', () => {
  assert.equal(typeof homeModel.buildHomeCards, 'function', 'authenticated Home model should exist');
  const cards = homeModel.buildHomeCards({cars: []});
  assert.equal(cards.length, 6);
  assert.equal(new Set(cards.map((card) => card.id)).size, 6);
  assert.equal(new Set(cards.map((card) => card.accent)).size, 6);
  assert.equal(new Set(cards.map((card) => card.art)).size, 6);
  assert.deepEqual(
    cards.map(({title, hrefPage, hrefTab}) => [title, hrefPage, hrefTab ?? null]),
    [
      ['My Garage', 'My Garage', null],
      ['Car Compare', 'Compare', null],
      ['Investment Planner', 'Investment', null],
      ['Configuration Center', 'My Garage', 'Completion'],
      ['Garage Analytics', 'Overview', null],
      ['Import & Review', 'Import & Review', null],
    ],
  );
});

test('home previews use live ownership, review, and Auto-availability tallies', () => {
  assert.equal(typeof homeModel.buildHomeCards, 'function', 'authenticated Home model should exist');
  const cards = homeModel.buildHomeCards({
    cars: [car('one'), car('two'), car('three', {locked: true})],
    talliesSlice: {pending: 2, autoAvailable: 1, autoTotal: 2},
  });
  const byId = Object.fromEntries(cards.map((card) => [card.id, card]));
  assert.deepEqual(byId.garage.preview, {
    kind: 'metrics',
    metrics: [
      {value: 2, label: 'unlocked'},
      {value: 1, label: 'locked'},
    ],
  });
  assert.deepEqual(byId.configuration.preview, {
    kind: 'metrics',
    metrics: [{value: 2, label: 'awaiting review'}],
  });
  assert.deepEqual(byId.analytics.preview, {
    kind: 'metrics',
    metrics: [{value: '1 of 2', label: 'Auto sources available'}],
  });
});

test('non-personal previews make no fabricated performance or cost claims', () => {
  assert.equal(typeof homeModel.buildHomeCards, 'function', 'authenticated Home model should exist');
  const cards = homeModel.buildHomeCards({cars: []});
  const byId = Object.fromEntries(cards.map((card) => [card.id, card]));
  assert.deepEqual(byId.compare.preview, {kind: 'label', label: 'Select cars to compare'});
  assert.deepEqual(byId.investment.preview, {kind: 'label', label: 'Exact · estimate · unknown'});
  assert.deepEqual(byId.import.preview, {kind: 'label', label: 'Import or reconcile data'});
});

test('authenticated Home UI uses whole-card buttons, original inline art, and shared policy recovery', () => {
  const source = fs.readFileSync(new URL('../src/AuthenticatedHome.jsx', import.meta.url), 'utf8');
  assert.match(source, /className="home-feature-card"/);
  assert.match(source, /<button[\s\S]*className="home-feature-card"/);
  assert.match(source, /onOpen\?\.\(card\.hrefPage, card\.hrefTab\)/);
  assert.match(source, /<svg/);
  assert.doesNotMatch(source, /<img|https?:\/\//);
  assert.match(source, /shouldOfferAsecRecovery/);
  assert.match(source, /catalogPolicyPrefUnset/);
  assert.match(source, /garageHasAsecAlignedCandidates/);
  assert.match(source, /onCatalogPolicy\?\.\('asec_only'\)/);
  assert.match(source, /onCatalogPolicy\?\.\('merged_strict'\)/);
});

test('workspace replaces the placeholder and shares the account policy identity', () => {
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /import \{AuthenticatedHome\}/);
  assert.match(main, /page==='Home'&&<AuthenticatedHome/);
  assert.doesNotMatch(main, /home-placeholder/);
  assert.match(main, /catalogPolicyIdentity\(\{workspaceId,accountUserId:session\?\.user\.id,localOwnerKey:localSession\?\.ownerKey\}\)/);
  assert.match(main, /readCatalogPolicy\(policyWorkspaceId,prefStorage\)/);
  assert.match(main, /workspaceId=\{policyWorkspaceId\}/);
  assert.match(main, /<CollectionPage [^>]*workspaceId=\{policyWorkspaceId\}/);
  assert.match(main, /garageStatus=\{garageStatus\}/);
  assert.match(main, /onRetryHydrate=\{retryHydrate\}/);
});

test('Home gates numeric 0/0 behind garageStatus and never treats loading as empty', () => {
  const source = fs.readFileSync(new URL('../src/AuthenticatedHome.jsx', import.meta.url), 'utf8');
  assert.match(source, /garageStatus/);
  assert.match(source, /Loading your garage/);
  assert.match(source, /No vehicles in this garage yet/);
  assert.match(source, /Failed retrieval is not an empty garage/);
  assert.match(source, /home-card-metrics-placeholder/);
  assert.match(source, /case 'loading'/);
  assert.match(source, /case 'empty'/);
  assert.match(source, /case 'error'/);
  assert.match(source, /function summaryText\(garageStatus, summary\)/);
});

test('persistence always fetches PostgreSQL and exposes hydrate status machine', () => {
  const source = fs.readFileSync(new URL('../src/use-workspace-persistence.js', import.meta.url), 'utf8');
  assert.match(source, /garageStatus/);
  assert.match(source, /retryHydrate/);
  assert.match(source, /hydrateMeta/);
  assert.match(source, /setGarageStatus\('loading'\)/);
  assert.match(source, /setGarageStatus\('empty'\)/);
  assert.match(source, /setGarageStatus\('error'\)/);
  assert.match(source, /cacheWorkspaceLocally/);
  assert.match(source, /over_budget|browser-cache budget/);
  assert.match(source, /QuotaExceeded|quota exceeded|browser storage quota/i);
  assert.doesNotMatch(source, /if\s*\([^)]*cars\.length[^)]*\)\s*return/);
  // Failed hydrate must not blank a usable in-memory / cached garage.
  assert.match(source, /kept browser copy/);
  assert.match(source, /keptLocal|kept local unsaved work/);
  assert.match(source, /memoryCars|keptMemory/);
  assert.doesNotMatch(source, /setState\(empty\(\)\);\s*setGarageStatus\('error'\)/);
});
