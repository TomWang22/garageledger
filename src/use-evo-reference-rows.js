import {useEffect, useSyncExternalStore} from 'react';
import {
  configureEvoReferenceLoader,
  evoReferenceIndexRevision,
  evoReleasePinsForCar,
  getEvoVehicleRow,
  loadEvoVehicleRow,
  subscribeEvoReferenceIndex,
} from './evo-reference-index.js';

/**
 * Cars whose EVO reference rows are worth loading.
 * EVO configurations and the historical flag always qualify.
 * Standard cars qualify when this car saved an endpoint provider, or when the
 * workspace preference names one and the car has not withheld it.
 */
export function evoReferenceCandidates(cars, {workspaceEndpointPref = null} = {}) {
  const prefOn = workspaceEndpointPref === 'asec' || workspaceEndpointPref === 'a9garage';
  const seen = new Map();
  for (const car of cars ?? []) {
    const carId = car?.raw?.carId;
    if (typeof carId !== 'string' || !carId || seen.has(carId)) continue;
    const stored = car?.raw?.compatible_endpoint_provider;
    const savedEndpoint = stored === 'asec' || stored === 'a9garage';
    const withheld = stored === 'withhold';
    const standardEndpoint = !withheld && (savedEndpoint || (stored == null && prefOn));
    if (!car.evo_configuration && car.raw?.evo !== true && !standardEndpoint) continue;
    seen.set(carId, evoReleasePinsForCar(car));
  }
  return [...seen].map(([carId, pins]) => ({carId, pins}));
}

function candidatesKey(candidates) {
  return candidates.map(({carId, pins}) => `${carId}:${pins.asec ?? ''}:${pins.a9garage ?? ''}`).join('|');
}

function useEvoReferenceRevision() {
  return useSyncExternalStore(subscribeEvoReferenceIndex, evoReferenceIndexRevision, evoReferenceIndexRevision);
}

/**
 * Lazily load EVO reference rows for the garage's EVO cohort. Returns the index
 * revision so derived catalogs recompute when rows arrive.
 */
export function useEvoReferenceRows({apiBase, cars, workspaceEndpointPref = null}) {
  const revision = useEvoReferenceRevision();
  const candidates = evoReferenceCandidates(cars, {workspaceEndpointPref});
  const key = candidatesKey(candidates);
  useEffect(() => {
    configureEvoReferenceLoader({apiBase});
    for (const {carId, pins} of candidates) loadEvoVehicleRow(carId, {pins});
  }, [apiBase, key]);
  return revision;
}

/** One car's row (editor), loaded on demand with the car's saved pins. */
export function useEvoVehicleRow(car) {
  useEvoReferenceRevision();
  const carId = car?.raw?.carId ?? null;
  const pins = evoReleasePinsForCar(car);
  const pinKey = `${pins.asec ?? ''}:${pins.a9garage ?? ''}`;
  useEffect(() => {
    if (carId) loadEvoVehicleRow(carId, {pins});
  }, [carId, pinKey]);
  return carId ? getEvoVehicleRow(carId) : null;
}
