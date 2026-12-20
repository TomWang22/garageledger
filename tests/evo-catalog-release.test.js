/**
 * Stage E: versioned EVO catalog releases — provider slicing, fingerprints,
 * lossless row round-trip, loader pins, and withhold-on-unavailable-release.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEvoReferenceDocument,
  normalizeA9EvoDocument,
  normalizeAsecEvoDocument,
  resolveEvoBundle,
  resolveSelectedEvoReference,
} from '../src/evo-reference.js';
import {
  EVO_RELEASE_UNAVAILABLE,
  assembleEvoVehicleRow,
  attachEvoReleaseIdentity,
  buildEvoProviderRelease,
  buildEvoReleases,
  evoReleasePinsFromSelection,
  evoReleaseRows,
  evoVehicleFromRows,
} from '../src/evo-catalog-release.js';
import {evoReleaseSha256} from '../server/evo-catalog-store.mjs';
import {resolveEvoPublishPlan, summarizeEvoReleases} from '../tools/evo-catalog-publish.mjs';
import {
  evoReferenceRequestPath,
  evoReleasePinsForCar,
  getEvoVehicleRow,
  loadEvoVehicleRow,
  setEvoReferenceIndex,
} from '../src/evo-reference-index.js';
import {evoReferenceCandidates} from '../src/use-evo-reference-rows.js';
import {
  clearSavedBuildResolutionCache,
  evoReferenceForCar,
  resolveSavedBuildForWorkspace,
} from '../src/saved-build-resolution.js';
import {evaluateProductionEvo} from '../src/evo-evaluate.js';
import {setReferenceSelection} from '../src/evo-configuration.js';
import {
  ALL_GATES_ON,
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
  goldParts,
  shelbyCar,
  shelbyCatalog,
  shelbyEvoConfiguration,
  shelbyRaw,
} from './helpers/evo-shelby-fixture.js';

const ACQUIRED = '2026-12-13T06:13:35.511Z';

function referenceDoc({a9Mutate = null} = {}) {
  const asec = normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21, acquiredAt: ACQUIRED});
  const a9Raw = shelbyRaw();
  if (a9Mutate) a9Mutate(a9Raw);
  const a9 = normalizeA9EvoDocument(a9Raw, {displayName: 'Ford Shelby GT350R', acquiredAt: ACQUIRED});
  const p1 = normalizeA9EvoDocument(shelbyRaw(), {displayName: 'McLaren P1', acquiredAt: ACQUIRED});
  return buildEvoReferenceDocument({asecVehicles: [asec], a9Vehicles: [a9, p1], acquiredAt: ACQUIRED});
}

function jsonRoundTrip(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Simulate publish → PG jsonb → reassemble for one vehicle. */
function storedBundle(release, carId, id = '7') {
  const rows = jsonRoundTrip(evoReleaseRows(release));
  const version = rows.carVersions.find((row) => row.car_id === carId);
  const vehicle = evoVehicleFromRows(version.raw, rows.parts.filter((row) => row.car_id === carId));
  return attachEvoReleaseIdentity(vehicle, {
    id, provider: release.provider, version: release.version, sha256: evoReleaseSha256(release),
  });
}

test('releases are sliced per provider with separate deterministic fingerprints', () => {
  const doc = referenceDoc();
  const [asec, a9] = buildEvoReleases(doc);
  assert.equal(asec.provider, 'asec-evo');
  assert.equal(a9.provider, 'a9garage-evo');
  assert.equal(asec.version, ACQUIRED);
  assert.deepEqual(asec.vehicles.map((v) => v.car_id), [SHELBY_ID]);
  assert.deepEqual(a9.vehicles.map((v) => v.car_id), ['ford-shelby-gt350r', 'mclaren-p1']);
  assert.ok(asec.vehicles.every((v) => v.provider === 'asec'));
  assert.ok(a9.vehicles.every((v) => v.provider === 'a9garage'));
  assert.notEqual(evoReleaseSha256(asec), evoReleaseSha256(a9));
  assert.equal(evoReleaseSha256(buildEvoReleases(referenceDoc())[0]), evoReleaseSha256(asec));
  assert.match(evoReleaseSha256(asec), /^[0-9a-f]{64}$/);

  const changed = buildEvoReleases(referenceDoc({
    a9Mutate: (raw) => { raw.parts.engine[1].effects.rank = 999; },
  }));
  assert.equal(evoReleaseSha256(changed[0]), evoReleaseSha256(asec), 'ASEC unaffected by A9 change');
  assert.notEqual(evoReleaseSha256(changed[1]), evoReleaseSha256(a9));
});

