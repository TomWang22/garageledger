import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, save} from '../src/model.js';
import {
  applyCatalogSelections,
  catalogSelectionDraft,
  previewJsonImport,
  searchCatalog,
  suggestConfiguration,
  resolveOnboardingIdentity,
} from '../src/onboarding.js';
import {
  createScreenshotIntake,
  applyManualVehicleFields,
  summarizeIntake,
  validateScreenshotFile,
} from '../src/screenshot-intake.js';
import {
  applyConfirmedReviews,
  buildReviewItem,
  correctReviewItem,
  detectDuplicateReviews,
  buildPrivateEffectEvidenceProposal,
  reviewFromScreenshotIntake,
} from '../src/acquisition-review.js';

const catalog = {
  'lotus-e-r9': {
    car_id: 'lotus-e-r9',
    name: 'Lotus E-R9',
    class: 'B',
    max_stars: 6,
    stock_stats: {rank: 2384, top_speed_mph: 219.5, acceleration: 79.3, handling: 47.96, nitro: 26.4},
    release_id: 'asec:test',
    provider: 'asec',
    raw: {
      star_profiles: {
        1: {stats: {rank: 2630, top_speed_mph: 220, acceleration: 80, handling: 48, nitro: 28}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        6: {stats: {rank: 4403, top_speed_mph: 228, acceleration: 88, handling: 68, nitro: 50}, epic: {top_speed: 3, acceleration: 3, handling: 3, nitro: 3}},
      },
      no_eip_stats: {rank: 4139, top_speed_mph: 226, acceleration: 86, handling: 65, nitro: 48},
    },
  },
  'chevrolet-camaro-lt': {
    car_id: 'chevrolet-camaro-lt',
    name: 'Chevrolet Camaro LT',
    class: 'D',
    max_stars: 3,
    stock_stats: {rank: 556, top_speed_mph: 164.6, acceleration: 51.4, handling: 41.17, nitro: 48.53},
    raw: {
      star_profiles: {
        3: {stats: {rank: 1546, top_speed_mph: 176.5, acceleration: 64.81, handling: 48.39, nitro: 63.29}, epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
      },
    },
  },
};

test('account-independent catalog onboarding creates garage without A9Garage', () => {
  const draft = catalogSelectionDraft(catalog['lotus-e-r9'], {ownedStars: 6, preset: 'stock'});
  assert.equal(draft.upgStar, 0);
  assert.equal(draft.star, 6);
  const state = applyCatalogSelections(empty(), [draft]);
  assert.equal(state.cars.filter((c) => c.active).length, 1);
  assert.equal(state.cars[0].raw.carId, 'lotus-e-r9');
  assert.equal(state.imports.at(-1).source.path, 'catalog_build');
});

test('catalog search and class filter', () => {
  assert.equal(searchCatalog(catalog, {query: 'lotus'}).length, 1);
  assert.equal(searchCatalog(catalog, {carClass: 'D'}).length, 1);
});

test('stock at max owned stars remains calculable', () => {
  const draft = catalogSelectionDraft(catalog['lotus-e-r9'], {ownedStars: 6, preset: 'stock'});
  const tip = suggestConfiguration({raw: draft}, catalog['lotus-e-r9']);
  assert.equal(tip.stats.rank, 2384);
  assert.equal(tip.available, true);
});

test('no-EIP preset vs unknown EIP stays explicit', () => {
  const noEip = catalogSelectionDraft(catalog['chevrolet-camaro-lt'], {ownedStars: 3, preset: 'no_eip'});
  assert.equal(noEip.noEip, true);
  assert.equal(noEip.upgStar, 3);
  const tip = suggestConfiguration({raw: noEip}, catalog['chevrolet-camaro-lt']);
  assert.equal(tip.stats.rank, 1546);
});

test('invalid star counts rejected', () => {
  assert.throws(() => catalogSelectionDraft(catalog['lotus-e-r9'], {ownedStars: 0}), /Invalid owned stars/);
  assert.throws(() => catalogSelectionDraft(catalog['lotus-e-r9'], {ownedStars: 6, upgradeProfile: 7}), /exceed/);
});

test('JSON reimport preserves verified observations', () => {
  let state = applyCatalogSelections(empty(), [
    catalogSelectionDraft(catalog['lotus-e-r9'], {ownedStars: 6, preset: 'stock'}),
  ]);
  state = save(state, 'lotus-e-r9', {
    stars: 6, maxStars: 6, class: 'B',
    rank: 2384, top_speed_mph: 219.5, acceleration: 79.3, handling: 47.96, nitro: 26.4,
  }, true);
  assert.equal(state.cars[0].status, 'verified');
  const exportDoc = {
    a9garage_export: 1,
    exported_at: '2026-12-09T00:00:00.000Z',
    cars: [{carId: 'lotus-e-r9', car: 'Lotus E-R9', locked: false, star: 6, upgStar: 1}],
  };
  const preview = previewJsonImport(state, exportDoc);
  assert.equal(preview.verifiedIntact, true);
  assert.equal(preview.state.cars[0].current.rank, 2384);
  assert.equal(preview.state.cars[0].status, 'stale'); // ownership signature changed, observation kept
});

test('screenshot intake requires manual correction path without OCR claim', () => {
  validateScreenshotFile({name: 'car.png', type: 'image/png', size: 1000});
  let intake = createScreenshotIntake({
    category: 'in_game_vehicle_detail',
    fileMeta: {name: 'car.png', type: 'image/png', size: 1000},
  });
  assert.equal(intake.extraction.ocr_available, false);
  intake = applyManualVehicleFields(intake, 0, {
    canonicalId: 'lotus-e-r9',
    displayName: 'Lotus E-R9',
    ownedStars: 6,
    upgradeStars: 0,
    rank: 2384,
    top_speed_mph: 219.5,
    acceleration: 79.3,
    handling: 47.96,
    nitro: 26.4,
  });
  const summary = summarizeIntake(intake);
  assert.equal(summary.corrected, 1);
  assert.equal(summary.ocrClaimed, false);
});

test('ambiguous identity stays unresolved until corrected', () => {
  const item = buildReviewItem({name: 'Mystery Hypercar ZZ', ownedStars: 3, kind: 'game_screenshot_observation'});
  assert.equal(item.identityResolved, false);
  assert.ok(Array.isArray(item.suggestions));
  const fixed = correctReviewItem(item, {carId: 'lotus-e-r9', name: 'Lotus E-R9'});
  assert.equal(fixed.identityResolved, true);
});

test('confirmed observations not overwritten by screenshot review drafts', () => {
  let state = applyCatalogSelections(empty(), [
    catalogSelectionDraft(catalog['lotus-e-r9'], {ownedStars: 6, preset: 'stock'}),
  ]);
  state = save(state, 'lotus-e-r9', {
    stars: 6, maxStars: 6, class: 'B',
    rank: 2384, top_speed_mph: 219.5, acceleration: 79.3, handling: 47.96, nitro: 26.4,
  }, true);
  const intake = applyManualVehicleFields(createScreenshotIntake({
    category: 'a9garage_vehicle_card',
    fileMeta: {name: 'x.png', type: 'image/png', size: 10},
  }), 0, {
    canonicalId: 'lotus-e-r9', displayName: 'Lotus E-R9', ownedStars: 6, upgradeStars: 0,
    rank: 9999, top_speed_mph: 200, acceleration: 70, handling: 40, nitro: 20,
  });
  const items = reviewFromScreenshotIntake(intake, catalog).map((x) => ({...x, confirmed: true}));
  const next = applyConfirmedReviews(state, items);
  assert.equal(next.cars[0].current.rank, 2384);
  assert.equal(next.cars[0].status, 'verified');
  assert.equal(next.cars[0].importCandidate.stats.rank, 9999);
});

test('duplicate review identities blocked', () => {
  const items = [
    {...buildReviewItem({carId: 'lotus-e-r9', name: 'Lotus E-R9', ownedStars: 6}), confirmed: true},
    {...buildReviewItem({carId: 'lotus-e-r9', name: 'Lotus E-R9', ownedStars: 5}), confirmed: true},
  ];
  assert.ok(detectDuplicateReviews(items).length);
  assert.throws(() => applyConfirmedReviews(empty(), items), /Duplicate/);
});

test('effect evidence sharing requires consent and stays unpublished', () => {
  const denied = buildPrivateEffectEvidenceProposal({shareConsent: false});
  assert.equal(denied.publishable, false);
  const allowed = buildPrivateEffectEvidenceProposal({
    shareConsent: true, carId: 'lotus-e-r9', gameVersion: 'unknown', attribute: 'nitro', profile: 6, missingBefore: 1,
    before: {rank: 1, top_speed_mph: 1, acceleration: 1, handling: 1, nitro: 1},
    after: {rank: 2, top_speed_mph: 1, acceleration: 1, handling: 1, nitro: 2},
  });
  assert.equal(allowed.publishable, false);
  assert.equal(allowed.status, 'consent_granted_not_published');
});

test('source provenance recorded for catalog and screenshot paths', () => {
  const draft = catalogSelectionDraft(catalog['lotus-e-r9'], {ownedStars: 1, preset: 'stock'});
  assert.equal(draft.provenance.path, 'catalog_build');
  const intake = createScreenshotIntake({
    category: 'in_game_garage_upgrade',
    fileMeta: {name: 'g.jpg', type: 'image/jpeg', size: 20},
  });
  assert.equal(intake.provenance.kind, 'game_screenshot_observation');
  assert.equal(intake.provenance.private, true);
});

test('identity helper resolves cohort aliases', () => {
  assert.equal(resolveOnboardingIdentity({name: 'Lotus E-R9'}).resolved, true);
});
