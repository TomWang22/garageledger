/**
 * Dedicated read-only Vehicle Details. No draft, no WC/PG writes.
 */
import React, {useEffect, useMemo, useRef} from 'react';
import {estimatePreferenceEnabled} from './custom-build-estimate-pref.js';
import {resolvePerformanceSnapshot} from './resolved-performance.js';
import {readStandardEndpointPreference} from './standard-endpoint-preference.js';
import {
  SpeedAerodynamicsSection,
  VehicleDynamicsSection,
} from './PerformanceSnapshotViews.jsx';
import {VehicleIdentity} from './VehicleIdentity.jsx';

export function VehicleDetailsPanel({
  car,
  catalog,
  workspaceId = null,
  prefStorage = typeof localStorage === 'undefined' ? null : localStorage,
  onClose,
}) {
  const dialogRef = useRef(null);
  const estimateEnabled = estimatePreferenceEnabled(workspaceId, prefStorage);
  const workspaceEndpointPref = readStandardEndpointPreference(workspaceId, prefStorage);
  const snapshot = useMemo(
    () => (car
      ? resolvePerformanceSnapshot(car, catalog, {
        surface: 'collection',
        estimateEnabled,
        workspaceEndpointPref,
      })
      : null),
    [car, catalog, estimateEnabled, workspaceEndpointPref],
  );

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return undefined;
    if (!node.open) node.showModal();
    function onCancel(event) {
      event.preventDefault();
      onClose?.();
    }
    node.addEventListener('cancel', onCancel);
    return () => node.removeEventListener('cancel', onCancel);
  }, [onClose]);

  if (!car) return null;
  const name = car.raw?.car || car.raw?.carId || 'Vehicle';

  return (
    <dialog
      ref={dialogRef}
      className="vehicle-details-dialog"
      aria-label={`Details — ${name}`}
      data-car-id={car.raw?.carId}
      data-configuration={snapshot?.configuration}
    >
      <header className="vehicle-details-header">
        <div>
          <p className="eyebrow">Vehicle Details · read-only</p>
          <h2>{name}</h2>
          <VehicleIdentity car={car} />
        </div>
        <button type="button" className="primary" onClick={() => onClose?.()}>Close</button>
      </header>
      <p className="muted">
        Configuration: {snapshot?.configuration === 'evo' ? 'EVO Tuned' : 'Standard'}
        {snapshot?.provider ? ` · provider ${snapshot.provider}` : ''}
        {snapshot?.source ? ` · ${snapshot.source}` : ''}
        . Extended metrics stay here — Collection cards remain compact.
      </p>
      {(snapshot?.disclosures || []).length ? (
        <ul className="vehicle-details-disclosures">
          {snapshot.disclosures.map((text) => <li key={text}>{text}</li>)}
        </ul>
      ) : null}
      <SpeedAerodynamicsSection snapshot={snapshot} />
      <VehicleDynamicsSection snapshot={snapshot} />
      <footer className="vehicle-details-footer">
        <button type="button" onClick={() => onClose?.()}>Close</button>
      </footer>
    </dialog>
  );
}