test('provenance records source document, gates, and never claims redistribution', () => {
  const [, a9] = buildEvoReleases(referenceDoc(), ['asec', 'a9garage'], {
    sourceDocumentSha256: 'f'.repeat(64),
    sourceDocumentName: 'evo-reference-normalized.json',
  });
  assert.equal(a9.provenance.source_document.sha256, 'f'.repeat(64));
  assert.equal(a9.provenance.redistribution_authorized, false);
  assert.deepEqual(a9.provenance.gated_car_ids, ['mclaren-p1']);
  assert.deepEqual(a9.provenance.a9_only_car_ids, ['mclaren-p1']);
  assert.equal(a9.provenance.part_count, evoReleaseRows(a9).parts.length);
  assert.match(a9.source_url, /^https:\/\//);
});

test('publication refuses redistribution claims, bad stamps, and missing bundles', () => {
  assert.throws(() => buildEvoProviderRelease({...referenceDoc(), redistribution_authorized: true}, 'asec'),
    /redistribution/);
  assert.throws(() => buildEvoProviderRelease({...referenceDoc(), acquired_at: 'yesterday'}, 'asec'), /ISO-8601/);
  const asecOnly = buildEvoReferenceDocument({
    asecVehicles: [normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21})],
    acquiredAt: ACQUIRED,
  });
  assert.throws(() => buildEvoProviderRelease(asecOnly, 'a9garage'), /No a9garage EVO bundles/);
  assert.throws(() => buildEvoProviderRelease(referenceDoc(), 'blend'), /Unknown EVO source provider/);
});

test('rows map Stage A categories onto the legacy CHECK and round-trip losslessly', () => {
  const doc = referenceDoc();
  const [asec] = buildEvoReleases(doc);
  const rows = evoReleaseRows(asec);
  const pairs = new Set(rows.parts.map((row) => `${row.source_category}->${row.category}`));
  assert.deepEqual([...pairs].sort(), [
    'drivetrain->transmission',
    'engine->engine',
    'nitroGainSys->nitro_gain',
    'nitroSys->nitro',
    'specialPack->special_pack',
  ]);
  assert.ok(rows.parts.every((row) => row.part_id.startsWith('asec:')));
  assert.ok(rows.carVersions.every((row) => !('evo_supported' in row) && row.raw.vehicle.parts === undefined));

  const original = doc.vehicles.find((v) => v.car_id === SHELBY_ID).bundles.asec;
  const shuffled = jsonRoundTrip(rows);
  shuffled.parts.reverse();
  const rebuilt = evoVehicleFromRows(shuffled.carVersions[0].raw, shuffled.parts);
  assert.deepEqual(rebuilt, jsonRoundTrip(original));
  assert.equal(evoReleaseSha256({...asec, vehicles: [rebuilt]}), evoReleaseSha256(asec));
});

test('assembled rows keep bundles separate and recompute compatibility for the loaded pair', () => {
  const doc = referenceDoc({a9Mutate: (raw) => { raw.parts.engine[1].effects.rank = 260; }});
  const [asecRelease, a9Release] = buildEvoReleases(doc);
  const row = assembleEvoVehicleRow(SHELBY_ID, {
    asec: storedBundle(asecRelease, SHELBY_ID, '11'),
    a9garage: storedBundle(a9Release, SHELBY_ID, '12'),
  });
  assert.equal(row.compatibility.status, doc.vehicles.find((v) => v.car_id === SHELBY_ID).compatibility.status);
  assert.equal(row.compatibility.status, 'incompatible');
  assert.equal(resolveEvoBundle(row, 'merged_strict').status, 'incompatible');
  assert.equal(resolveEvoBundle(row, 'merged_strict').combined, null);
  assert.equal(row.bundles.asec.provider, 'asec');
  assert.equal(row.bundles.a9garage.provider, 'a9garage');
  assert.deepEqual(row.releases.asec, {
    release_id: '11', provider: 'asec-evo', version: ACQUIRED, sha256: evoReleaseSha256(asecRelease),
  });
  assert.equal(assembleEvoVehicleRow(SHELBY_ID, {}), null);
});

