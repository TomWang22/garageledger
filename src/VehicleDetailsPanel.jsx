/**
 * Dedicated Vehicle Details. Read-only until Correct values… opens the focused panel.
 * Cancel leaves the working garage unchanged.
 */
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {estimatePreferenceEnabled} from './custom-build-estimate-pref.js';
import {nitroEncodingLabel} from './evo-extended-effects.js';
import {commitPerformanceCorrections} from './performance-corrections.js';
import {readPublishedEndpointMetrics} from './published-endpoint-metrics.js';
import {performanceGuidance, resolvePerformanceSnapshot} from './resolved-performance.js';
import {
  readStandardEndpointPreference,
  resolveEffectiveEndpointProvider,
} from './standard-endpoint-preference.js';
import {useEvoVehicleRow} from './use-evo-reference-rows.js';
import {
  PublishedGoldMaxReferenceSection,
  SpeedAerodynamicsSection,
  VehicleDynamicsSection,
} from './PerformanceSnapshotViews.jsx';
import {PerformanceCorrectionPanel} from './PerformanceCorrectionPanel.jsx';
import {VehicleIdentity} from './VehicleIdentity.jsx';

function providerLabel(provider) {
  if (provider === 'asec') return 'ASEC';
  if (provider === 'a9garage') return 'A9Garage';
  return null;
}

function conflictMetricLabels(selection) {
  const metrics = Array.isArray(selection?.metrics) ? selection.metrics : [];
  if (!metrics.length) return 'some metrics';
  return metrics.map((key) => {
    switch (key) {
      case 'top_speed_mph': return 'top speed';
      case 'acceleration': return 'acceleration';
      case 'handling': return 'handling';
      case 'nitro': return 'nitro';
      case 'rank': return 'rank';
      default: return key;
    }
  }).join(', ');
}

