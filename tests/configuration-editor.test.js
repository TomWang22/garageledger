import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {EVIDENCE_CLASSES} from '../src/configuration-evidence.js';
import {
  PRESET_KINDS,
  candidatePlan,
  comparisonColumns,
  confirmConfiguration,
  defaultWriteCandidate,
  diffConfiguration,
  draftFromCar,
  matchingEndpoint,
  parsePartValue,
  presetDraft,
  presetOptions,
  previewConfiguration,
  recordConfiguration,
  setDraftProfile,
  setDraftValue,
  slotLimits,
  validateDraft,
} from '../src/configuration-editor.js';

const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KINDS = ['stage', 'common', 'rare', 'epic'];
const RELEASE = 'asec:test';
const ID = 'giulia';

/**
 * Giulia-shaped schedule: stage slot k needs k stars; common 1 @1★, 2 @3★; rare 1 @2★;
 * top_speed EIP slot 1 @4★, slot 2 @5★. Other attributes have 0 EIP slots (N/A).
 */
function schedule() {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 5; slot++) rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 1000 * slot});
    rows.push({metric, kind: 'common', slot: 1, required_stars: 1, credits: 500});
    rows.push({metric, kind: 'common', slot: 2, required_stars: 3, credits: 700});
    rows.push({metric, kind: 'rare', slot: 1, required_stars: 2, credits: 900});
  }
  rows.push({metric: 'top_speed', kind: 'epic', slot: 1, required_stars: 4, credits: 5000});
  rows.push({metric: 'top_speed', kind: 'epic', slot: 2, required_stars: 5, credits: 6000});
  return rows;
}

const stats = (rank, speed) => ({rank, top_speed_mph: speed, acceleration: 50, handling: 40, nitro: 30});

function reference(overrides = {}) {
  return {
    car_id: ID,
    release_id: RELEASE,
    max_stars: 5,
    stock_stats: stats(1000, 180),
    no_eip_stats: stats(2761, 194.365),
    max_stats: stats(2895, 195.11),
    raw: {
      game_version_compatible: true,
      upgrade_costs_complete: true,
      upgrade_costs: schedule(),
      star_profiles: {
        1: {stats: stats(1500, 184), epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        2: {stats: stats(1800, 186), epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        3: {stats: stats(2100, 189), epic: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0}},
        4: {stats: stats(2386, 191.942), epic: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0}},
        5: {stats: stats(2895, 195.11), epic: {top_speed: 2, acceleration: 0, handling: 0, nitro: 0}},
      },
      epic_effects: {top_speed: {stat_gain: 0.37, rank_gain: 17, stat_validated: false, rank_validated: false}},
      ...overrides,
    },
  };
}

function parts(stage, common, rare, epicTopSpeed) {
  return Object.fromEntries(METRICS.map((metric) => [
    metric,
    {stage, common, rare, epic: metric === 'top_speed' ? epicTopSpeed : 0},
  ]));
}

const PROFILE_4 = parts(4, 2, 1, 1);
const GOLD_MAX = parts(5, 2, 1, 2);
const NO_EIP = parts(5, 2, 1, 0);

function giulia({parts: installed = {}, manualRank = 2844, star = 5, upgStar = 4, current = null, status = 'missing', raw = {}} = {}) {
  return {
    active: true,
    revision: 3,
    status,
    current,
    history: [],
    class: 'B',
    maxStars: 5,
    build: 'Unknown',
    evoParts: {},
    raw: {carId: ID, car: 'Alfa Romeo Giulia GTAm', locked: false, star, upgStar, manualRank, ...raw},
    parts: installed,
    quickCandidate: {
      profile: 4,
      missing: {},
      revision: 3,
      release: RELEASE,
      stats: {...stats(2386, 191.942), rank: null},
      performanceOnly: true,
      provenance: [{method: 'direct_endpoint', endpoint: 'star_profile_4'}],
    },
  };
}

function workspace(car = giulia()) {
  return {schema: 'garageledger-1', cars: [car], imports: [], catalog: {}};
}

const catalog = () => ({[ID]: reference()});

function fill(draft, attribute, values) {
  return KINDS.reduce((next, kind, index) => setDraftValue(next, attribute, kind, values[index]), draft);
}