test('A9-only vehicles stay gated after publication', () => {
  const [, a9Release] = buildEvoReleases(referenceDoc());
  const bundle = storedBundle(a9Release, 'mclaren-p1');
  const row = assembleEvoVehicleRow('mclaren-p1', {a9garage: bundle});
  assert.equal(row.compatibility.status, 'a9_only');
  assert.equal(bundle.eligibility.a9_only, true);
  const resolved = resolveSelectedEvoReference(row, {provider: 'a9garage', mode: 'a9_only', car_id: 'mclaren-p1'});
  assert.equal(resolved.status, 'a9_only_vehicle_policy_gated');
  const evaluated = evaluateProductionEvo({referenceBundle: bundle, equipped: CAST_IRON_EQUIPPED});
  assert.equal(evaluated.reason, 'a9_only_eligibility_gated');
});

test('release pins come only from the saved selection provider', () => {
  assert.deepEqual(evoReleasePinsFromSelection(null), {});
  assert.deepEqual(evoReleasePinsFromSelection({provider: 'asec', release_id: null}), {});
  assert.deepEqual(evoReleasePinsFromSelection({provider: 'asec', release_id: 7}), {asec: '7'});
  assert.deepEqual(evoReleasePinsFromSelection({provider: 'blend', release_id: 7}), {});
  assert.equal(evoReferenceRequestPath(SHELBY_ID, {asec: '7'}),
    '/catalog/evo-reference/ford-shelby-gt350r?asec_release=7');
  assert.equal(evoReferenceRequestPath(SHELBY_ID), '/catalog/evo-reference/ford-shelby-gt350r');
});

test('publish plan defaults to dry run and requires explicit confirmation flags', () => {
  assert.equal(resolveEvoPublishPlan([], {}).action, 'dry-run');
  assert.equal(resolveEvoPublishPlan([], {}).db, null);
  assert.throws(() => resolveEvoPublishPlan(['--publish'], {}), /--confirm-publish/);
  assert.throws(() => resolveEvoPublishPlan(['--publish', '--confirm-publish'], {}), /--attest-reuse/);
  const plan = resolveEvoPublishPlan(['--publish', '--confirm-publish', '--attest-reuse', '--schema=gl_evo_t'], {});
  assert.equal(plan.db.port, 5556);
  assert.equal(plan.db.operatorDb, false);
  assert.throws(() => resolveEvoPublishPlan(['--publish', '--confirm-publish', '--attest-reuse'], {GL_DB_PORT: '5545'}),
    /--operator-db/);
  assert.throws(() => resolveEvoPublishPlan(
    ['--publish', '--confirm-publish', '--attest-reuse', '--operator-db'], {GL_DB_PORT: '5544'}), /Auction ETL/);
  assert.equal(resolveEvoPublishPlan(
    ['--publish', '--confirm-publish', '--attest-reuse', '--operator-db'], {GL_DB_PORT: '5545'}).db.operatorDb, true);
  assert.throws(() => resolveEvoPublishPlan(['--activate', '--provider=asec', '--release-id=3'], {}),
    /--confirm-activate/);
  assert.throws(() => resolveEvoPublishPlan(['--activate', '--confirm-activate', '--provider=asec'], {}),
    /--release-id/);
  assert.equal(resolveEvoPublishPlan(['--rollback', '--confirm-activate', '--provider=a9garage-evo'], {}).provider,
    'a9garage-evo');
  assert.throws(() => resolveEvoPublishPlan(['--deactivate'], {}), /--provider/);
  const deactivatePreview = resolveEvoPublishPlan(['--deactivate', '--provider=asec'], {});
  assert.equal(deactivatePreview.action, 'deactivate');
  assert.equal(deactivatePreview.confirmDeactivate, false);
  assert.equal(deactivatePreview.provider, 'asec-evo');
  const deactivateWrite = resolveEvoPublishPlan(
    ['--deactivate', '--provider=a9garage', '--confirm-deactivate'], {});
  assert.equal(deactivateWrite.confirmDeactivate, true);
  assert.equal(deactivateWrite.provider, 'a9garage-evo');
  assert.throws(() => resolveEvoPublishPlan(['--publish', '--list'], {}), /one action/);
  assert.throws(() => resolveEvoPublishPlan(['--schema=Bad;drop'], {}), /Invalid --schema/);
  assert.throws(() => resolveEvoPublishPlan(['--yolo'], {}), /Unknown flag/);
});

