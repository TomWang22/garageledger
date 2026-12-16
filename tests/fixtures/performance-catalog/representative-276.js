/**
 * Stage I4c — synthetic 276-car performance workspace.
 *
 * 275 cars reuse venomProviderRow arithmetic (rank effects, upgrade schedule,
 * star pattern, ASEC 41.77 vs A9 41.09 nitro). Published ranks are shifted by
 * car index so garage / gold-max sort order is not a tie. One car is the
 * shared Shelby EVO fixture (equipped Cast Iron), not a Venom clone.
 *
 * States:
 *   legacy     embedded catalog + catalogViews, no pins
 *   dual       pins-v1 plus the same embedded trees
 *   pinsOnly   pins-v1 without embedded trees
 *
 * Does not set GL_WORKSPACE_PINS_ONLY or GL_DROP_DURABLE_CATALOG_MIRROR.
 * Trees are synthetic. Never reads tw5126 / fdd44f8b.
 */
import {investment, investmentBreakdown, investmentCoverage, referenceProfileToMax, referenceStockToMax, referenceStockToProfile} from '../../../src/analytics.js';
import {jsonEqual} from '../../../src/catalog-mirror.js';
import {sortCollectionCars} from '../../../src/collection-page.js';
import {customBuildRemaining} from '../../../src/custom-build-costs.js';
import {setEvoReferenceIndex} from '../../../src/evo-reference-index.js';
import {buildExportVehicle} from '../../../src/garage-export.js';
import {performanceCatalogContentSha256} from '../../../src/performance-catalog-release.js';
import {calculateReferenceRank} from '../../../src/reference-rank.js';
import {performanceGuidance, resolvePerformanceSnapshot} from '../../../src/resolved-performance.js';
import {clearSavedBuildResolutionCache} from '../../../src/saved-build-resolution.js';
import {resolveEffectiveEndpointProvider} from '../../../src/standard-endpoint-preference.js';
import {
  deriveCatalogViewsFromPerformanceTrees,
  expandPinsV1,
  hydrateWorkspaceReferences,
} from '../../../src/workspace-reference-pins.js';
import {
  SHELBY_ID,
  shelbyCar,
  shelbyEvoIndex,
  shelbyReference,
} from '../../helpers/evo-shelby-fixture.js';
import {venomProviderRow} from './venom-provider-row.js';

export const REPRESENTATIVE_CAR_COUNT = 276;
export const SHELBY_INDEX = 0;
export const SHELBY_CAR_ID = SHELBY_ID;

const CLASSES = Object.freeze(['D', 'C', 'B', 'A', 'S']);
const ASEC_NITRO5 = 41.77;
const A9_NITRO5 = 41.09;
const DEFAULT_ASEC_RELEASE_ID = '910001';
const DEFAULT_A9_RELEASE_ID = '910002';
const DEFAULT_ASEC_VERSION = 'rep-276-asec';
const DEFAULT_A9_VERSION = 'rep-276-a9';

export function carIdAt(index) {
  if (index === SHELBY_INDEX) return SHELBY_CAR_ID;
  return `synth-276-${String(index).padStart(3, '0')}`;
}

function bumpRankLeaves(value, delta, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (typeof value.rank === 'number' && Number.isFinite(value.rank)) value.rank += delta;
  for (const child of Object.values(value)) bumpRankLeaves(child, delta, seen);
}

function scaledVenomRow(template, carId, index) {
  const row = structuredClone(template);
  row.car_id = carId;
  row.name = `Synthetic ${carId}`;
  row.class = CLASSES[index % CLASSES.length];
  bumpRankLeaves(row, index);
  return row;
}

function shelbyProviderRow(provider) {
  const ref = structuredClone(shelbyReference());
  return {
    ...ref,
    car_id: SHELBY_CAR_ID,
    name: 'Ford Shelby GT350R',
    provider,
    release_id: `${provider}:shelby-fixture`,
    class: ref.class ?? 'B',
    raw: {
      ...ref.raw,
      car_id: SHELBY_CAR_ID,
      source_releases: [{provider, release_id: `${provider}:shelby-fixture`}],
    },
  };
}

function venomPersonalCar(index, carId, carClass) {
  const epic = index % 3;
  const part = (nitroEpic) => ({stage: 12, common: 8, rare: 4, epic: nitroEpic});
  return {
    active: true,
    revision: 1,
    class: carClass,
    maxStars: 6,
    status: 'missing',
    history: [],
    current: null,
    build: 'Bench',
    parts: {
      top_speed: part(0),
      acceleration: part(0),
      handling: part(0),
      nitro: part(epic),
    },
    evoParts: {},
    raw: {
      carId,
      car: `Synthetic ${carId}`,
      star: 5,
      upgStar: 5,
      locked: false,
      evo: false,
      oc: false,
      noEip: false,
      compatible_endpoint_provider: 'a9garage',
    },
  };
}