test('slot limits come from the catalog at owned stars; 0 is not applicable, null is unknown', () => {
  const owned5 = slotLimits(reference(), 5);
  assert.deepEqual(owned5.top_speed, {stage: 5, common: 2, rare: 1, epic: 2});
  assert.equal(owned5.handling.epic, 0, 'no EIP slots at this profile → N/A');
  assert.equal(slotLimits(reference(), 4).top_speed.epic, 1);
  assert.equal(slotLimits(reference(), 2).top_speed.common, 1);
  const noSchedule = slotLimits(reference({upgrade_costs_complete: false}), 5);
  assert.equal(noSchedule.top_speed.stage, null, 'unknown cap, not zero');
  assert.equal(noSchedule.top_speed.epic, 2, 'epic cap still comes from the star profile');
});

test('draft: blank is unknown, 0 is zero, and the two never collapse', () => {
  const empty = draftFromCar(giulia());
  assert.equal(empty.values.top_speed.stage, '');
  assert.equal(empty.profile, 4);
  const allUnknown = validateDraft(empty, {car: giulia(), reference: reference()});
  assert.equal(allUnknown.ok, true);
  assert.deepEqual(allUnknown.parts, {}, 'an all-unknown draft stays unknown installed configuration');

  const zeroStage = validateDraft(setDraftValue(empty, 'top_speed', 'stage', '0'), {car: giulia(), reference: reference()});
  assert.equal(zeroStage.parts.top_speed.stage, 0);
  assert.equal(zeroStage.parts.top_speed.common, null);
  assert.equal(zeroStage.parts.handling.epic, 0, 'N/A slot records explicit zero once anything is known');
  assert.equal(zeroStage.parts.top_speed.epic, null, 'applicable slot left blank stays unknown');

  const fromZero = diffConfiguration(giulia(), zeroStage);
  const stageRow = fromZero.changedRows.find((row) => row.attribute === 'top_speed' && row.kind === 'stage');
  assert.deepEqual([stageRow.before, stageRow.after, stageRow.change], [null, 0, 'unknown_to_value']);

  const saved = giulia({parts: parts(0, 0, 0, 0), upgStar: 0});
  const cleared = validateDraft(setDraftValue(draftFromCar(saved), 'top_speed', 'stage', ''), {car: saved, reference: reference()});
  const clearedRow = diffConfiguration(saved, cleared).changedRows.find((row) => row.kind === 'stage');
  assert.deepEqual([clearedRow.before, clearedRow.after, clearedRow.change], [0, null, 'value_to_unknown']);
});

test('validation rejects non-integers, negatives, slot overflow, and profiles above owned stars', () => {
  assert.deepEqual(parsePartValue(''), {value: null, error: null});
  assert.deepEqual(parsePartValue(' 3 '), {value: 3, error: null});
  for (const bad of ['-1', '1.5', 'abc', '2e1']) assert.ok(parsePartValue(bad).error, bad);

  const car = giulia({star: 4});
  const base = draftFromCar(car);
  const overflow = validateDraft(setDraftValue(base, 'top_speed', 'epic', '2'), {car, reference: reference()});
  assert.equal(overflow.ok, false);
  assert.match(overflow.errors[0].message, /Max 1 at 4★/);
  assert.equal(overflow.parts, null);

  const negative = validateDraft(setDraftValue(base, 'nitro', 'stage', '-1'), {car, reference: reference()});
  assert.equal(negative.ok, false);
  assert.equal(negative.errors[0].field, 'nitro.stage');

  const tooHigh = validateDraft(setDraftProfile(base, 5), {car, reference: reference()});
  assert.equal(tooHigh.ok, false);
  assert.match(tooHigh.errors[0].message, /exceeds owned 4★/);

  const naIgnored = validateDraft(setDraftValue(setDraftValue(base, 'handling', 'epic', '9'), 'top_speed', 'stage', '1'), {car, reference: reference()});
  assert.equal(naIgnored.ok, true, 'N/A inputs are disabled, so stray text never blocks');
  assert.equal(naIgnored.parts.handling.epic, 0);
});

