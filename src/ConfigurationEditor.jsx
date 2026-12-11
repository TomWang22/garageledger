import React, {useCallback, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {ArtworkEditorPanel} from './ArtworkEditorPanel.jsx';
import {BlueprintInventoryEditor} from './BlueprintInventoryEditor.jsx';
import {confirmationStatus} from './confirmation-provenance.js';
import {COMPLETENESS, partsCompleteness} from './configuration-evidence.js';
import {
  PART_ATTRIBUTES,
  PART_KINDS,
  applyPlayerPreset,
  comparisonColumns,
  defaultWriteCandidate,
  draftFromCar,
  draftFromParts,
  maxStarsOf,
  playerPresetOptions,
  presetDraft,
  presetOptions,
  previewConfiguration,
  retargetDraftProfile,
  setDraftValue,
  validateDraft,
  writeCandidateAfterSave,
} from './configuration-editor.js';
import {CustomBuildPanel} from './CustomBuildPanels.jsx';
import {
  confirmCustomBuild,
  markFreshnessRequired,
  prefillObservationDraft,
} from './custom-build-observation.js';
import {
  ATTRIBUTE_LABELS,
  eipAttributeRows,
  eipOverall,
  observationTextFromDraft,
  parseObservationText,
  referenceTargets,
} from './custom-build-view.js';
import {progressionClass} from './garage-progression.js';
import {StatDisplay} from './StatDisplay.jsx';
import {statRows} from './stat-display.js';
import {isPersonalWorkspaceId} from './workspace-slot.js';

/** Legacy endpoint presets that stay reachable from Advanced configuration. */
const ADVANCED_PRESET_KINDS = ['selected_profile', 'no_eip'];
const EDITOR_TABS = {
  edit: 'Custom Build',
  advanced: 'Advanced configuration',
  inventory: 'Blueprint progression',
  artwork: 'Artwork',
};

function completenessLabel(completeness) {
  switch (completeness) {
    case COMPLETENESS.UNKNOWN:
      return 'Installed configuration unknown';
    case COMPLETENESS.PARTIAL:
      return 'Installed configuration partial';
    case COMPLETENESS.COMPLETE:
      return 'Installed configuration fully recorded';
    default: {
      const unknown = completeness;
      throw new Error('Unknown completeness: ' + unknown);
    }
  }
}

function planNote(plan) {
  switch (plan.outcome) {
    case 'exact':
      return 'Recorded parts equal a published endpoint. Not operator-verified in game.';
    case 'installed':
      return 'Calculated from known parts with validated effects.';
    case 'estimate':
      return `From the selected profile — does not describe your installed parts (${plan.installedBlockedReason || 'installed parts unknown'}).`;
    case 'unsupported':
      return `No honest performance numbers for this mix: ${plan.reason}. Parts can still be saved.`;
    case 'blocked':
      return `Calculation blocked: ${plan.reason}. Parts can still be saved.`;
    default: {
      const unknown = plan.outcome;
      throw new Error('Unknown plan outcome: ' + unknown);
    }
  }
}

function partText(value, limit) {
  if (limit === 0) return 'N/A';
  return value == null ? 'unknown' : String(value);
}

function profileText(profile) {
  return profile === 0 ? 'Stock' : `${profile}★`;
}

/**
 * Custom Build sheet opened from Collection Edit (primary editing experience).
 *
 * Two independent drafts: installed parts/profile and observed performance. Editing parts never
 * touches observed numbers. Cancel/Escape discards both. Saving goes through confirmCustomBuild:
 * "Save parts only" writes one parts revision (current goes stale); "Save parts + confirmed stats"
 * additionally records an operator draft observation after an explicit freshness attestation.
 */
export function ConfigurationEditor({
  car,
  state,
  catalog,
  workspaceId,
  onCommit,
  onClose,
  onManualStats,
  onAdvancedParts,
  artworkApi = null,
  artworkMode = 'dev',
  artworkCsrf = null,
  artworkRegistry = null,
  onArtworkChange = null,
}) {
  const dialogRef = useRef(null);
  const [draft, setDraft] = useState(() => draftFromCar(car));
  const [obs, setObs] = useState(() => prefillObservationDraft(car, {catalog}));
  const [obsText, setObsText] = useState(() => observationTextFromDraft(prefillObservationDraft(car, {catalog})));
  const [step, setStep] = useState('edit');
  const [writeChoice, setWriteChoice] = useState(null);
  const [message, setMessage] = useState('');

  const attach = useCallback((node) => {
    dialogRef.current = node;
    if (node && !node.open) node.showModal();
  }, []);

  const carId = car.raw.carId;
  const reference = catalog?.[carId];
  const maxStars = maxStarsOf(car, reference);
  const displayClass = progressionClass(car, catalog);
  const preview = useMemo(() => previewConfiguration(state, carId, draft, catalog), [state, carId, draft, catalog]);
  const {validation, diff, plan} = preview;
  const errors = Object.fromEntries(validation.errors.map((error) => [error.field, error.message]));
  const playerPresets = playerPresetOptions(car, reference, draft.profile);
  const hasPlayerPresets = playerPresets.some((option) => option.ok);
  const advancedPresets = presetOptions(car, reference, draft.profile).filter((option) => ADVANCED_PRESET_KINDS.includes(option.kind));
  const columns = comparisonColumns(car, catalog, draft.profile);
  const writeCandidate = !!plan?.writable && (writeChoice ?? defaultWriteCandidate(plan));
  const confirmation = confirmationStatus(car.configurationConfirmation?.kind);
  const profileChoices = Array.from({length: Math.max(0, Math.min(car.raw.star ?? 0, maxStars ?? car.raw.star ?? 0)) + 1}, (_, i) => i);
  const eipRows = eipAttributeRows(validation.limits, draft);
  const overall = eipOverall(eipRows);
  const parsedObs = useMemo(() => parseObservationText(obsText), [obsText]);
  const targets = useMemo(() => referenceTargets(car, reference), [car, reference]);
  const nonEpicErrors = validation.errors.filter((error) => !String(error.field).endsWith('.epic') && error.field !== 'profile');
  const canSaveParts = validation.ok && !!diff?.changed;
  const canSaveStats = validation.ok && obs.freshnessConfirmed === true && parsedObs.ok && parsedObs.hasValue;
  const saveStatsTitle = canSaveStats
    ? 'Records parts and a draft observation'
    : 'Enter at least one valid observed value and confirm it was freshly observed';

  function updateDraft(next) {
    const check = validateDraft(next, {car, reference});
    setDraft(next);
    setMessage('');
    // Observed numbers stay as typed; only the freshness flag follows a parts/profile change.
    setObs((current) => markFreshnessRequired(current, check.ok ? {parts: check.parts, profile: check.profile} : undefined));
  }

  function applyPreset(kind) {
    const base = {...car, parts: validation.ok ? validation.parts : car.parts};
    const result = applyPlayerPreset(kind, {car: base, reference, profile: draft.profile});
    if (result.ok) updateDraft(draftFromParts(result.draft.parts, result.draft.profile));
    else setMessage(result.reason);
  }

  function setEpicCount(attribute, value) {
    updateDraft(setDraftValue(draft, attribute, 'epic', String(value)));
  }

  function changeProfile(value) {
    const next = retargetDraftProfile({...draft, parts: null}, value, reference);
    updateDraft({profile: next.profile, values: next.values});
  }

  function cancel() {
    dialogRef.current?.close();
    onClose?.();
  }

  function leave(callback) {
    cancel();
    callback?.(car);
  }

  function save(mode) {
    try {
      const partsDraft = {parts: validation.parts, profile: validation.profile};
      const observationDraft = {...obs, ...parsedObs.values};
      const written = confirmCustomBuild({state, carId, partsDraft, observationDraft, mode});
      const result = writeCandidateAfterSave(written, carId, {catalog, writeCandidate});
      if (onCommit(result.state)) onClose?.();
    } catch (error) {
      setMessage(error.message);
    }
  }

  const nextRevision = (car.revision ?? 0) + 1;
  const buildTab = step === 'edit' || step === 'advanced';
  const mustReconfirm = obs.freshnessRequired && !obs.freshnessConfirmed;
  const partsOnlyStalesObservation = diff?.changed && !!car.current;
  const referenceProfile = (
    <label className="cb-profile">
      Selected reference profile
      <select value={draft.profile} onChange={(event) => changeProfile(Number(event.target.value))}>
        {profileChoices.map((value) => <option key={value} value={value}>{profileText(value)}</option>)}
      </select>
    </label>
  );

  const buildPanel = (
    <>
      <div className="cb-build-controls">
        <label>
          Apply build preset
          <select value="" disabled={!hasPlayerPresets} onChange={(event) => applyPreset(event.target.value)}>
            <option value="" disabled>Choose a preset…</option>
            {playerPresets.map((option) => (
              <option key={option.kind} value={option.kind} disabled={!option.ok}>
                {option.label}{option.ok ? '' : ` — ${option.reason}`}
              </option>
            ))}
          </select>
        </label>
        {step === 'edit' && referenceProfile}
      </div>
      {!hasPlayerPresets && <p className="muted cb-preset-note">
        Presets unavailable: {[...new Set(playerPresets.map((option) => option.reason))].join('; ')}.
      </p>}
      {nonEpicErrors.length ? (
        <p role="alert" className="config-error">
          Fix in Advanced configuration: {nonEpicErrors.map((error) => error.message).join('; ')}
        </p>
      ) : null}

      <CustomBuildPanel
        car={car}
        reference={reference}
        targets={targets}
        plan={plan}
        draft={draft}
        limits={validation.limits}
        parts={validation.ok ? validation.parts : null}
        rows={eipRows}
        overall={overall}
        partErrors={errors}
        onSetCount={setEpicCount}
        observation={{
          text: obsText,
          errors: parsedObs.errors,
          values: parsedObs.values,
          sourceLabel: obs.sourceLabel,
          freshnessConfirmed: obs.freshnessConfirmed === true,
          onChange: (key, value) => setObsText((current) => ({...current, [key]: value})),
          onFreshness: (checked) => setObs((current) => ({...current, freshnessConfirmed: checked})),
        }}
      >
        <section className="config-preview" aria-label="Calculated candidate (supported only)">
          <h3>Calculated (supported only)</h3>
          {plan ? (
            <>
              <div className="vehicle-card-meta">
                <span className="vehicle-source" data-evidence={plan.outcome}>{plan.label}</span>
                <span className="vehicle-source-note">Unverified</span>
              </div>
              <p className="muted config-plan-note">{planNote(plan)}</p>
              <StatDisplay resolution={{stats: plan.stats, manualRank: car.raw.manualRank ?? null}} />
            </>
          ) : <p className="muted">Fix the highlighted fields to preview.</p>}
        </section>
        <h4>Source comparisons</h4>
        <div className="compare-scroll">
          <table className="config-compare">
            <thead>
              <tr><th>Stat</th>{columns.map((column) => <th key={column.key} title={column.note}>{column.label}<small>{column.note}</small></th>)}</tr>
            </thead>
            <tbody>
              {statRows({stats: null}).map((row) => (
                <tr key={row.key}>
                  <th scope="row">{row.label}</th>
                  {columns.map((column) => (
                    <td key={column.key}>{statRows({stats: column.stats}).find((item) => item.key === row.key).display}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CustomBuildPanel>
    </>
  );

  const advancedPanel = step === 'advanced' && (
        <section className="cb-advanced" aria-label="Advanced configuration">
          <h3>Advanced configuration</h3>
          <div className="cb-build-controls">
            {referenceProfile}
            <p className="muted">{completenessLabel(partsCompleteness(car.parts))}</p>
          </div>
          <div className="config-presets" role="group" aria-label="Advanced presets">
            {advancedPresets.map((option) => (
              <button
                key={option.kind}
                type="button"
                disabled={!option.ok}
                title={option.reason || 'Fills the draft only — nothing is saved until you save'}
                onClick={() => {
                  const result = presetDraft(option.kind, {car, reference, profile: draft.profile});
                  if (result.ok) updateDraft(result.draft);
                  else setMessage(result.reason);
                }}
              >
                {option.label}
              </button>
            ))}
            <button type="button" onClick={() => updateDraft(draftFromCar(car))}>Revert to saved</button>
          </div>
          <div className="compare-scroll"><table className="config-parts">
            <thead>
              <tr><th>Attribute</th>{PART_KINDS.map((kind) => <th key={kind}>{kind}</th>)}</tr>
            </thead>
            <tbody>
              {PART_ATTRIBUTES.map((attribute) => (
                <tr key={attribute}>
                  <th scope="row">{ATTRIBUTE_LABELS[attribute]}</th>
                  {PART_KINDS.map((kind) => {
                    const limit = validation.limits[attribute][kind];
                    const field = `${attribute}.${kind}`;
                    const label = `${ATTRIBUTE_LABELS[attribute]} ${kind}`;
                    if (limit === 0) {
                      return <td key={kind}><span className="config-na" title="Catalog defines 0 slots at owned stars">N/A</span></td>;
                    }
                    return (
                      <td key={kind}>
                        <input
                          aria-label={label}
                          aria-invalid={errors[field] ? true : undefined}
                          inputMode="numeric"
                          placeholder="unknown"
                          value={draft.values[attribute][kind]}
                          onChange={(event) => updateDraft(setDraftValue(draft, attribute, kind, event.target.value))}
                        />
                        <small>{limit == null ? 'limit ?' : `/ ${limit}`}</small>
                        {errors[field] ? <small role="alert" className="config-error">{errors[field]}</small> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="muted">Blank = unknown. 0 = none installed. Limits are catalog slots at owned stars.</p>
          <div className="config-advanced">
            {onManualStats ? <button type="button" onClick={() => leave(onManualStats)}>Manual stats…</button> : null}
            {onAdvancedParts ? <button type="button" onClick={() => leave(onAdvancedParts)}>Parts tab…</button> : null}
          </div>
        </section>
  );

  const pendingChanges = buildTab && diff?.changed && (
        <details className="config-review">
          <summary>Review pending parts changes</summary>
          <div className="compare-scroll"><table className="config-diff">
            <thead><tr><th>Field</th><th>Saved</th><th>Draft</th></tr></thead>
            <tbody>
              {diff.profile.changed ? (
                <tr>
                  <th scope="row">Selected reference profile</th>
                  <td>{diff.profile.before == null ? 'unknown' : profileText(diff.profile.before)}</td>
                  <td>{profileText(draft.profile)}</td>
                </tr>
              ) : null}
              {diff.changedRows.map((row) => (
                <tr key={`${row.attribute}.${row.kind}`} data-change={row.change}>
                  <th scope="row">{ATTRIBUTE_LABELS[row.attribute]} {row.kind}</th>
                  <td>{partText(row.before, null)}</td>
                  <td>{partText(row.after, validation.limits[row.attribute][row.kind])}{validation.limits[row.attribute][row.kind] === 0 ? ' (0 recorded)' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="muted">
            “unknown” means not recorded; 0 means none installed. Saving records revision {car.revision} → {nextRevision}
            {workspaceId ? <> in workspace <code>{workspaceId}</code></> : null}.
            Nothing is marked verified and manual rank is kept.
            {isPersonalWorkspaceId(workspaceId) ? ' This is your personal garage.' : ''}
          </p>
        </details>
  );

  return createPortal(
    <dialog ref={attach} className="modal config-editor custom-build" aria-labelledby="config-editor-title" onClose={() => onClose?.()}>
      <div className="cb-editor-body" role="region" aria-label="Vehicle editor content" tabIndex={0}>
        <div className="refresh-dialog-head">
          <div>
            <small>{EDITOR_TABS[step].toUpperCase()}</small>
            <h2 id="config-editor-title">{car.raw.car}</h2>
            <p className="muted cb-subtitle">
              Custom Build · {car.raw.star ?? '?'}★ / {maxStars ?? '?'}★ · Class {displayClass}
            </p>
          </div>
          <button type="button" onClick={cancel}>Close</button>
        </div>
        <div className="tabs" role="group" aria-label="Vehicle editor">
          {Object.entries(EDITOR_TABS).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={step === id} onClick={() => setStep(id)}>{label}</button>
          ))}
        </div>
        <div hidden={step !== 'inventory'}>
          <BlueprintInventoryEditor cars={[car]} state={state} catalog={catalog} onCommit={onCommit} />
        </div>
        <div hidden={step !== 'artwork'}>
          <ArtworkEditorPanel
            carId={carId}
            carName={car.raw.car}
            apiBase={artworkApi}
            mode={artworkMode}
            csrfToken={artworkCsrf}
            registry={artworkRegistry}
            onChanged={onArtworkChange}
          />
        </div>
        {buildTab && errors.profile ? <p role="alert" className="config-error">{errors.profile}</p> : null}
        <div hidden={step !== 'edit'}>{buildPanel}</div>
        {advancedPanel}
        {pendingChanges}
      </div>
      {buildTab && <footer className="config-actions">
        {message ? <p role="alert" className="config-error">{message}</p> : null}
        <div className="cb-save-notes">
          <p className="muted" title={confirmation.title}>
            Confirmation: {confirmation.label}.
            {diff?.changed && car.configurationConfirmation?.kind ? ' The saved confirmation describes the previous parts.' : ''}
          </p>
          <p className="cb-stale" role="status" hidden={!mustReconfirm && !partsOnlyStalesObservation}>
            {mustReconfirm ? 'Reconfirm observed values in Custom Build before saving stats. ' : ''}
            {partsOnlyStalesObservation ? 'Saving parts only makes your saved observation stale.' : ''}
          </p>
        </div>
        <label className="config-write cb-candidate-choice">
          <input
            type="checkbox"
            checked={writeCandidate}
            disabled={!plan?.writable}
            onChange={(event) => setWriteChoice(event.target.checked)}
          />
          <span>
            Also write a fresh candidate
            {plan?.writable
              ? (plan.outcome === 'estimate' ? ' (unverified reference-profile estimate)' : ' (unverified)')
              : ' (not available for this draft)'}
          </span>
        </label>
        <div className="cb-save-buttons">
          <button type="button" onClick={cancel}>Cancel</button>
          <button
            type="button"
            disabled={!canSaveParts}
            title={canSaveParts ? 'Records installed parts only; observed numbers are not changed' : 'No valid parts changes to save'}
            onClick={() => save('parts_only')}
          >
            Save parts only
          </button>
          <button
            type="button"
            className="primary"
            disabled={!canSaveStats}
            title={saveStatsTitle}
            onClick={() => save('parts_and_stats')}
          >
            Save parts + confirmed stats
          </button>
        </div>
      </footer>}
    </dialog>,
    document.body,
  );
}