function shelbyPersonalCar() {
  const car = shelbyCar();
  return {
    ...car,
    active: true,
    status: 'missing',
    history: [],
    current: null,
    build: car.build ?? 'EVO',
    evoParts: car.evoParts ?? {},
  };
}

/**
 * Provider trees + personal cars. Release ids are not baked into tree bytes,
 * so registration can rebind pins without changing content fingerprints.
 */
export function buildPerformanceTrees() {
  const asecTemplate = venomProviderRow('asec', ASEC_NITRO5);
  const a9Template = venomProviderRow('a9garage', A9_NITRO5);
  const cars = [];
  const asecBody = {};
  const a9Body = {};
  for (let index = 0; index < REPRESENTATIVE_CAR_COUNT; index += 1) {
    const carId = carIdAt(index);
    if (index === SHELBY_INDEX) {
      cars.push(shelbyPersonalCar());
      asecBody[carId] = shelbyProviderRow('asec');
      a9Body[carId] = shelbyProviderRow('a9garage');
      continue;
    }
    const asec = scaledVenomRow(asecTemplate, carId, index);
    const a9 = scaledVenomRow(a9Template, carId, index);
    cars.push(venomPersonalCar(index, carId, asec.class));
    asecBody[carId] = asec;
    a9Body[carId] = a9;
  }
  return {
    carCount: REPRESENTATIVE_CAR_COUNT,
    shelbyCarId: SHELBY_CAR_ID,
    shelbyIndex: SHELBY_INDEX,
    asecVersion: DEFAULT_ASEC_VERSION,
    a9Version: DEFAULT_A9_VERSION,
    cars,
    asecBody,
    a9Body,
    asecSha256: performanceCatalogContentSha256(asecBody),
    a9Sha256: performanceCatalogContentSha256(a9Body),
    evoIndex: shelbyEvoIndex(),
  };
}

export function buildRepresentations(trees, {
  asecReleaseId = DEFAULT_ASEC_RELEASE_ID,
  a9ReleaseId = DEFAULT_A9_RELEASE_ID,
  asecVersion = DEFAULT_ASEC_VERSION,
  a9Version = DEFAULT_A9_VERSION,
} = {}) {
  const views = deriveCatalogViewsFromPerformanceTrees(
    trees.asecBody,
    trees.a9Body,
    {id: 'merged_strict', version: 1},
    {asecReleaseId: String(asecReleaseId), a9ReleaseId: String(a9ReleaseId), asecVersion, a9Version},
  );
  const pins = {
    asec: {release_id: String(asecReleaseId), sha256: trees.asecSha256, provider: 'asec'},
    a9: {release_id: String(a9ReleaseId), sha256: trees.a9Sha256, provider: 'a9garage'},
    merged_policy: {id: 'merged_strict', version: 1},
  };
  const shared = {
    schema: 'garageledger-1',
    cars: trees.cars,
    imports: [{
      at: '2026-12-16T00:00:00.000Z',
      source: {kind: 'stage-i4c-representative-276', rows: REPRESENTATIVE_CAR_COUNT},
    }],
    meta: {policy: 'merged_strict', bench: 'stage-i4c'},
  };
  return {
    asecVersion,
    a9Version,
    views,
    pins,
    states: {
      legacy: {...shared, catalog: views.merged, catalogViews: views},
      dual: {
        ...shared,
        workspace_storage: 'pins-v1',
        catalog: views.merged,
        catalogViews: views,
        reference_pins: pins,
      },
      pinsOnly: {
        ...shared,
        workspace_storage: 'pins-v1',
        reference_pins: pins,
      },
    },
  };
}

export function buildRepresentative276(options) {
  const trees = buildPerformanceTrees();
  return {...trees, ...buildRepresentations(trees, options)};
}

export function verifiedPerformanceRelease({releaseId, provider, version, sha256, body}) {
  return {
    status: 'verified',
    release_id: String(releaseId),
    provider,
    version,
    sha256,
    kind: 'performance',
    provenance: {kind: 'performance', storage_registration_only: true, redistribution_authorized: false},
    body,
  };
}

