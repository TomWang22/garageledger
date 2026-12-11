import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateEffectEvidence, OBSERVATION_SCHEMA} from '../src/effect-evidence.js';
import {buildPrivateEffectEvidenceProposal} from '../src/acquisition-review.js';
import {preview} from '../src/quick-config.js';

// ---- legacy EIP-only records (unchanged behavior) ----
const b = {rank: 1000, top_speed_mph: 200, acceleration: 80, handling: 70, nitro: 60};
const r = {carId: 'fixture', gameVersion: 'test', evidenceId: '1', profile: 5, attribute: 'handling', missingBefore: 2, standardBaselineConfirmed: true, modifiersInactive: true, before: b, after: {...b, rank: 1010, handling: 71}};
test('single transition stays unvalidated', () => { const [x] = validateEffectEvidence([r]); assert.equal(x.stat_gain, 1); assert.equal(x.rank_gain, 10); assert.equal(x.validated, false); });
test('conflicting repeated observations withheld independently', () => { const [x] = validateEffectEvidence([r, {...r, evidenceId: '2', after: {...r.after, rank: 1011}}]); assert.equal(x.rank_gain, null); assert.equal(x.stat_gain, 1); });
test('game versions and slot transitions remain separate', () => assert.equal(validateEffectEvidence([r, {...r, gameVersion: 'other'}, {...r, missingBefore: 1}]).length, 3));
test('reject other changed stats', () => assert.throws(() => validateEffectEvidence([{...r, after: {...r.after, nitro: 61}}])));
test('reject duplicate evidence', () => assert.throws(() => validateEffectEvidence([r, r])));
test('reject active modifiers', () => assert.throws(() => validateEffectEvidence([{...r, modifiersInactive: false}])));

// ---- schema v1: stage | common | rare | epic ----
const parts = (over = {}) => ({
  profile: 4,
  parts: {
    top_speed: {stage: 3, common: 2, rare: 1, epic: 0},
    acceleration: {stage: 3, common: 2, rare: 1, epic: 1},
    handling: {stage: 3, common: 2, rare: 1, epic: 0},
    nitro: {stage: 2, common: 2, rare: 0, epic: 0},
    ...over,
  },
});
const obs = (kind, attribute = 'handling', over = {}) => {
  const cfg = parts();
  return {
    schema: OBSERVATION_SCHEMA,
    evidenceId: `${kind}-1`,
    carId: 'lotus-e-r9',
    gameVersion: '2026.12',
    attribute,
    changedComponent: {kind, attribute, slot: cfg.parts[attribute][kind] + 1},
    installedConfigurationBefore: cfg,
    standardBaselineConfirmed: true,
    modifiersInactive: true,
    before: b,
    after: {...b, rank: 1007, handling: 71},
    evidenceSource: {kind: 'in_game_manual', reference: 'garage screen, car detail'},
    capturedBefore: '2026-12-10T20:00:00.000Z',
    capturedAfter: '2026-12-10T20:05:00.000Z',
    ...over,
  };
};

for (const kind of ['stage', 'common', 'rare', 'epic']) {
  test(`${kind} transition: full schema captured, always unvalidated`, () => {
    const [x] = validateEffectEvidence([obs(kind)]);
    assert.equal(x.transitionKind, kind);
    assert.equal(x.carId, 'lotus-e-r9');
    assert.equal(x.gameVersion, '2026.12');
    assert.equal(x.attribute, 'handling');
    assert.deepEqual(x.changedComponent, {kind, attribute: 'handling', slot: parts().parts.handling[kind] + 1});
    assert.equal(x.installedConfigurationBefore.parts.handling[kind], parts().parts.handling[kind]);
    assert.equal(x.stat_gain, 1);
    assert.equal(x.rank_gain, 7);
    const [e] = x.evidence;
    assert.deepEqual(e.rank, {before: 1000, after: 1007});
    assert.equal(e.before.handling, 70);
    assert.equal(e.after.handling, 71);
    assert.equal(e.evidenceSource.kind, 'in_game_manual');
    assert.equal(e.capturedBefore, '2026-12-10T20:00:00.000Z');
    assert.equal(e.capturedAfter, '2026-12-10T20:05:00.000Z');
    assert.equal(x.validated, false);
    assert.equal(x.experimental, true);
    assert.equal(x.productionUse, false);
  });
}

