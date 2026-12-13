import {useEffect, useSyncExternalStore} from 'react';
import {
  configureEvoReferenceLoader,
  evoReferenceIndexRevision,
  evoReleasePinsForCar,
  getEvoVehicleRow,
  loadEvoVehicleRow,
  subscribeEvoReferenceIndex,
} from './evo-reference-index.js';

/** Cars whose EVO reference rows are worth loading: saved EVO config or the historical flag. */
export function evoReferenceCandidates(cars) {
  const seen = new Map();
  for (const car of cars ?? []) {
    const carId = car?.raw?.carId;
    if (typeof carId !== 'string' || !carId || seen.has(carId)) continue;
    if (!car.evo_configuration && car.raw.evo !== true) continue;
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
export function useEvoReferenceRows({apiBase, cars}) {
  const revision = useEvoReferenceRevision();
  const candidates = evoReferenceCandidates(cars);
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
