import React from 'react';
import {
  isAcceptanceToolingProvenance,
  isOperatorProvenance,
  provenanceIncludes,
  provenanceLabel,
} from './confirmation-provenance.js';
import {StatDisplay} from './StatDisplay.jsx';
import {VehicleArtwork} from './VehicleArtwork.jsx';
import {VehicleIdentity} from './VehicleIdentity.jsx';

function configurationStatus(car) {
  const kind = car?.configurationConfirmation?.kind;
  if (isAcceptanceToolingProvenance(kind)) {
    return {
      label: 'Pending confirmation',
      className: 'vehicle-config config-pending',
      title: provenanceLabel(kind),
    };
  }
  if (isOperatorProvenance(kind)) {
    return {
      label: 'Operator confirmed',
      className: 'vehicle-config config-confirmed',
      title: provenanceLabel(kind),
    };
  }
  return {
    label: 'Unconfirmed',
    className: 'vehicle-config config-unconfirmed',
    title: provenanceLabel(kind),
  };
}

function sourceStatus(resolution) {
  const source = resolution?.source;
  const provenance = typeof resolution?.provenance === 'string' ? resolution.provenance : '';
  const unverified = source === 'calculated'
    || source === 'tracker'
    || provenanceIncludes(resolution?.provenance, 'unverified');
  return {
    label: resolution?.label || 'Unavailable',
    unverified,
    stale: Boolean(resolution?.staleTracker),
    title: provenance || undefined,
  };
}

export function VehicleCard({car, resolution, selected, onToggleCompare, onEdit, registry}) {
  const source = sourceStatus(resolution);
  const config = configurationStatus(car);
  const name = car?.raw?.car || 'Vehicle';
  return (
    <article className={selected ? 'vehicle-card is-selected' : 'vehicle-card'} data-car-id={car?.raw?.carId || undefined}>
      <VehicleArtwork carId={car?.raw?.carId} size="card" alt={name} registry={registry} />
      <VehicleIdentity car={car} />
      <div className="vehicle-card-meta">
        <span className="vehicle-source" title={source.title}>{source.label}</span>
        {source.unverified ? <span className="vehicle-source-note">Unverified</span> : null}
        {source.stale ? (
          <span
            className="vehicle-source-note"
            title={car?.displayCapture?.captured_at ? `Captured ${car.displayCapture.captured_at}` : 'Tracker capture is stale'}
          >
            Stale tracker
          </span>
        ) : null}
        <span className={config.className} title={config.title}>{config.label}</span>
      </div>
      <StatDisplay resolution={resolution} />
      <div className="vehicle-card-actions">
        <button type="button" aria-pressed={!!selected} onClick={() => onToggleCompare?.(car)}>Compare</button>
        <button type="button" onClick={() => onEdit?.(car)}>Edit</button>
      </div>
    </article>
  );
}