test('a 4★ epic conflict blocks package presets and rejects a saved schedule count', () => {
  const rows = [];
  for (const metric of METRICS) {
    for (let slot = 1; slot <= 4; slot++) rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 100});
    rows.push({metric, kind: 'common', slot: 1, required_stars: 1, credits: 50});
    rows.push({metric, kind: 'rare', slot: 1, required_stars: 2, credits: 80});
    rows.push({metric, kind: 'epic', slot: 1, required_stars: 4, credits: 100});
    rows.push({metric, kind: 'epic', slot: 2, required_stars: 4, credits: 200});
  }
  const conflict = reference({
    upgrade_costs: rows,
    star_profiles: {
      4: {epic: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1}},
    },
  });
  conflict.max_stars = 4;
  const car = giulia({star: 4, upgStar: 4, parts: {}});
  car.maxStars = 4;

  for (const metric of METRICS) assert.equal(slotLimits(conflict, 4)[metric].epic, null, metric);

  const gold = presetDraft('gold_max', {car, reference: conflict, profile: 4});
  assert.equal(gold.ok, false);
  assert.equal(gold.draft, null);
  assert.equal(gold.reason, 'EIP cap conflict');

  const selected = presetDraft('selected_profile', {car, reference: conflict, profile: 4});
  assert.equal(selected.ok, false);
  assert.equal(selected.draft, null);
  assert.equal(selected.reason, 'EIP cap conflict');

  const base = draftFromCar(car);
  const rejected = validateDraft(setDraftValue(base, 'top_speed', 'epic', '2'), {car, reference: conflict});
  assert.equal(rejected.ok, false);
  assert.equal(rejected.parts, null);
  assert.equal(rejected.errors[0].field, 'top_speed.epic');
  assert.equal(rejected.errors[0].message, 'EIP cap conflict');

  const blank = validateDraft(setDraftValue(base, 'top_speed', 'stage', '1'), {car, reference: conflict});
  assert.equal(blank.ok, true);
  assert.equal(blank.parts.top_speed.epic, null);
});

test('package presets still install epic from a compatible schedule or an agreeing profile', () => {
  const car = giulia({star: 5});
  const scheduleOnly = reference({star_profiles: {}});
  const selected = presetDraft('selected_profile', {car, reference: scheduleOnly, profile: 4});
  assert.equal(selected.ok, true);
  assert.equal(selected.draft.profile, 4);
  assert.equal(selected.draft.values.top_speed.epic, '1');
  const gold = presetDraft('gold_max', {car, reference: scheduleOnly, profile: 5});
  assert.equal(gold.ok, true);
  assert.equal(gold.draft.values.top_speed.epic, '2');

  const agreed = presetDraft('selected_profile', {car, reference: reference(), profile: 4});
  assert.equal(agreed.ok, true);
  assert.deepEqual(validateDraft(agreed.draft, {car, reference: reference()}).parts, PROFILE_4);
  const agreedGold = presetDraft('gold_max', {car, reference: reference(), profile: 5});
  assert.equal(agreedGold.ok, true);
  assert.deepEqual(validateDraft(agreedGold.draft, {car, reference: reference()}).parts, GOLD_MAX);
});

test('presets change the draft only, and respect owned stars', () => {
  const state = workspace();
  const before = structuredClone(state);
  const car = state.cars[0];
  assert.deepEqual(PRESET_KINDS, ['stock', 'selected_profile', 'no_eip', 'gold_max']);

  const stock = presetDraft('stock', {car, reference: reference(), profile: 4});
  assert.equal(stock.ok, true);
  assert.equal(stock.draft.profile, 0);
  assert.equal(stock.draft.values.top_speed.stage, '0');

  const gold = presetDraft('gold_max', {car, reference: reference(), profile: 4});
  assert.equal(gold.draft.profile, 5);
  assert.deepEqual(validateDraft(gold.draft, {car, reference: reference()}).parts, GOLD_MAX);

  const noEip = presetDraft('no_eip', {car, reference: reference(), profile: 4});
  assert.deepEqual(validateDraft(noEip.draft, {car, reference: reference()}).parts, NO_EIP);

  const profile = presetDraft('selected_profile', {car, reference: reference(), profile: 4});
  assert.equal(profile.draft.profile, 4);
  assert.deepEqual(validateDraft(profile.draft, {car, reference: reference()}).parts, PROFILE_4);

  const notMax = giulia({star: 4});
  const blocked = presetOptions(notMax, reference(), 4);
  assert.deepEqual(blocked.filter((option) => !option.ok).map((option) => [option.kind, option.reason]), [
    ['no_eip', 'Requires owning max stars'],
    ['gold_max', 'Requires owning max stars'],
  ]);
  assert.equal(presetOptions(car, reference(), 0).find((option) => option.kind === 'selected_profile').ok, false);
  assert.equal(presetDraft('gold_max', {car, reference: reference({upgrade_costs_complete: false}), profile: 4}).ok, false);
  assert.throws(() => presetDraft('mystery', {car, reference: reference(), profile: 4}), /Unknown preset/);
  assert.deepEqual(state, before);
});