test('dry-run summary reports payload sizing per release', () => {
  const [summary] = summarizeEvoReleases(buildEvoReleases(referenceDoc(), ['asec']));
  assert.equal(summary.provider, 'asec-evo');
  assert.equal(summary.vehicles, 1);
  assert.ok(summary.content_bytes > summary.per_car_bundle_bytes.max);
});

test('lazy loader fetches one car with its pins and replaces stale rows', async () => {
  setEvoReferenceIndex(null);
  const [asecRelease] = buildEvoReleases(referenceDoc());
  const calls = [];
  let serve = (id) => ({status: 'ok', row: assembleEvoVehicleRow(SHELBY_ID, {asec: storedBundle(asecRelease, SHELBY_ID, id)})});
  const fetchImpl = async (url) => {
    calls.push(url);
    const id = new URL(url).searchParams.get('asec_release') ?? '7';
    const body = serve(id);
    return {ok: body != null, json: async () => body};
  };
  try {
    const row = await loadEvoVehicleRow(SHELBY_ID, {apiBase: 'http://api.test', fetchImpl});
    assert.equal(row.releases.asec.release_id, '7');
    assert.equal(getEvoVehicleRow(SHELBY_ID).releases.asec.release_id, '7');
    await loadEvoVehicleRow(SHELBY_ID, {apiBase: 'http://api.test', fetchImpl});
    assert.equal(calls.length, 1, 'same pins dedupe');

    await loadEvoVehicleRow(SHELBY_ID, {pins: {asec: '5'}, apiBase: 'http://api.test', fetchImpl});
    assert.equal(calls.at(-1), 'http://api.test/catalog/evo-reference/ford-shelby-gt350r?asec_release=5');
    assert.equal(getEvoVehicleRow(SHELBY_ID).releases.asec.release_id, '5');

    serve = () => null;
    await loadEvoVehicleRow(SHELBY_ID, {pins: {asec: '4'}, apiBase: 'http://api.test', fetchImpl});
    assert.equal(getEvoVehicleRow(SHELBY_ID), null, 'no stale bundle from another release');

    assert.equal(await loadEvoVehicleRow(SHELBY_ID, {apiBase: null, fetchImpl}), null);
  } finally {
    setEvoReferenceIndex(null);
  }
});

test('EVO row fetches stay inside the hop concurrency budget', async () => {
  setEvoReferenceIndex(null);
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchImpl = async () => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 20));
    inFlight -= 1;
    return {ok: false, json: async () => ({})};
  };
  try {
    await Promise.all(Array.from({length: 8}, (_, i) => (
      loadEvoVehicleRow(`concurrency-car-${i}`, {apiBase: 'http://api.test', fetchImpl})
    )));
    assert.equal(maxInFlight <= 6, true);
    assert.equal(maxInFlight >= 1, true);
  } finally {
    setEvoReferenceIndex(null);
  }
});

test('injected fixture index wins over network loading', async () => {
  const fixture = {[SHELBY_ID]: {car_id: SHELBY_ID, bundles: {asec: null, a9garage: null}}};
  globalThis.window = {__GL_EVO_REFERENCE_INDEX__: fixture};
  try {
    let called = false;
    const row = await loadEvoVehicleRow(SHELBY_ID, {apiBase: 'http://api.test', fetchImpl: async () => { called = true; }});
    assert.equal(row, fixture[SHELBY_ID]);
    assert.equal(called, false);
  } finally {
    delete globalThis.window;
  }
});

