import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  EXPORT_FORMATS,
  EXPORT_SCOPES,
  buildExportCsv,
  buildExportDocument,
  buildExportPrintHtml,
  buildExportVehicle,
  downloadBlob,
  openPrintReport,
  resolveExportState,
  selectExportCars,
  serializeExportJson,
} from './garage-export.js';

const SCOPE_LABELS = Object.freeze({
  roster: 'Entire roster',
  unlocked: 'Unlocked',
  filtered: 'Current filters',
  selection: 'Compare selection',
});

const EMPTY_COPY = Object.freeze({
  roster_empty: 'No active cars in the roster.',
  unlocked_empty: 'No unlocked cars.',
  filtered_empty: 'The current filters match no cars.',
  filtered_unavailable: 'Filtered cars are not available.',
  selection_empty: 'No cars are selected.',
});

const FORMAT_LABELS = Object.freeze({
  json: 'JSON',
  csv: 'CSV',
  print: 'Print / Save as PDF',
});

const SOURCE_LABELS = Object.freeze({
  working_copy: 'Working copy',
  durable: 'Durable PostgreSQL snapshot',
});

function stateCars(state) {
  return Array.isArray(state?.cars) ? state.cars : [];
}

function alignFiltered(cars, filteredCars) {
  if (!Array.isArray(filteredCars)) return null;
  const byId = new Map(cars.map((car) => [car?.raw?.carId, car]));
  return filteredCars.map((car) => byId.get(car?.raw?.carId)).filter(Boolean);
}

function filenameFor(format, exportedAt) {
  const stamp = exportedAt.slice(0, 10);
  switch (format) {
    case 'json': return `garageledger-export-${stamp}.json`;
    case 'csv': return `garageledger-export-${stamp}.csv`;
    case 'print': return `garageledger-export-${stamp}.html`;
    default: {
      const unknown = format;
      throw new Error('Unknown export format: ' + unknown);
    }
  }
}

function vehicleWord(count) {
  return count === 1 ? 'vehicle' : 'vehicles';
}

