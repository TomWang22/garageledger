/**
 * Runtime index of EVO vehicle rows (Stage A row shape) for the editor and
 * cross-workspace resolvers.
 *
 * Stage E: rows load lazily per car from published catalog releases
 * (`GET /catalog/evo-reference/:carId`). A saved selection's release_id is sent
 * as a pin so the server serves that exact release or reports it unavailable —
 * never a silent substitute. Nothing is copied into workspace state.
 * Disposable Playwright fixtures may inject via window.__GL_EVO_REFERENCE_INDEX__.
 */
import {evoReleasePinsFromSelection} from './evo-catalog-release.js';
import {createLazyRequestQueue} from './request-concurrency.js';

let runtimeIndex = null;
let revision = 0;
let loaderConfig = {apiBase: null, fetchImpl: null};
/** carId → {key, promise} for the latest request (dedupes repeat loads). */
const requests = new Map();
const listeners = new Set();
const evoReferenceQueue = createLazyRequestQueue();

function injectedIndex() {
  return typeof window !== 'undefined' && window.__GL_EVO_REFERENCE_INDEX__
    ? window.__GL_EVO_REFERENCE_INDEX__
    : null;
}

function notify() {
  revision += 1;
  for (const listener of listeners) listener();
}

export function setEvoReferenceIndex(index) {
  runtimeIndex = index && typeof index === 'object' ? index : null;
  requests.clear();
  notify();
}

export function getEvoReferenceIndex() {
  return injectedIndex() ?? runtimeIndex;
}

export function getEvoVehicleRow(carId) {
  if (typeof carId !== 'string' || !carId) return null;
  return getEvoReferenceIndex()?.[carId] ?? null;
}

export function subscribeEvoReferenceIndex(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function evoReferenceIndexRevision() {
  return revision;
}

export function configureEvoReferenceLoader({apiBase = null, fetchImpl = null} = {}) {
  loaderConfig = {apiBase: apiBase ? String(apiBase).replace(/\/$/, '') : null, fetchImpl};
}

/** Release pins for a personal car: only its saved selection's provider/release. */
export function evoReleasePinsForCar(car) {
  return evoReleasePinsFromSelection(car?.evo_configuration?.reference_selection);
}

export function evoReferenceRequestPath(carId, pins = {}) {
  const query = new URLSearchParams();
  if (pins.asec) query.set('asec_release', pins.asec);
  if (pins.a9garage) query.set('a9garage_release', pins.a9garage);
  const suffix = query.toString();
  return `/catalog/evo-reference/${encodeURIComponent(carId)}${suffix ? `?${suffix}` : ''}`;
}

function storeRow(carId, row) {
  const had = runtimeIndex?.[carId] != null;
  if (!row && !had) return;
  const next = {...(runtimeIndex ?? {})};
  if (row) next[carId] = row;
  else delete next[carId];
  runtimeIndex = next;
  notify();
}

/**
 * Fetch one car's row from published releases. A different pin set replaces
 * the stored row (or removes it when the server has nothing to serve), so a
 * stale bundle from another release is never left behind.
 */
export function loadEvoVehicleRow(carId, {
  pins = {},
  apiBase = loaderConfig.apiBase,
  fetchImpl = loaderConfig.fetchImpl ?? (typeof fetch === 'function' ? fetch : null),
} = {}) {
  if (typeof carId !== 'string' || !carId) return Promise.resolve(null);
  if (injectedIndex()) return Promise.resolve(getEvoVehicleRow(carId));
  if (!apiBase || !fetchImpl) return Promise.resolve(getEvoVehicleRow(carId));
  const path = evoReferenceRequestPath(carId, pins);
  const pending = requests.get(carId);
  if (pending?.key === path) return pending.promise;
  const promise = (async () => {
    let row = null;
    await evoReferenceQueue.acquire();
    try {
      const response = await fetchImpl(apiBase + path);
      if (response.ok) {
        const body = await response.json();
        row = body?.status === 'ok' && body.row?.car_id === carId ? body.row : null;
      }
    } catch {
      row = null;
    } finally {
      evoReferenceQueue.release();
    }
    if (requests.get(carId)?.key === path) storeRow(carId, row);
    return row;
  })();
  requests.set(carId, {key: path, promise});
  return promise;
}
