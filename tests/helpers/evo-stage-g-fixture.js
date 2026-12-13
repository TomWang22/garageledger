/**
 * Stage G synthetic garage + mocked API for the D+E+F browser regression and
 * the HCI capture helper. Unlike the Stage D/F specs, no EVO index is injected:
 * rows arrive through the real Stage E lazy loader from a mocked
 * GET /catalog/evo-reference/:carId that honours release pins exactly like the
 * server (pinned release served or reported unavailable; unpinned → no pointer
 * → row null). Never published; never touches an operator workspace.
 */
import {empty, ingest} from '../../src/model.js';
import {
  EVO_RELEASE_UNAVAILABLE,
  EVO_RELEASE_VEHICLE_MISSING,
  assembleEvoVehicleRow,
  attachEvoReleaseIdentity,
} from '../../src/evo-catalog-release.js';
import {
  SHELBY_DISPLAY,
  SHELBY_ID,
  goldParts,
  shelbyBundle,
  shelbyEvoConfiguration,
  shelbyReference,
} from './evo-shelby-fixture.js';

export const RELEASE_ID = '41';
export const RETIRED_RELEASE_ID = '7';
export const RETIRED_ID = 'synthetic-retired-release-evo';
export const FLAG_ID = 'synthetic-flag-only-evo';
export const TWIN_ID = 'synthetic-standard-twin';
export const RELEASE = Object.freeze({id: RELEASE_ID, provider: 'asec-evo', version: 'fixture-t0', sha256: 'f'.repeat(64)});
const RELEASE_CARS = new Set([SHELBY_ID]);

function referenceFor(carId, {evoSupported = true} = {}) {
  const ref = shelbyReference();
  return {...ref, car_id: carId, evo_supported: evoSupported, raw: {...ref.raw, evo_supported: evoSupported}};
}

function pinned(config, carId, releaseId) {
  return {
    ...config,
    car_id: carId,
    reference_selection: {...config.reference_selection, car_id: carId, release_id: releaseId},
  };
}

export function stageGState() {
  const roster = (carId, car, {evo = true, manualRank = 2548} = {}) => ({
    carId, car, manualRank, star: 5, upgStar: 5, locked: false, evo, performance_source: 'calculated',
  });
  const state = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      roster(SHELBY_ID, SHELBY_DISPLAY),
      roster(RETIRED_ID, 'Synthetic retired-release EVO', {manualRank: 2450}),
      roster(FLAG_ID, 'Synthetic flag-only EVO', {manualRank: 2300}),
      roster(TWIN_ID, 'Synthetic Standard twin', {evo: false, manualRank: 2500}),
    ],
  });
  state.catalog = {
    [SHELBY_ID]: referenceFor(SHELBY_ID),
    [RETIRED_ID]: referenceFor(RETIRED_ID),
    [FLAG_ID]: referenceFor(FLAG_ID),
    [TWIN_ID]: referenceFor(TWIN_ID, {evoSupported: false}),
  };
  const config = shelbyEvoConfiguration({ownership: {engine: 'owned'}});
  for (const car of state.cars) {
    car.maxStars = 5;
    car.parts = goldParts();
    if (car.raw.carId === SHELBY_ID) car.evo_configuration = pinned(config, SHELBY_ID, RELEASE_ID);
    if (car.raw.carId === RETIRED_ID) car.evo_configuration = pinned(config, RETIRED_ID, RETIRED_RELEASE_ID);
  }
  return state;
}

/** Server-equivalent response for one lazy per-car load. */
export function evoReferenceResponse(carId, searchParams) {
  const pin = searchParams.get('asec_release');
  if (!pin) return {status: 'ok', car_id: carId, row: null, pointers: {}};
  if (pin !== RELEASE_ID) {
    return {status: 'ok', car_id: carId, pointers: {},
      row: assembleEvoVehicleRow(carId, {unavailable: {asec: {release_id: pin, reason: EVO_RELEASE_UNAVAILABLE}}})};
  }
  if (!RELEASE_CARS.has(carId)) {
    return {status: 'ok', car_id: carId, pointers: {},
      row: assembleEvoVehicleRow(carId, {unavailable: {asec: {release_id: pin, reason: EVO_RELEASE_VEHICLE_MISSING}}})};
  }
  return {status: 'ok', car_id: carId, pointers: {},
    row: assembleEvoVehicleRow(carId, {asec: attachEvoReleaseIdentity(shelbyBundle(), RELEASE)})};
}

/**
 * Fulfil every non-app request. `writes` collects non-GET calls; `evoRequests`
 * collects per-car reference paths (with query) in request order.
 */
export async function mockStageGApi(page, appOrigin, {state = stageGState(), writes = [], evoRequests = []} = {}) {
  await page.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === appOrigin) return route.continue();
    if (request.method() !== 'GET') writes.push(`${request.method()} ${url.pathname}`);
    if (url.pathname === '/health') return route.fulfill({json: {mode: 'local_account'}});
    if (url.pathname === '/auth/me') {
      return route.fulfill({json: {
        authenticated: true,
        account: {id: 'offline', username: 'offline_fixture'},
        ownerKey: 'account:offline',
        csrfToken: 'fixture',
      }});
    }
    if (url.pathname === '/workspace') return route.fulfill({json: {revision: 3, state}});
    if (url.pathname === '/catalog/evo-reference') {
      return route.fulfill({json: {status: 'ok', releases: [{release_id: RELEASE_ID, provider: 'asec-evo', version: RELEASE.version}], pointers: [], activated: false}});
    }
    const match = /^\/catalog\/evo-reference\/([a-z0-9-]+)$/.exec(url.pathname);
    if (match) {
      evoRequests.push(`${url.pathname}${url.search}`);
      return route.fulfill({json: evoReferenceResponse(match[1], url.searchParams)});
    }
    return route.fulfill({status: 404, json: {}});
  });
  return {writes, evoRequests};
}
