/**
 * Optional runtime index of Stage A EVO vehicle rows for the editor.
 * Production stays empty until authorized catalog publication (Stage D).
 * Disposable Playwright fixtures may inject via window.__GL_EVO_REFERENCE_INDEX__.
 */

let runtimeIndex = null;

export function setEvoReferenceIndex(index) {
  runtimeIndex = index && typeof index === 'object' ? index : null;
}

export function getEvoReferenceIndex() {
  if (typeof window !== 'undefined' && window.__GL_EVO_REFERENCE_INDEX__) {
    return window.__GL_EVO_REFERENCE_INDEX__;
  }
  return runtimeIndex;
}

export function getEvoVehicleRow(carId) {
  if (typeof carId !== 'string' || !carId) return null;
  return getEvoReferenceIndex()?.[carId] ?? null;
}