test('preview class: package matches are exact; unknown or partial installs are estimates', () => {
  const state = workspace();
  const car = state.cars[0];

  const profile4 = presetDraft('selected_profile', {car, reference: reference(), profile: 4}).draft;
  const exact = previewConfiguration(state, ID, profile4, catalog());
  assert.equal(exact.plan.outcome, 'exact');
  assert.equal(exact.plan.evidenceClass, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(exact.plan.label, 'Exact reference endpoint');
  assert.equal(exact.plan.stats.top_speed_mph, 191.942);
  assert.equal(exact.plan.stats.rank, null, 'manual rank 2844 is preserved; calculated rank is not applied');
  assert.equal(exact.plan.performanceOnly, true);
  assert.equal(defaultWriteCandidate(exact.plan), true);

  const gold = previewConfiguration(state, ID, presetDraft('gold_max', {car, reference: reference(), profile: 4}).draft, catalog());
  assert.equal(gold.plan.outcome, 'exact');
  assert.equal(gold.plan.stats.top_speed_mph, 195.11);

  const partial = previewConfiguration(state, ID, setDraftValue(draftFromCar(car), 'top_speed', 'stage', '4'), catalog());
  assert.equal(partial.plan.outcome, 'estimate');
  assert.equal(partial.plan.evidenceClass, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  assert.equal(partial.plan.includeProfileEstimates, true);
  assert.equal(partial.plan.installedBlockedReason, 'Unknown installed epics');
  assert.equal(defaultWriteCandidate(partial.plan), true, 'explicit estimate is supported');
});

test('preview class: arbitrary mixes are unsupported with no stats; wrong profile gets a hint', () => {
  const state = workspace();
  const car = state.cars[0];
  let mix = draftFromCar(car);
  for (const metric of METRICS) mix = fill(mix, metric, ['3', '1', '1', metric === 'top_speed' ? '0' : '']);
  const unsupported = previewConfiguration(state, ID, mix, catalog());
  assert.equal(unsupported.plan.outcome, 'unsupported');
  assert.equal(unsupported.plan.writable, false);
  assert.equal(defaultWriteCandidate(unsupported.plan), false);
  assert.match(unsupported.plan.reason, /Not a published endpoint/);
  assert.ok(Object.values(unsupported.plan.stats).every((value) => value === null), 'never invent stats');

  const goldAtFour = setDraftProfile(presetDraft('gold_max', {car, reference: reference(), profile: 4}).draft, 4);
  const hinted = previewConfiguration(state, ID, goldAtFour, catalog());
  assert.equal(hinted.plan.outcome, 'unsupported');
  assert.match(hinted.plan.reason, /Parts match the full 5★ package; select 5★/);
  assert.deepEqual(matchingEndpoint(GOLD_MAX, reference(), 5), {kind: 'star_profile', profile: 5, name: 'the full 5★ package'});

  const missingRef = previewConfiguration(state, ID, presetDraft('stock', {car, reference: reference(), profile: 4}).draft, {});
  assert.equal(missingRef.plan.outcome, 'blocked');
  assert.equal(missingRef.plan.reason, 'Reference missing');
});

test('remaining credits and parts are independent of performance support', () => {
  const state = workspace();
  const car = state.cars[0];
  let mix = draftFromCar(car);
  for (const metric of METRICS) mix = fill(mix, metric, ['3', '1', '1', metric === 'top_speed' ? '0' : '']);
  const unsupported = previewConfiguration(state, ID, mix, catalog());
  assert.equal(unsupported.plan.outcome, 'unsupported');
  assert.equal(typeof unsupported.remaining.credits, 'number', 'parts fully known → remaining is known');
  assert.ok(unsupported.remaining.credits > 0);
  assert.deepEqual(unsupported.remaining.parts, {common: 4, rare: 0, epic: 2});

  const estimate = previewConfiguration(state, ID, setDraftValue(draftFromCar(car), 'top_speed', 'stage', '4'), catalog());
  assert.equal(estimate.plan.outcome, 'estimate');
  assert.equal(typeof estimate.plan.stats.top_speed_mph, 'number');
  assert.equal(estimate.remaining.credits, null, 'unknown parts never invent remaining credits');
  assert.equal(estimate.remaining.parts, null);

  const gold = previewConfiguration(state, ID, presetDraft('gold_max', {car, reference: reference(), profile: 4}).draft, catalog());
  assert.equal(gold.remaining.credits, 0);
});

test('confirm gate: invalid or unchanged drafts write nothing', () => {
  const state = workspace();
  const before = structuredClone(state);
  assert.throws(() => confirmConfiguration(state, ID, draftFromCar(state.cars[0]), {catalog: catalog(), writeCandidate: true}), /No configuration changes/);
  const invalid = setDraftValue(draftFromCar(state.cars[0]), 'top_speed', 'stage', '9');
  assert.throws(() => confirmConfiguration(state, ID, invalid, {catalog: catalog()}), /Max 5/);
  assert.throws(() => confirmConfiguration(state, 'nope', invalid, {catalog: catalog()}), /Car unavailable/);
  assert.deepEqual(state, before);
});

test('confirm: one revision bump, stale current, manual rank kept, fresh exact candidate when chosen', () => {
  const current = {...stats(2844, 194.8), recorded: '2026-01-01', source: 'manual in-game observation'};
  const state = workspace(giulia({current, status: 'verified'}));
  const draft = presetDraft('selected_profile', {car: state.cars[0], reference: reference(), profile: 4}).draft;
  const result = confirmConfiguration(state, ID, draft, {catalog: catalog(), writeCandidate: true});
  const saved = result.state.cars[0];
  assert.equal(saved.revision, 4, 'exactly one bump');
  assert.equal(result.revision, 4);
  assert.equal(saved.status, 'stale', 'verified current is stale, never re-verified');
  assert.notEqual(saved.status, 'verified');
  assert.equal(saved.raw.manualRank, 2844);
  assert.deepEqual(saved.parts, PROFILE_4);
  assert.equal(saved.history.length, 1);
  assert.equal(result.candidateWritten, true);
  assert.equal(saved.quickCandidate.revision, 4);
  assert.equal(saved.quickCandidate.evidenceClass, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(saved.quickCandidate.performanceOnly, true);
  assert.equal(state.cars[0].revision, 3, 'input state untouched');
});

test('confirm without a candidate write leaves the prior candidate stale, not current', () => {
  const state = workspace();
  const draft = presetDraft('selected_profile', {car: state.cars[0], reference: reference(), profile: 4}).draft;
  const result = confirmConfiguration(state, ID, draft, {catalog: catalog(), writeCandidate: false});
  const saved = result.state.cars[0];
  assert.equal(result.candidateWritten, false);
  assert.equal(saved.revision, 4);
  assert.equal(saved.quickCandidate.revision, 3, 'old candidate kept on disk');
  assert.notEqual(saved.quickCandidate.revision, saved.revision, 'so it is no longer revision-aligned');
});

test('unsupported performance still saves the recorded parts, without a candidate', () => {
  const state = workspace();
  let mix = draftFromCar(state.cars[0]);
  for (const metric of METRICS) mix = fill(mix, metric, ['3', '1', '1', metric === 'top_speed' ? '0' : '']);
  const result = confirmConfiguration(state, ID, mix, {catalog: catalog(), writeCandidate: true});
  const saved = result.state.cars[0];
  assert.equal(result.plan.outcome, 'unsupported');
  assert.equal(result.candidateWritten, false);
  assert.equal(saved.revision, 4);
  assert.equal(saved.parts.top_speed.stage, 3);
  assert.equal(saved.parts.handling.epic, 0);
  assert.equal(saved.quickCandidate.revision, 3);
});

test('explicit estimate write is stamped as a Reference-Profile Estimate', () => {
  const state = workspace();
  const draft = setDraftValue(draftFromCar(state.cars[0]), 'top_speed', 'stage', '4');
  const result = confirmConfiguration(state, ID, draft, {catalog: catalog(), writeCandidate: true});
  const saved = result.state.cars[0];
  assert.equal(result.candidateWritten, true);
  assert.equal(saved.quickCandidate.evidenceClass, EVIDENCE_CLASSES.REFERENCE_PROFILE_ESTIMATE);
  assert.equal(saved.quickCandidate.revision, saved.revision);
});

test('a changed selected profile is recorded in the same single revision', () => {
  const state = workspace();
  const car = state.cars[0];
  const gold = presetDraft('gold_max', {car, reference: reference(), profile: 4}).draft;
  const result = confirmConfiguration(state, ID, gold, {catalog: catalog(), writeCandidate: true});
  const saved = result.state.cars[0];
  assert.equal(saved.revision, 4);
  assert.equal(saved.raw.upgStar, 5);
  assert.equal(saved.history[0].configuration.raw.upgStar, 4, 'history keeps the prior selected profile');
  assert.equal(saved.quickCandidate.evidenceClass, EVIDENCE_CLASSES.EXACT_REFERENCE_ENDPOINT);
  assert.equal(saved.quickCandidate.profile, 5);

  const direct = recordConfiguration(state, ID, {parts: GOLD_MAX, profile: 4});
  assert.equal(direct.cars[0].raw.upgStar, 4);
  assert.equal(direct.cars[0].revision, 4);
});

test('cancel is a no-op: preview and plan never touch workspace state', () => {
  const state = workspace();
  const before = structuredClone(state);
  const car = state.cars[0];
  for (const kind of PRESET_KINDS) {
    const preset = presetDraft(kind, {car, reference: reference(), profile: 4});
    if (preset.ok) previewConfiguration(state, ID, preset.draft, catalog());
  }
  candidatePlan(state, ID, catalog());
  comparisonColumns(car, catalog(), 4);
  assert.deepEqual(state, before);

  const editor = fs.readFileSync(new URL('../src/ConfigurationEditor.jsx', import.meta.url), 'utf8');
  assert.equal(editor.includes('useEffect'), false, 'nothing runs on open');
  assert.equal(editor.includes('updateParts'), false, 'writes go through confirmCustomBuildWithPerformance only');
  const saveAt = editor.indexOf('function save(');
  assert.ok(saveAt > 0);
  const commits = [...editor.matchAll(/onCommit\(/g)].map((match) => match.index);
  assert.equal(commits.length, 1);
  assert.ok(commits[0] > saveAt, 'onCommit only runs inside save');
  const cancelBody = editor.slice(editor.indexOf('function cancel()'), editor.indexOf('}', editor.indexOf('function cancel()')));
  assert.equal(cancelBody.includes('onCommit'), false);
  assert.match(editor, /confirmCustomBuildWithPerformance\(/);
  assert.match(editor, /retargetDraftProfile\(/);
  assert.match(editor, /Unverified/);
  assert.match(editor, /editorPerformanceSourceState/);
  assert.match(editor, /persistPerformanceSource:\s*true/);
  const sourceAt = editor.indexOf('performanceSourcePanel');
  const starsAt = editor.indexOf('<OwnedStarsSection');
  assert.ok(sourceAt > 0 && starsAt > sourceAt, 'performance source sits above owned stars');
  assert.equal(cancelBody.includes('writeExplicitPerformanceSource'), false);
  assert.equal(cancelBody.includes('confirmCustomBuildWithPerformance'), false);
});

test('comparison columns stay separate sources', () => {
  const car = giulia();
  const columns = comparisonColumns(car, catalog(), 4);
  assert.deepEqual(columns.map((column) => column.key), ['tracker', 'candidate', 'profile', 'no_eip', 'gold_max']);
  const byKey = Object.fromEntries(columns.map((column) => [column.key, column]));
  assert.equal(byKey.tracker.stats, null);
  assert.equal(byKey.profile.stats.top_speed_mph, 191.942);
  assert.equal(byKey.no_eip.stats.top_speed_mph, 194.365);
  assert.equal(byKey.gold_max.stats.rank, 2895);
  assert.match(byKey.gold_max.note, /credits/);
  assert.equal(byKey.candidate.note, 'Reference-profile estimate · Installed configuration unknown');
  assert.equal(comparisonColumns(car, catalog(), 0).find((column) => column.key === 'profile').stats.rank, 1000);
});

test('Collection Edit opens the configuration editor; main.jsx stays within budget', () => {
  const page = fs.readFileSync(new URL('../src/CollectionPage.jsx', import.meta.url), 'utf8');
  const card = fs.readFileSync(new URL('../src/VehicleCard.jsx', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(page, /<ConfigurationEditor/);
  assert.match(page, /onEdit=\{editCar\}/);
  assert.match(page, /setEditingId\(car\.raw\.carId\)/);
  assert.match(card, /onEdit\?\.\(car\)/);
  assert.equal(/onEdit=\{c=>\{setSearch/.test(main), false, 'Edit no longer jumps to Bulk edit');
  assert.match(main, /onManualStats=/);
  assert.match(main, /onAdvancedParts=/);
  const lines = main.endsWith('\n') ? main.split('\n').length - 1 : main.split('\n').length;
  assert.ok(lines <= 47);
});