export function GarageExportDialog({
  open = false,
  cars = [],
  filteredCars = null,
  selectionIds = [],
  workingCopy = null,
  durableState = null,
  durableAvailable = false,
  durableRevision = null,
  workspaceDirty = false,
  catalog = {},
  estimateEnabled = false,
  workspaceEndpointPref = null,
  workspaceId = null,
  onClose,
}) {
  const dialogRef = useRef(null);
  const [format, setFormat] = useState('json');
  const [scope, setScope] = useState('roster');
  const [source, setSource] = useState(workspaceDirty ? '' : 'working_copy');
  const [includeExtended, setIncludeExtended] = useState(false);
  const [message, setMessage] = useState('');
  const durableStale = durableAvailable && durableRevision == null;
  const durableSelectable = durableAvailable && !durableStale;
  const previewState = source === 'durable' && durableSelectable ? durableState : (workingCopy ?? {cars});
  const previewCars = stateCars(previewState);
  const previewFiltered = alignFiltered(previewCars, filteredCars);
  const inactiveLockedCount = previewCars.filter((car) => car?.active !== true && car?.raw?.locked === true).length;

  const scopeChoices = useMemo(() => EXPORT_SCOPES.map((name) => {
    const picked = selectExportCars({
      scope: name,
      cars: previewCars,
      filteredCars: previewFiltered,
      selectionIds,
    });
    return {
      name,
      count: picked.cars.length,
      reason: picked.emptyReason ? EMPTY_COPY[picked.emptyReason] || picked.emptyReason : '',
    };
  }), [previewCars, previewFiltered, selectionIds]);

  const selected = scopeChoices.find((choice) => choice.name === scope) ?? scopeChoices[0];
  const count = selected?.count ?? 0;
  const sourceReady = source === 'working_copy' || (source === 'durable' && durableSelectable);

  useEffect(() => {
    const node = dialogRef.current;
    if (!node || !open) return undefined;
    if (typeof node.showModal === 'function' && !node.open) {
      try { node.showModal(); } catch { /* jsdom has no modal implementation */ }
    }
    function onCancel(event) {
      event.preventDefault();
      onClose?.();
    }
    node.addEventListener('cancel', onCancel);
    return () => node.removeEventListener('cancel', onCancel);
  }, [open, onClose]);

  if (!open) return null;

  function confirm() {
    if (!sourceReady || count === 0) return;
    const resolved = resolveExportState({
      source,
      workingCopy: workingCopy ?? {cars},
      durableState,
      durableAvailable: durableSelectable,
      durableRevision,
    });
    if (!resolved.ok) {
      setMessage(resolved.reason === 'durable_unavailable' ? 'No durable server snapshot is available in this session.' : 'That export source is not available.');
      return;
    }
    const exportCars = stateCars(resolved.state);
    const picked = selectExportCars({
      scope,
      cars: exportCars,
      filteredCars: alignFiltered(exportCars, filteredCars),
      selectionIds,
    });
    if (picked.emptyReason) {
      setMessage(EMPTY_COPY[picked.emptyReason] || picked.emptyReason);
      return;
    }
    const exportedAt = new Date().toISOString();
    const vehicles = picked.cars.map((car) => buildExportVehicle(car, catalog, {
      estimateEnabled,
      workspaceEndpointPref,
      includeExtended,
    }));
    const meta = {
      exported_at: exportedAt,
      scope,
      source: resolved.source,
      workspace_revision: resolved.source === 'durable' ? resolved.revision : (workspaceDirty ? null : durableRevision),
      workspace_id: workspaceId ?? null,
      include_extended: includeExtended,
      includeExtended,
      dirty: workspaceDirty,
    };
    const doc = buildExportDocument({vehicles, meta});
    const n = vehicles.length;
    switch (format) {
      case 'json': {
        const saved = downloadBlob(serializeExportJson(doc), filenameFor(format, exportedAt), 'application/json');
        setMessage(saved.ok
          ? `Downloaded JSON for ${n} ${vehicleWord(n)}.`
          : 'JSON download is unavailable in this environment.');
        return;
      }
      case 'csv': {
        const saved = downloadBlob(buildExportCsv(vehicles, {includeExtended}), filenameFor(format, exportedAt), 'text/csv');
        setMessage(saved.ok
          ? `Downloaded CSV for ${n} ${vehicleWord(n)}.`
          : 'CSV download is unavailable in this environment.');
        return;
      }
      case 'print': {
        const opened = openPrintReport(buildExportPrintHtml(vehicles, meta));
        if (!opened.ok) {
          setMessage(opened.reason === 'popup_blocked'
            ? 'The print window was blocked. Allow popups to Print / Save as PDF.'
            : 'The print report could not be opened.');
          return;
        }
        setMessage(`Opened print window for ${n} ${vehicleWord(n)}. Use the browser dialog to Save as PDF if desired — GarageLedger did not write a PDF file.`);
        return;
      }
      default: {
        const unknown = format;
        throw new Error('Unknown export format: ' + unknown);
      }
    }
  }

  return (
    <dialog ref={dialogRef} className="modal export-dialog" aria-labelledby="garage-export-title" onClose={() => onClose?.()}>
      <div className="export-dialog-head">
        <h2 id="garage-export-title">Export</h2>
        <button type="button" onClick={() => onClose?.()}>Close</button>
      </div>
      <p className="muted">Personal analysis export. This does not save the workspace or replace Backup JSON.</p>
      <fieldset>
        <legend>Format</legend>
        {EXPORT_FORMATS.map((name) => (
          <label key={name}>
            <input type="radio" name="export-format" value={name} aria-label={FORMAT_LABELS[name]} checked={format === name} onChange={() => setFormat(name)}/>
            {FORMAT_LABELS[name]}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Scope</legend>
        {scopeChoices.map((choice) => (
          <label key={choice.name}>
            <input
              type="radio"
              name="export-scope"
              value={choice.name}
              checked={scope === choice.name}
              disabled={!!choice.reason}
              onChange={() => setScope(choice.name)}
            />
            {SCOPE_LABELS[choice.name]} ({choice.count})
            {choice.reason ? <small>{choice.reason}</small> : null}
          </label>
        ))}
        {(scope === 'roster' || scope === 'unlocked') && inactiveLockedCount > 0 ? (
          <p className="muted">{inactiveLockedCount} locked (inactive) excluded — Entire roster and Unlocked export active cars only.</p>
        ) : null}
      </fieldset>
      <fieldset>
        <legend>Source</legend>
        <label>
          <input type="radio" name="export-source" value="working_copy" checked={source === 'working_copy'} onChange={() => setSource('working_copy')}/>
          Working copy
        </label>
        <label>
          <input
            type="radio"
            name="export-source"
            value="durable"
            checked={source === 'durable'}
            disabled={!durableSelectable}
            onChange={() => setSource('durable')}
          />
          Durable PostgreSQL snapshot
        </label>
        {!durableAvailable && <p>No durable server snapshot is available in this session.</p>}
        {durableStale && <p>The durable snapshot is stale and cannot be exported.</p>}
        {workspaceDirty && <p>This working copy has unsaved edits. Export does not save them.</p>}
      </fieldset>
      <label>
        <input type="checkbox" checked={includeExtended} onChange={(event) => setIncludeExtended(event.target.checked)}/>
        Include detailed speed and nitro
      </label>
      <div className="export-dialog-summary" data-export-summary="true">
        <p>Selected: {count} {vehicleWord(count)}</p>
        <p>Source: {sourceReady ? (SOURCE_LABELS[source] || source) : 'Choose a source'}</p>
        <p>Scope: {SCOPE_LABELS[scope] || scope}</p>
        <p>Detailed speed and nitro: {includeExtended ? 'On' : 'Off'}</p>
        <p>Performance categories: primary always; extended only when On; inactive Standard-extended references stay withheld.</p>
      </div>
      {message && <p role="status">{message}</p>}
      <button type="button" disabled={!sourceReady || count === 0} onClick={confirm}>Confirm export</button>
    </dialog>
  );
}
