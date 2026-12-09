import test from 'node:test';
import assert from 'node:assert/strict';
import {detectLayout, parseA9GarageCardText, parseInGameDetailText} from '../src/screenshot-layouts.js';
import {assistWithCatalog, extractFromScreenshot} from '../src/screenshot-extract.js';
import {createFakeOcrAdapter} from '../src/ocr-adapter.js';
import {reviewFromScreenshotIntake, applyConfirmedReviews} from '../src/acquisition-review.js';
import {empty, save} from '../src/model.js';
import {applyCatalogSelections, catalogSelectionDraft} from '../src/onboarding.js';

const TEOREMA_OCR = `Pininfarina Teorema x

RANK 4473
TOP SPEED 262.8
ACCEL 77.14
HANDLING 55.74
NITRO 51.70
BEST NITRO SPEED & 277.1
UPGRADE COST @ 42.49M
`;

const COMPARE_OCR = `Compare Cars | A9Garage
https://a9garage.pages.dev/compare#compare?c=305:6,304:6
Koenigsegg Jesko Absolut x Bugatti Bolide x
RANK 5223 RANK 5190
TOP SPEED 336.2 TOP SPEED 308.9
ACCEL 83.36 ACCEL 84.28
HANDLING 61.28 HANDLING 51.07
NITRO 33.34 NITRO 27.50
BEST NITRO SPEED 342.4 BEST NITRO SPEED 324.4
UPGRADE COST 42.49m UPGRADE COST 42.49m
`;

const INGAME_OCR = `Lotus E-R9
Stars: 6
RANK 2384
TOP SPEED 219.5
ACCELERATION 79.30
HANDLING 47.96
NITRO 26.40
`;

const catalog = {
  'lotus-e-r9': {
    car_id: 'lotus-e-r9',
    name: 'Lotus E-R9',
    class: 'B',
    max_stars: 6,
    stock_stats: {rank: 2384, top_speed_mph: 219.5, acceleration: 79.3, handling: 47.96, nitro: 26.4},
  },
};

test('detects A9Garage card layout from OCR text', () => {
  const d = detectLayout(TEOREMA_OCR, 'a9garage_vehicle_card');
  assert.equal(d.supported, true);
  assert.equal(d.layout, 'a9garage_vehicle_card');
});

test('unsupported layout falls back', () => {
  const d = detectLayout('random photo of a tree', 'in_game_vehicle_detail');
  assert.equal(d.supported, false);
});

test('parses A9Garage single card metrics without inventing stars', () => {
  const parsed = parseA9GarageCardText(TEOREMA_OCR, {speedUnit: 'mph', ocrConfidence: 73});
  assert.equal(parsed.vehicles.length, 1);
  assert.equal(parsed.vehicles[0].displayName.value, 'Pininfarina Teorema');
  assert.equal(parsed.vehicles[0].rank.value, 4473);
  assert.equal(parsed.vehicles[0].top_speed.value, 262.8);
  assert.equal(parsed.vehicles[0].acceleration.value, 77.14);
  assert.equal(parsed.vehicles[0].ownedStars.value, null);
  assert.equal(parsed.vehicles[0].observationKind, 'tracker_displayed_value');
});

test('parses compare cards and URL star hints as ambiguous', () => {
  const parsed = parseA9GarageCardText(COMPARE_OCR, {speedUnit: 'mph', ocrConfidence: 74});
  assert.ok(parsed.vehicles.length >= 2);
  assert.equal(parsed.vehicles[0].rank.value, 5223);
  assert.equal(parsed.vehicles[1].rank.value, 5190);
  assert.equal(parsed.vehicles[0].ownedStars.value, 6);
  assert.equal(parsed.vehicles[0].ownedStars.ambiguous, true);
});

test('in-game parser reads explicit star text', () => {
  const parsed = parseInGameDetailText(INGAME_OCR, {speedUnit: 'mph', ocrConfidence: 80});
  assert.equal(parsed.vehicles[0].ownedStars.value, 6);
  assert.equal(parsed.vehicles[0].rank.value, 2384);
  assert.equal(parsed.vehicles[0].observationKind, 'game_screenshot_observation');
});

test('catalog assist suggests identity without overwriting OCR rank', () => {
  const assist = assistWithCatalog({displayName: {value: 'Lotus E-R9'}, rank: {value: 2384}}, catalog);
  assert.equal(assist.canonicalId, 'lotus-e-r9');
  assert.equal(assist.identityResolved, true);
});

test('extractFromScreenshot uses adapter and preserves provenance', async () => {
  const adapter = createFakeOcrAdapter({
    default: {text: TEOREMA_OCR, confidence: 73},
  });
  // monkey-patch recognize path
  adapter.recognize = async () => ({text: TEOREMA_OCR, confidence: 73, words: [], engine: 'fake', uploaded: false});
  const result = await extractFromScreenshot({
    image: {name: 'card.png'},
    fileMeta: {name: 'card.png', type: 'image/png', size: 100},
    category: 'a9garage_vehicle_card',
    speedUnit: 'mph',
    catalog,
    adapter,
  });
  assert.equal(result.ok, true);
  assert.equal(result.intake.extraction.uploaded, false);
  assert.equal(result.intake.extraction.ocr_engine, 'fake');
  assert.equal(result.intake.vehicles[0].rank, 4473);
  assert.equal(result.intake.provenance.kind, 'tracker_displayed_value');
  assert.equal(result.intake.vehicles[0].observationKind, 'tracker_displayed_value');
});

test('unsupported OCR image falls back to manual', async () => {
  const adapter = {
    id: 'fake',
    async recognize() {
      return {text: 'hello world no metrics', confidence: 40, words: [], engine: 'fake', uploaded: false};
    },
  };
  const result = await extractFromScreenshot({
    image: {name: 'x.png'},
    fileMeta: {name: 'x.png', type: 'image/png', size: 10},
    category: 'in_game_vehicle_detail',
    adapter,
  });
  assert.equal(result.ok, false);
  assert.equal(result.fallback, 'manual');
  assert.equal(result.intake.extraction.status, 'pending_manual');
});

test('review marks tracker values and preserves verified observations', async () => {
  const adapter = {
    id: 'fake',
    async recognize() {
      return {text: INGAME_OCR, confidence: 85, words: [], engine: 'fake', uploaded: false};
    },
  };
  const extracted = await extractFromScreenshot({
    image: {name: 'g.png'},
    fileMeta: {name: 'g.png', type: 'image/png', size: 10},
    category: 'in_game_vehicle_detail',
    catalog,
    adapter,
  });
  let state = applyCatalogSelections(empty(), [
    catalogSelectionDraft(catalog['lotus-e-r9'], {ownedStars: 6, preset: 'stock'}),
  ]);
  state = save(state, 'lotus-e-r9', {
    stars: 6, maxStars: 6, class: 'B',
    rank: 2384, top_speed_mph: 219.5, acceleration: 79.3, handling: 47.96, nitro: 26.4,
  }, true);
  const items = reviewFromScreenshotIntake(extracted.intake, catalog).map((x) => ({
    ...x,
    confirmed: true,
    stats: {...x.stats, rank: 9999},
  }));
  assert.equal(items[0].kind, 'game_screenshot_observation');
  const next = applyConfirmedReviews(state, items);
  assert.equal(next.cars[0].current.rank, 2384);
  assert.equal(next.cars[0].importCandidate.stats.rank, 9999);
});
