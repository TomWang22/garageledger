import React, {useState} from 'react';
import {MAX_ARTWORK_BYTES, artworkAssetUrl, canonicalCarId} from './artwork-import.js';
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

function ArtworkControls({carId, apiBase, hasLocal, onChanged}) {
  const [open, setOpen] = useState(false);
  const [rights, setRights] = useState(false);
  const [file, setFile] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  if (!canonicalCarId(carId)) return null;

  async function save(event) {
    event.preventDefault();
    if (!rights) {
      setMessage('Confirm you have the rights to use this image.');
      return;
    }
    if (!file) {
      setMessage('Choose an image first.');
      return;
    }
    if (file.size > MAX_ARTWORK_BYTES) {
      setMessage('Image is too large.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(artworkAssetUrl(apiBase, carId), {
        method: 'PUT',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-Artwork-Rights': 'affirmed',
        },
        body: await file.arrayBuffer(),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Artwork was not saved');
      setFile(null);
      setMessage(hasLocal ? 'Artwork changed.' : 'Artwork saved.');
      await onChanged?.();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(artworkAssetUrl(apiBase, carId), {method: 'DELETE'});
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Artwork was not removed');
      setFile(null);
      setRights(false);
      setMessage('Artwork removed.');
      await onChanged?.();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="artwork-controls">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>Artwork…</button>
      {open ? (
        <form onSubmit={save}>
          <label>
            <input type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)} />
            {' '}I have the rights to use this image in my local GarageLedger.
          </label>
          <label>
            {hasLocal ? 'Change image' : 'Import image'}
            <input
              type="file"
              accept="image/webp,image/png,image/jpeg,.webp,.png,.jpg,.jpeg"
              onChange={(event) => setFile(event.target.files?.[0] || null)}
            />
          </label>
          <button type="submit" disabled={busy || !rights || !file}>{hasLocal ? 'Change artwork' : 'Import artwork'}</button>
          {hasLocal ? <button type="button" disabled={busy} onClick={remove}>Remove artwork</button> : null}
          {message ? <p role="alert">{message}</p> : null}
        </form>
      ) : null}
    </div>
  );
}

export function VehicleCard({car, resolution, selected, onToggleCompare, onEdit, registry, artworkApi, onArtworkChange}) {
  const source = sourceStatus(resolution);
  const config = configurationStatus(car);
  const name = car?.raw?.car || 'Vehicle';
  const carId = car?.raw?.carId;
  const hasLocal = Boolean(registry?.byCarId?.[carId]?.localOverride);
  return (
    <article className={selected ? 'vehicle-card is-selected' : 'vehicle-card'} data-car-id={carId || undefined}>
      <VehicleArtwork carId={carId} size="card" alt={name} registry={registry} />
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
      {artworkApi ? (
        <ArtworkControls carId={carId} apiBase={artworkApi} hasLocal={hasLocal} onChanged={onArtworkChange} />
      ) : null}
    </article>
  );
}
