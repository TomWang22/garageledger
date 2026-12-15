import React, {useState} from 'react';
import {
  MAX_ARTWORK_BYTES,
  artworkAssetUrl,
  canonicalCarId,
  ownerArtworkAssetUrl,
} from './artwork-import.js';
import {resolveBlueprintProgression} from './blueprint-progression.js';
import {CONFIRMATION_STATUSES, confirmationStatus, provenanceIncludes} from './confirmation-provenance.js';
import {resolveCardHeadline} from './collection-card-summary.js';
import {collectionSourceIsUnverified} from './collection-source-taxonomy.js';
import {evoActiveIndicator, evoRecordedInstalled} from './collection-evo.js';
import {resolveEvoGoldMaxDeltaPresentation} from './evo-gold-max-delta.js';
import {localAccountRequestInit} from './local-account.js';
import {StatDisplay} from './StatDisplay.jsx';
import {VehicleArtwork} from './VehicleArtwork.jsx';
import {VehicleIdentity} from './VehicleIdentity.jsx';
import {VehicleRankHeadline} from './VehicleRankHeadline.jsx';

function configurationStatus(car) {
  const status = confirmationStatus(car?.configurationConfirmation?.kind);
  switch (status.status) {
    case CONFIRMATION_STATUSES.PENDING:
      return {label: status.label, className: 'vehicle-config config-pending', title: status.title};
    case CONFIRMATION_STATUSES.OPERATOR:
      return {label: status.label, className: 'vehicle-config config-confirmed', title: status.title};
    case CONFIRMATION_STATUSES.UNCONFIRMED:
      return {label: status.label, className: 'vehicle-config config-unconfirmed', title: status.title};
    default: {
      const unknown = status.status;
      throw new Error('Unknown confirmation status: ' + unknown);
    }
  }
}

/** Candidate / tracker / saved-build / manual sources are unverified; Verified is not. */
function sourceStatus(resolution) {
  const provenance = typeof resolution?.provenance === 'string' ? resolution.provenance : '';
  const unverified = collectionSourceIsUnverified(resolution?.source)
    || provenanceIncludes(resolution?.provenance, 'unverified');
  return {
    label: resolution?.label || 'Unavailable',
    unverified,
    stale: Boolean(resolution?.staleTracker),
    disclosure: resolution?.disclosure || null,
    title: provenance || undefined,
  };
}

function assetUrl(apiBase, carId, mode) {
  return mode === 'owner' ? ownerArtworkAssetUrl(apiBase, carId) : artworkAssetUrl(apiBase, carId);
}

function ArtworkControls({carId, apiBase, mode = 'dev', csrfToken = null, hasLocal, onChanged}) {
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
      const headers = {
        'Content-Type': file.type || 'application/octet-stream',
        'X-Artwork-Rights': 'affirmed',
      };
      const init = mode === 'owner'
        ? localAccountRequestInit({method: 'PUT', headers, body: await file.arrayBuffer()}, csrfToken)
        : {method: 'PUT', headers, body: await file.arrayBuffer()};
      const response = await fetch(assetUrl(apiBase, carId, mode), init);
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
      const init = mode === 'owner'
        ? localAccountRequestInit({method: 'DELETE'}, csrfToken)
        : {method: 'DELETE'};
      const response = await fetch(assetUrl(apiBase, carId, mode), init);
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

export function VehicleCard({
  car,
  displayClass,
  blueprintSchedule,
  resolution,
  rankDisclosure,
  selected,
  onToggleCompare,
  onEdit,
  onDetails,
  registry,
  artworkApi,
  artworkMode = 'dev',
  artworkCsrf = null,
  onArtworkChange,
  reference = null,
  workspaceEndpointPref = null,
}) {
  const source = sourceStatus(resolution);
  const config = configurationStatus(car);
  const name = car?.raw?.car || 'Vehicle';
  const carId = car?.raw?.carId;
  const hasLocal = Boolean(registry?.byCarId?.[carId]?.localOverride);
  const activeConfig = evoActiveIndicator(car, {savedBuild: resolution?.savedBuild});
  const showConfigChip = config.className.includes('pending') || config.className.includes('unconfirmed');
  const comparison = car ? resolveEvoGoldMaxDeltaPresentation({car, resolution, garageRank: rankDisclosure}) : null;
  const headline = resolveCardHeadline({
    car,
    resolution,
    reference,
    garageRank: rankDisclosure,
    comparison,
    workspaceEndpointPref,
  });
  return (
    <article
      className={[
        'vehicle-card',
        selected ? 'is-selected' : null,
        activeConfig?.mode === 'evo' ? 'is-evo-tuned' : null,
      ].filter(Boolean).join(' ')}
      data-car-id={carId || undefined}
      data-resolution-source={resolution?.source || undefined}
      data-resolution-label={resolution?.label || undefined}
      data-completion-tone={headline.tone.tone}
      data-evo-mode={activeConfig?.mode || undefined}
    >
      <VehicleRankHeadline headline={headline} activeConfig={activeConfig} />
      <VehicleArtwork carId={carId} size="card" alt={name} registry={registry} />
      <VehicleIdentity car={car} displayClass={displayClass} progression={resolveBlueprintProgression(car, blueprintSchedule)} />
      <div className="vehicle-card-meta">
        {evoRecordedInstalled(car) ? (
          <span className="vehicle-evo" title="Imported EVO flag — not confirmed equipped tuning">
            Imported EVO flag
          </span>
        ) : null}
        {/* Rank lives only in the headline; StatDisplay omits its rank row on cards. */}
        {source.stale ? (
          <span
            className="vehicle-source-note"
            title={car?.displayCapture?.captured_at ? `Captured ${car.displayCapture.captured_at}` : 'Tracker capture is stale'}
          >
            Stale tracker
          </span>
        ) : null}
        {showConfigChip ? (
          <span className={config.className} title={config.title}>{config.label}</span>
        ) : null}
      </div>
      <StatDisplay
        resolution={resolution}
        garageRank={rankDisclosure}
        car={car}
        reference={reference}
        evoGoldMaxComparison={comparison}
        progress={headline.progress}
        showRank={false}
        showCompletion={false}
        compactProvenance={headline.progress.sharedProvenance !== headline.provenance}
      />
      <div className="vehicle-card-actions">
        <button type="button" aria-haspopup="dialog"
          title="Read-only performance details" onClick={() => onDetails?.(car)}>Details</button>
        <button type="button" aria-pressed={!!selected} disabled={car?.raw?.locked === true}
          title={car?.raw?.locked ? 'Compare is available for unlocked vehicles' : undefined}
          onClick={() => onToggleCompare?.(car)}>Compare</button>
        <button type="button" aria-haspopup={car?.raw?.locked ? undefined : 'dialog'}
          title={car?.raw?.locked ? 'Edit blueprint inventory' : 'Edit installed configuration'} onClick={() => onEdit?.(car)}>Edit</button>
      </div>
      {artworkApi ? (
        <ArtworkControls
          carId={carId}
          apiBase={artworkApi}
          mode={artworkMode}
          csrfToken={artworkCsrf}
          hasLocal={hasLocal}
          onChanged={onArtworkChange}
        />
      ) : null}
    </article>
  );
}