test('validated is false even for repeated agreeing observations and cannot be self-asserted', () => {
  const [x] = validateEffectEvidence([obs('epic'), obs('epic', 'handling', {evidenceId: 'epic-2'})]);
  assert.equal(x.status, 'repeated_observation');
  assert.equal(x.stat_gain, 1);
  assert.equal(x.validated, false);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {validated: true})]), /self-validated/);
});

test('different installed configurations / components / versions stay separate scopes', () => {
  const other = obs('epic', 'handling', {evidenceId: 'x', installedConfigurationBefore: parts({handling: {stage: 3, common: 2, rare: 1, epic: 0}, nitro: {stage: 2, common: 2, rare: 1, epic: 0}})});
  assert.equal(validateEffectEvidence([obs('epic'), other, obs('rare', 'handling', {evidenceId: 'r'}), obs('epic', 'handling', {evidenceId: 'v', gameVersion: '2027.01'})]).length, 4);
});

test('conflicting repeats withhold rank_gain only', () => {
  const [x] = validateEffectEvidence([obs('stage'), obs('stage', 'handling', {evidenceId: 'b', after: {...b, rank: 1008, handling: 71}})]);
  assert.equal(x.stat_gain, 1);
  assert.equal(x.rank_gain, null);
});

test('same evidence ID on same car is rejected', () => assert.throws(() => validateEffectEvidence([obs('epic'), obs('epic')]), /Duplicate/));

test('non-stage transitions must change only the target attribute', () => {
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {after: {...b, rank: 1007, handling: 71, nitro: 61}})]), /Other attributes/);
  assert.throws(() => validateEffectEvidence([obs('rare', 'handling', {affectedAttributes: ['handling', 'nitro']})]), /only valid for stage/);
});

test('stage multi-stat change only when explicitly declared', () => {
  const multi = {after: {...b, rank: 1009, handling: 71, nitro: 61}};
  assert.throws(() => validateEffectEvidence([obs('stage', 'handling', multi)]), /Other attributes/);
  const [x] = validateEffectEvidence([obs('stage', 'handling', {...multi, affectedAttributes: ['handling', 'nitro']})]);
  assert.deepEqual(x.evidence[0].stat_changes, {handling: 1, nitro: 1});
  assert.throws(() => validateEffectEvidence([obs('stage', 'handling', {...multi, affectedAttributes: ['nitro']})]), /affectedAttributes/);
  assert.throws(() => validateEffectEvidence([obs('stage', 'handling', {...multi, affectedAttributes: ['handling', 'speed']})]), /affectedAttributes/);
});

test('exact installed configuration is required', () => {
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {installedConfigurationBefore: undefined})]), /installed configuration/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {installedConfigurationBefore: parts({nitro: {stage: 2, common: 2, rare: null, epic: 0}})})]), /installed configuration/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {installedConfigurationBefore: {...parts(), profile: 7}})]), /installed configuration/);
  const noNitro = parts();
  delete noNitro.parts.nitro;
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {installedConfigurationBefore: noNitro})]), /installed configuration/);
});

test('changed component must be the single next step after the installed configuration', () => {
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {changedComponent: {kind: 'epic', attribute: 'handling', slot: 2}})]), /next step/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {changedComponent: {kind: 'legendary', attribute: 'handling', slot: 1}})]), /changed component/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {changedComponent: {kind: 'epic', attribute: 'nitro', slot: 1}})]), /attribute mismatch/);
});

test('canonical car ID, game version, source and timestamps are required', () => {
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {carId: 'Lotus E R9'})]), /Invalid evidence context/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {carId: ''})]), /Invalid evidence context/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {gameVersion: ''})]), /Invalid evidence context/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {evidenceSource: undefined})]), /source/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {evidenceSource: {kind: 'rumor', reference: 'x'}})]), /source/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {evidenceSource: {kind: 'screenshot', reference: ' '}})]), /source/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {capturedBefore: undefined})]), /timestamps/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {capturedAfter: 'not a date'})]), /timestamps/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {capturedAfter: '2026-12-10T19:00:00.000Z'})]), /out of order/);
});

