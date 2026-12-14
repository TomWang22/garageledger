import assert from 'node:assert/strict';
import test from 'node:test';
import {
  editorFlowStepLabel,
  editorFlowSteps,
  epicSlotsTotal,
  installedPackageChoice,
  installedPackageOptions,
} from '../src/editor-flow.js';

test('editor flow unlocks source first; stars and package after source; components after package', () => {
  const unset = editorFlowSteps({mode: null, packageChosen: false});
  assert.deepEqual(unset.unlocked, {
    source: true,
    stars: false,
    package: false,
    components: false,
    preview: false,
    cost: false,
  });

  const sourced = editorFlowSteps({mode: 'calculated', packageChosen: false});
  assert.equal(sourced.unlocked.stars, true);
  assert.equal(sourced.unlocked.package, true);
  assert.equal(sourced.unlocked.components, false);
  assert.equal(sourced.unlocked.preview, false);
  assert.equal(sourced.unlocked.cost, false);

  const packaged = editorFlowSteps({mode: 'calculated', packageChosen: true});
  assert.equal(packaged.unlocked.components, true);
  assert.equal(packaged.unlocked.preview, true);
  assert.equal(packaged.unlocked.cost, true);

  // Imported / Manual preview does not wait on package.
  const imported = editorFlowSteps({mode: 'imported', packageChosen: false});
  assert.equal(imported.unlocked.preview, true);
  assert.equal(imported.unlocked.components, false);
});

test('editorFlowStepLabel is exhaustive for known steps', () => {
  assert.equal(editorFlowStepLabel('source'), 'Performance source');
  assert.equal(editorFlowStepLabel('cost'), 'Remaining cost');
  assert.throws(() => editorFlowStepLabel(/** @type {any} */ ('nope')));
});

test('installedPackageChoice maps stock, packages, maxed intents, and custom', () => {
  assert.equal(installedPackageChoice({kind: 'stock', installedProfileForCalc: 0, packageProfile: null}), 0);
  assert.equal(
    installedPackageChoice({kind: 'package_fill', installedProfileForCalc: 3, packageProfile: 3}),
    3,
  );
  assert.equal(
    installedPackageChoice(
      {kind: 'regulars_complete_custom_eip', installedProfileForCalc: null, packageProfile: 4},
      {intent: 'maxed_no_eip'},
    ),
    'maxed_no_eip',
  );
  assert.equal(
    installedPackageChoice(
      {kind: 'regulars_complete_custom_eip', installedProfileForCalc: null, packageProfile: 4},
      {intent: 'custom'},
    ),
    'custom',
  );
  assert.equal(installedPackageChoice({kind: 'unknown', installedProfileForCalc: null, packageProfile: null}), null);
});

test('installedPackageOptions omit maxed chips when owned epic slots are zero', () => {
  const withSlots = installedPackageOptions({
    ownedStars: 2,
    maxStars: 5,
    ownedEpicSlots: 4,
    maxed: {
      maxed_no_eip: {ok: true, reason: null},
      maxed_custom_eip: {ok: true, reason: null},
    },
  });
  assert.ok(withSlots.some((option) => option.value === 'maxed_custom_eip'));
  assert.ok(withSlots.some((option) => option.value === 2));

  const noSlots = installedPackageOptions({
    ownedStars: 3,
    maxStars: 3,
    ownedEpicSlots: 0,
    maxed: {
      maxed_no_eip: {ok: false, reason: 'no slots'},
      maxed_custom_eip: {ok: false, reason: 'no slots'},
    },
  });
  assert.equal(noSlots.some((option) => option.value === 'maxed_no_eip'), false);
  assert.ok(noSlots.some((option) => option.value === 'custom'));
});

test('epicSlotsTotal returns null when any attribute cap is unknown', () => {
  assert.equal(epicSlotsTotal({
    top_speed: {epic: 1},
    acceleration: {epic: 1},
    handling: {epic: 1},
    nitro: {epic: 1},
  }), 4);
  assert.equal(epicSlotsTotal({
    top_speed: {epic: 1},
    acceleration: {epic: null},
    handling: {epic: 1},
    nitro: {epic: 1},
  }), null);
});