/** In-memory triad loader. No Postgres. */
export function fakeLoadFromBundle(bundle) {
  const releases = [
    verifiedPerformanceRelease({
      releaseId: bundle.pins.asec.release_id,
      provider: 'asec',
      version: bundle.asecVersion,
      sha256: bundle.asecSha256,
      body: bundle.asecBody,
    }),
    verifiedPerformanceRelease({
      releaseId: bundle.pins.a9.release_id,
      provider: 'a9garage',
      version: bundle.a9Version,
      sha256: bundle.a9Sha256,
      body: bundle.a9Body,
    }),
  ];
  return async (pin) => {
    const hit = releases.find((release) => (
      String(release.release_id) === String(pin.release_id) && release.provider === pin.provider
    ));
    if (!hit) return {status: 'missing', release_id: String(pin.release_id), provider: pin.provider};
    return hit;
  };
}

function preview(value) {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (text == null) return String(value);
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

function firstDiff(left, right, path = '$', seen = new WeakMap()) {
  if (Object.is(left, right)) return null;
  const leftObj = left != null && typeof left === 'object';
  const rightObj = right != null && typeof right === 'object';
  if (leftObj && rightObj) {
    if (seen.get(left) === right) return null;
    seen.set(left, right);
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return {path, left: preview(left), right: preview(right)};
    }
    for (let i = 0; i < left.length; i += 1) {
      const diff = firstDiff(left[i], right[i], `${path}[${i}]`, seen);
      if (diff) return diff;
    }
    return null;
  }
  if (!leftObj || !rightObj) return {path, left: preview(left), right: preview(right)};
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
  for (const key of keys) {
    const diff = firstDiff(left[key], right[key], `${path}.${key}`, seen);
    if (diff) return diff;
  }
  return null;
}

function providerRow(views, carId, provider) {
  if (provider === 'asec') return views?.asec?.[carId] ?? null;
  return views?.a9?.[carId] ?? views?.a9garage?.[carId] ?? null;
}

function rankFor(car, reference) {
  const selectedProvider = resolveEffectiveEndpointProvider(car, null).selectedProvider;
  return calculateReferenceRank({
    reference,
    ownedStars: car.raw.star,
    installed: car.parts,
    evo: car.raw.evo === true,
    oc: car.raw.oc === true,
    selectedProvider,
  });
}

function costFor(car, reference) {
  const ownedStars = car.raw.star;
  return {
    investment: investment(car, reference),
    investmentBreakdown: investmentBreakdown(car, reference),
    stockToMax: referenceStockToMax(reference),
    profileToMax: referenceProfileToMax(reference, ownedStars),
    stockToProfile: referenceStockToProfile(reference, ownedStars),
    currentStars: customBuildRemaining(car.parts, reference, {target: 'current_stars', ownedStars}),
    goldMax: customBuildRemaining(car.parts, reference, {target: 'gold_max', ownedStars}),
  };
}

function carRecord(car, catalog, catalogViews) {
  const carId = car.raw.carId;
  const merged = catalog?.[carId] ?? null;
  const asec = providerRow(catalogViews, carId, 'asec');
  const a9 = providerRow(catalogViews, carId, 'a9garage');
  return {
    rank: {merged: rankFor(car, merged), asec: rankFor(car, asec), a9: rankFor(car, a9)},
    snapshot: resolvePerformanceSnapshot(car, catalog),
    guidance: performanceGuidance(car, catalog, {catalogViews}),
    costs: {merged: costFor(car, merged), asec: costFor(car, asec), a9: costFor(car, a9)},
    exportVehicle: buildExportVehicle(car, catalog),
  };
}

function sortOrder(cars, catalog, sortKey) {
  return sortCollectionCars(cars, 'Auto', catalog, sortKey, 'desc').map((row) => row.car.raw.carId);
}

function firstOrderMismatch(left, right) {
  const count = Math.max(left.length, right.length);
  for (let index = 0; index < count; index += 1) {
    if (left[index] !== right[index]) {
      return {index, left: left[index] ?? null, right: right[index] ?? null};
    }
  }
  return null;
}

function shelbyProbe(record) {
  const snapshot = record?.snapshot;
  return {
    configuration: snapshot?.configuration ?? null,
    provider: snapshot?.provider ?? null,
    encoding: snapshot?.encoding ?? null,
    ground_availability: snapshot?.metrics?.groundTopSpeed?.availability ?? null,
    ground_provenance: snapshot?.metrics?.groundTopSpeed?.provenance ?? null,
    ground_kmh: snapshot?.metrics?.groundTopSpeed?.valueKmh ?? null,
    guidance_asec_keys: Object.keys(record?.guidance?.asec?.values ?? {}),
  };
}

/**
 * Hard gate: every unlocked car matches across legacy embedded trees and expand(pins).
 * @param {object} bundle buildRepresentative276() result (needs states, pins, bodies, versions, shas, evoIndex)
 * @param {(pin: object) => Promise<object>} [load]
 */