test('EVO cohort candidates carry saved release pins only', () => {
  const pinned = shelbyCar({evoConfiguration: setReferenceSelection(shelbyEvoConfiguration(), {
    provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: ACQUIRED, release_id: '9',
  })});
  const plain = {raw: {carId: 'plain-car', evo: false}};
  const flagged = {raw: {carId: 'flag-car', evo: true}};
  assert.deepEqual(evoReleasePinsForCar(pinned), {asec: '9'});
  assert.deepEqual(evoReferenceCandidates([pinned, plain, flagged, pinned]), [
    {carId: SHELBY_ID, pins: {asec: '9'}},
    {carId: 'flag-car', pins: {}},
  ]);
});

function pinnedShelby(releaseId) {
  return shelbyCar({evoConfiguration: setReferenceSelection(shelbyEvoConfiguration(), {
    provider: 'asec', mode: 'asec_only', car_id: SHELBY_ID, version: 'fixture-t0', release_id: releaseId,
  })});
}

function fixtureRelease(releaseId) {
  const doc = buildEvoReferenceDocument({
    asecVehicles: [normalizeAsecEvoDocument(shelbyRaw(), {asecId: 21, acquiredAt: 'fixture-t0'})],
    acquiredAt: '2026-12-13T00:00:00.000Z',
  });
  const bundle = attachEvoReleaseIdentity(doc.vehicles[0].bundles.asec, {
    id: releaseId, provider: 'asec-evo', version: 'fixture-t0', sha256: 'a'.repeat(64),
  });
  return assembleEvoVehicleRow(SHELBY_ID, {asec: bundle});
}

test('saved selection pinned to its loaded release calculates', () => {
  setEvoReferenceIndex({[SHELBY_ID]: fixtureRelease('7')});
  clearSavedBuildResolutionCache();
  try {
    const out = resolveSavedBuildForWorkspace(pinnedShelby('7'), shelbyCatalog(), {gate: ALL_GATES_ON});
    assert.equal(out.evo.available, true, JSON.stringify(out.unsupportedReasons));
    assert.equal(out.evo.provenance.release_id, '7');
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }
});

test('selection naming an unavailable release withholds — no silent remap', () => {
  setEvoReferenceIndex({[SHELBY_ID]: fixtureRelease('8')});
  clearSavedBuildResolutionCache();
  try {
    const car = pinnedShelby('7');
    assert.deepEqual(evoReferenceForCar(car), {bundle: null, reason: EVO_RELEASE_UNAVAILABLE});
    const out = resolveSavedBuildForWorkspace(car, shelbyCatalog(), {gate: ALL_GATES_ON});
    assert.equal(out.ok, false);
    assert.equal(out.evo.available, false);
    assert.equal(out.evo.reason, EVO_RELEASE_UNAVAILABLE);
    assert.equal(out.metrics.top_speed_mph.value, null);
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }

  const missing = {
    car_id: SHELBY_ID,
    bundles: {asec: null, a9garage: fixtureRelease('8').bundles.asec},
    unavailable: {asec: {release_id: '7', reason: EVO_RELEASE_UNAVAILABLE}},
  };
  assert.deepEqual(evoReferenceForCar(pinnedShelby('7'), () => missing), {bundle: null, reason: EVO_RELEASE_UNAVAILABLE});
});

test('evaluator refuses a bundle from a different release than the selection pins', () => {
  const bundle = fixtureRelease('8').bundles.asec;
  const selection = {provider: 'asec', version: 'fixture-t0', release_id: '7', allow_version_drift: true};
  const out = evaluateProductionEvo({
    referenceBundle: bundle,
    referenceSelection: selection,
    standardParts: goldParts(),
    expectedGoldMaxParts: goldParts(),
    equipped: CAST_IRON_EQUIPPED,
  });
  assert.equal(out.reason, 'incompatible_reference_release');
  const ok = evaluateProductionEvo({
    referenceBundle: bundle,
    referenceSelection: {...selection, release_id: '8'},
    standardParts: goldParts(),
    expectedGoldMaxParts: goldParts(),
    equipped: CAST_IRON_EQUIPPED,
  });
  assert.equal(ok.available, true, ok.reason);
});