export function VehicleDetailsPanel({
  car,
  catalog,
  catalogViews = null,
  state = null,
  workspaceId = null,
  prefStorage = typeof localStorage === 'undefined' ? null : localStorage,
  onClose,
  onCommit = null,
  onPersistDurable = null,
}) {
  const dialogRef = useRef(null);
  const [correcting, setCorrecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const estimateEnabled = estimatePreferenceEnabled(workspaceId, prefStorage);
  const workspaceEndpointPref = readStandardEndpointPreference(workspaceId, prefStorage);
  const views = catalogViews || state?.catalogViews || null;
  const evoRow = useEvoVehicleRow(car);
  const snapshot = useMemo(
    () => (car
      ? resolvePerformanceSnapshot(car, catalog, {
        surface: 'collection',
        estimateEnabled,
        workspaceEndpointPref,
      })
      : null),
    [car, catalog, estimateEnabled, workspaceEndpointPref, evoRow],
  );
  const guidance = useMemo(
    () => (car ? performanceGuidance(car, catalog, {catalogViews: views}) : null),
    [car, catalog, views, evoRow],
  );

  useEffect(() => {
    const node = dialogRef.current;
    if (!node) return undefined;
    if (!node.open) node.showModal();
    function onCancel(event) {
      event.preventDefault();
      if (correcting) {
        setCorrecting(false);
        setSaveError('');
        return;
      }
      onClose?.();
    }
    node.addEventListener('cancel', onCancel);
    return () => node.removeEventListener('cancel', onCancel);
  }, [onClose, correcting]);

  if (!car) return null;
  const name = car.raw?.car || car.raw?.carId || 'Vehicle';
  const rank = snapshot?.metrics?.dynamics?.find((row) => row.key === 'rank');
  const formula = nitroEncodingLabel(snapshot?.encoding);
  const provider = providerLabel(snapshot?.provider);
  const selectedProvider = resolveEffectiveEndpointProvider(car, workspaceEndpointPref).selectedProvider;
  const reference = catalog?.[car.raw?.carId] || null;
  const ownedStars = Number.isInteger(car.raw?.star) ? car.raw.star : null;
  const stockSelection = reference
    ? readPublishedEndpointMetrics(reference, {endpoint: 'stock', selectedProvider})?.providerSelection
    : null;
  const ownedSelection = reference && ownedStars != null && ownedStars > 0
    ? readPublishedEndpointMetrics(reference, {
      endpoint: 'star_profile',
      stars: ownedStars,
      selectedProvider,
    })?.providerSelection
    : null;
  const providerSelection = (stockSelection?.required && stockSelection)
    || (ownedSelection?.required && ownedSelection)
    || null;

  function writeRaw(raw, {save}) {
    if (!onCommit || !state) {
      setSaveError('Working garage is not available.');
      return;
    }
    const next = commitPerformanceCorrections(state, car.raw.carId, raw);
    const committed = onCommit(next);
    if (!committed) {
      setSaveError('Working garage apply failed.');
      return;
    }
    setSaveError('');
    if (!save) {
      setCorrecting(false);
      return;
    }
    if (!onPersistDurable) {
      setCorrecting(false);
      return;
    }
    setSaving(true);
    Promise.resolve(onPersistDurable(next))
      .then((persisted) => {
        if (persisted && persisted.ok === false) {
          setSaveError(persisted.error || 'Save failed. The working garage still has the correction.');
          return;
        }
        setCorrecting(false);
      })
      .catch((err) => {
        setSaveError(err?.message || 'Save failed. The working garage still has the correction.');
      })
      .finally(() => setSaving(false));
  }

  return (
    <dialog
      ref={dialogRef}
      className="vehicle-details-dialog"
      aria-label={`Details — ${name}`}
      data-car-id={car.raw?.carId}
      data-configuration={snapshot?.configuration}
    >
      <header className="vehicle-details-header">
        <div className="vehicle-details-identity">
          <div>
            <p className="eyebrow">Vehicle Details · {correcting ? 'correct values' : 'read-only'}</p>
            <h2>{name}</h2>
            <VehicleIdentity car={car} />
          </div>
          <div
            className="vehicle-rank-headline vehicle-details-rank"
            data-rank-mode={snapshot?.configuration === 'evo' ? 'evo' : 'standard'}
          >
            <span className="vehicle-rank-label">Rank</span>
            <span className="vehicle-rank-value">{rank?.value ?? '—'}</span>
            {rank?.availability && rank.availability !== 'calculated' ? (
              <small className="muted vehicle-rank-provenance">{rank.availability}</small>
            ) : null}
          </div>
        </div>
        <button type="button" className="primary" onClick={() => onClose?.()}>Close</button>
      </header>
      <p className="muted">
        {snapshot?.configuration === 'evo' ? 'EVO Tuned' : 'Standard'}
        {provider ? ` · ${provider}` : ''}
        {snapshot?.referencePackage ? ` · ${snapshot.referencePackage} reference package` : ''}
        {formula ? ` · ${formula}` : ''}
        {snapshot?.source ? ` · ${snapshot.source}` : ''}
      </p>
      {providerSelection?.required ? (
        <p className="notice" role="status" data-provider-selection-required="true" data-conflict-kind="provider_disagreement">
          Published endpoints disagree on {conflictMetricLabels(providerSelection)} (genuine provider disagreement — not missing reference data).
          {' '}Choose Prefer A9Garage or Prefer ASEC in Settings, or set Compatible endpoint provider for this car in Custom Build.
          {' '}Explicit Withhold keeps conflicted metrics unavailable.
        </p>
      ) : null}
      <div className="vehicle-details-body">
        {correcting ? (
          <PerformanceCorrectionPanel
            car={car}
            snapshot={snapshot}
            guidance={guidance}
            canSave={typeof onPersistDurable === 'function'}
            saving={saving}
            onCancel={() => {
              setSaveError('');
              setCorrecting(false);
            }}
            onApply={(raw) => writeRaw(raw, {save: false})}
            onSave={(raw) => writeRaw(raw, {save: true})}
          />
        ) : (
          <>
            <SpeedAerodynamicsSection snapshot={snapshot} />
            <PublishedGoldMaxReferenceSection snapshot={snapshot} />
            <VehicleDynamicsSection snapshot={snapshot} />
            <details className="perf-source-details">
              <summary>Source & calculation details</summary>
              {(snapshot?.disclosures || []).length ? (
                <ul className="vehicle-details-disclosures">
                  {snapshot.disclosures.map((text) => <li key={text}>{text}</li>)}
                </ul>
              ) : <p className="muted">No extra calculation notes.</p>}
            </details>
          </>
        )}
        {saveError ? <p className="negative" role="alert">{saveError}</p> : null}
      </div>
      {correcting ? null : (
        <footer className="vehicle-details-footer">
          <button type="button" data-action="correct-values" onClick={() => setCorrecting(true)}>
            Correct values…
          </button>
          <button type="button" onClick={() => onClose?.()}>Close</button>
        </footer>
      )}
    </dialog>
  );
}