export async function runCalculationParity(bundle, load = fakeLoadFromBundle(bundle)) {
  const unlocked = bundle.cars.filter((car) => car?.raw?.locked !== true);
  const expanded = await expandPinsV1(bundle.states.pinsOnly, load);
  let dualCatalogEqual = false;
  let dualError = null;
  try {
    const dual = await hydrateWorkspaceReferences(bundle.states.dual, load);
    dualCatalogEqual = jsonEqual(dual.catalog, bundle.states.legacy.catalog)
      && jsonEqual(dual.catalogViews, bundle.states.legacy.catalogViews);
  } catch (error) {
    dualError = error.code || error.message;
  }
  const catalogEqual = jsonEqual(expanded.catalog, bundle.states.legacy.catalog)
    && jsonEqual(expanded.catalogViews, bundle.states.legacy.catalogViews);

  setEvoReferenceIndex(bundle.evoIndex);
  clearSavedBuildResolutionCache();
  const failures = [];
  let calculatedMerged = 0;
  let shelby = null;
  let sort = null;
  try {
    const legacySort = {
      garage_rank: sortOrder(unlocked, bundle.states.legacy.catalog, 'garage_rank'),
      gold_max_rank: sortOrder(unlocked, bundle.states.legacy.catalog, 'gold_max_rank'),
    };
    clearSavedBuildResolutionCache();
    const pinsSort = {
      garage_rank: sortOrder(unlocked, expanded.catalog, 'garage_rank'),
      gold_max_rank: sortOrder(unlocked, expanded.catalog, 'gold_max_rank'),
    };
    const garageMismatch = firstOrderMismatch(legacySort.garage_rank, pinsSort.garage_rank);
    const goldMismatch = firstOrderMismatch(legacySort.gold_max_rank, pinsSort.gold_max_rank);
    sort = {
      garage_rank_equal: garageMismatch == null,
      gold_max_rank_equal: goldMismatch == null,
    };
    if (garageMismatch) failures.push({carId: '*', section: 'sort.garage_rank', diff: {path: '$.sort.garage_rank', ...garageMismatch}});
    if (goldMismatch) failures.push({carId: '*', section: 'sort.gold_max_rank', diff: {path: '$.sort.gold_max_rank', ...goldMismatch}});
    const legacyCoverage = investmentCoverage(unlocked, bundle.states.legacy.catalog);
    clearSavedBuildResolutionCache();
    const pinsCoverage = investmentCoverage(unlocked, expanded.catalog);
    const coverageDiff = firstDiff(legacyCoverage, pinsCoverage, '$.investmentCoverage');
    if (coverageDiff) failures.push({carId: '*', section: 'investmentCoverage', diff: coverageDiff});

    for (const car of unlocked) {
      clearSavedBuildResolutionCache();
      const legacyRecord = carRecord(car, bundle.states.legacy.catalog, bundle.states.legacy.catalogViews);
      clearSavedBuildResolutionCache();
      const pinsRecord = carRecord(car, expanded.catalog, expanded.catalogViews);
      if (legacyRecord.rank.merged?.status === 'calculated') calculatedMerged += 1;
      const diff = firstDiff(legacyRecord, pinsRecord, `$.cars[${car.raw.carId}]`);
      if (diff) failures.push({carId: car.raw.carId, section: diff.path, diff});
      if (car.raw.carId === SHELBY_CAR_ID) shelby = shelbyProbe(pinsRecord);
    }
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }

  const shelbyEvo = shelby?.configuration === 'evo'
    && shelby.ground_availability === 'calculated'
    && shelby.ground_provenance === 'evo_tuned_calculated'
    && shelby.ground_kmh === 303.2;
  const ok = catalogEqual
    && dualCatalogEqual
    && dualError == null
    && failures.length === 0
    && unlocked.length === REPRESENTATIVE_CAR_COUNT
    && calculatedMerged >= REPRESENTATIVE_CAR_COUNT - 1
    && shelbyEvo === true;

  return {
    ok,
    matched: unlocked.length - failures.filter((failure) => failure.carId !== '*').length,
    total: REPRESENTATIVE_CAR_COUNT,
    unlocked: unlocked.length,
    catalog_equal: catalogEqual,
    dual_write_catalog_equal: dualCatalogEqual,
    dual_write_error: dualError,
    calculated_merged_ranks: calculatedMerged,
    shelby_evo: shelby,
    shelby_evo_calculated: shelbyEvo,
    sort_equal: {
      garage_rank: sort?.garage_rank_equal === true,
      gold_max_rank: sort?.gold_max_rank_equal === true,
    },
    failures: failures.slice(0, 8),
  };
}