test('guards, completeness, negatives and schema mixing are rejected', () => {
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {standardBaselineConfirmed: false})]), /Invalid evidence context/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {modifiersInactive: false})]), /Invalid evidence context/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {after: {...b, rank: 1007}})].map((x) => ({...x, after: {rank: 1007, handling: 71}}))), /Complete positive/);
  assert.throws(() => validateEffectEvidence([obs('epic', 'handling', {after: {...b, rank: 990, handling: 71}})]), /Negative gain/);
  assert.throws(() => validateEffectEvidence([obs('epic'), r]), /mix/);
});

// ---- private proposal builder ----
test('proposal builder: no consent => nothing; consent => private unvalidated payload, never publishable', () => {
  const denied = buildPrivateEffectEvidenceProposal({shareConsent: false, observation: obs('epic')});
  assert.equal(denied.payload, null);
  assert.equal(denied.publishable, false);
  const ok = buildPrivateEffectEvidenceProposal({shareConsent: true, observation: obs('rare')});
  assert.equal(ok.status, 'consent_granted_not_published');
  assert.equal(ok.publishable, false);
  assert.equal(ok.payload.private, true);
  assert.equal(ok.payload.validated, false);
  assert.equal(ok.payload.productionUse, false);
  const bad = buildPrivateEffectEvidenceProposal({shareConsent: true, observation: obs('rare', 'handling', {evidenceSource: undefined})});
  assert.equal(bad.status, 'invalid_observation');
  assert.equal(bad.payload, null);
});

// ---- production isolation ----
const srcDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const importsOf = (file) => [...fs.readFileSync(path.join(srcDir, file), 'utf8').matchAll(/from\s+'\.\/([\w-]+\.(?:js|jsx))'/g)].map((m) => m[1]);
const closure = (entry) => {
  const seen = new Set();
  const walk = (f) => { if (seen.has(f)) return; seen.add(f); if (fs.existsSync(path.join(srcDir, f))) importsOf(f).forEach(walk); };
  walk(entry);
  return seen;
};

test('production calculation modules never import effect-evidence or private proposals', () => {
  for (const entry of ['upgrade-effects.js', 'quick-config.js', 'refresh-candidates.js', 'batch-config.js', 'configuration-editor.js', 'collection-display.js', 'garage-completion.js', 'compare-modes.js']) {
    const deps = closure(entry);
    assert.ok(!deps.has('effect-evidence.js'), `${entry} reaches effect-evidence.js`);
    assert.ok(!deps.has('acquisition-review.js'), `${entry} reaches acquisition-review.js`);
  }
});

test('preview output is identical with or without private observations present', () => {
  const stats = {rank: 1000, top_speed_mph: 200, acceleration: 80, handling: 70, nitro: 60};
  const car = {active: true, raw: {carId: 'x', star: 6, upgStar: 0}, revision: 1, status: 'verified', current: stats};
  const ref = {stock_stats: stats, raw: {star_profiles: {5: {stats, epic: {top_speed: 1, acceleration: 2, handling: 0, nitro: 1}}}, epic_effects: {top_speed: {stat_gain: 1, stat_validated: true, rank_gain: 10, rank_validated: true}}}};
  const baseline = {
    nitro: preview(car, ref, 5, {nitro: 1}),
    top_speed: preview(car, ref, 5, {top_speed: 1}),
    stage: preview(car, ref, 3),
  };
  // Observation for the exact attribute/car that production leaves unknown (nitro) — with a different gain.
  const nitroObs = obs('epic', 'nitro', {
    carId: 'x',
    installedConfigurationBefore: parts({nitro: {stage: 3, common: 2, rare: 1, epic: 0}}),
    changedComponent: {kind: 'epic', attribute: 'nitro', slot: 1},
    after: {...b, rank: 1500, nitro: 99},
  });
  const [result] = validateEffectEvidence([nitroObs]);
  const proposal = buildPrivateEffectEvidenceProposal({shareConsent: true, observation: nitroObs});
  assert.equal(result.validated, false);
  assert.ok(proposal.payload);
  assert.deepEqual(preview(car, ref, 5, {nitro: 1}), baseline.nitro);
  assert.deepEqual(preview(car, ref, 5, {top_speed: 1}), baseline.top_speed);
  assert.deepEqual(preview(car, ref, 3), baseline.stage);
  assert.equal(baseline.nitro.stats.nitro, null);
  assert.equal(baseline.nitro.stats.rank, null);
});
