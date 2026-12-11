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
import {CostPanel, EipPanel, PerformancePanel, ReferenceDetails} from './CustomBuildPanels.jsx';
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
import {StatDisplay} from './StatDisplay.jsx';
import {statRows} from './stat-display.js';
import {isPersonalWorkspaceId} from './workspace-slot.js';

/** Legacy endpoint presets that stay reachable from Advanced configuration. */
const ADVANCED_PRESET_KINDS = ['selected_profile', 'no_eip'];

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
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [writeChoice, setWriteChoice] = useState(null);
  const [message, setMessage] = useState('');

  const attach = useCallback((node) => {
    dialogRef.current = node;
    if (node && !node.open) node.showModal();
  }, []);

  const carId = car.raw.carId;
  const reference = catalog?.[carId];
  const ownedStars = Number.isInteger(car.raw.star) ? car.raw.star : null;
  const maxStars = maxStarsOf(car, reference);
  const preview = useMemo(() => previewConfiguration(state, carId, draft, catalog), [state, carId, draft, catalog]);
  const {validation, diff, plan} = preview;
  const errors = Object.fromEntries(validation.errors.map((error) => [error.field, error.message]));
  const playerPresets = playerPresetOptions(car, reference, draft.profile);
  const advancedPresets = presetOptions(car, reference, draft.profile).filter((option) => ADVANCED_PRESET_KINDS.includes(option.kind));
  const columns = comparisonColumns(car, catalog, draft.profile);
  const writeCandidate = writeChoice ?? defaultWriteCandidate(plan);
  const confirmation = confirmationStatus(car.configurationConfirmation?.kind);
  const profileChoices = Array.from({length: Math.max(0, Math.min(car.raw.star ?? 0, maxStars ?? car.raw.star ?? 0)) + 1}, (_, i) => i);
  const eipRows = eipAttributeRows(validation.limits, draft);
  const overall = eipOverall(eipRows);
  const parsedObs = useMemo(() => parseObservationText(obsText), [obsText]);
  const targets = useMemo(() => referenceTargets(car, reference), [car, reference]);
  const calculated = plan && (plan.outcome === 'exact' || plan.outcome === 'installed') ? plan.stats : {};
  const nonEpicErrors = validation.errors.filter((error) => !String(error.field).endsWith('.epic') && error.field !== 'profile');
  const canSaveParts = validation.ok && !!diff?.changed;
  const canSaveStats = validation.ok && obs.freshnessConfirmed === true && parsedObs.ok && parsedObs.hasValue;
  const saveStatsTitle = canSaveStats
    ? 'Records parts and a draft observation'
    : 'Enter at least one valid observed value and confirm it was freshly observed';

  function updateDraft(next) {
    const check = validateDraft(next, {car, reference});
    setDraft(next);
    setWriteChoice(null);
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

  const editorLabel = step === 'inventory'
    ? 'BLUEPRINT PROGRESSION'
    : step === 'artwork'
      ? 'ARTWORK'
      : 'CUSTOM BUILD';

  return createPortal(
    <dialog ref={attach} className="modal config-editor custom-build" aria-labelledby="config-editor-title" onClose={() => onClose?.()}>
      <div className="refresh-dialog-head">
        <div>
          <small>{editorLabel}</small>
          <h2 id="config-editor-title">{car.raw.car}</h2>
          <p className="muted cb-subtitle">
            Custom Build · {car.raw.star ?? '?'}★ / {maxStars ?? '?'}★ · Class {car.class ?? '?'}
          </p>
        </div>
        <button type="button" onClick={cancel}>Close</button>
      </div>

      <div className="tabs" role="group" aria-label="Vehicle editor">
        <button type="button" aria-pressed={step === 'edit'} onClick={() => setStep('edit')}>Custom Build</button>
        <button type="button" aria-pressed={step === 'artwork'} onClick={() => setStep('artwork')}>Artwork</button>
        <button type="button" aria-pressed={step === 'inventory'} onClick={() => setStep('inventory')}>Blueprint progression</button>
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
      {step === 'edit' && <>
      <dl className="config-facts">
        <div><dt>Owned stars</dt><dd>{car.raw.star ?? '?'} / {maxStars ?? '?'}</dd></div>
        <div>
          <dt>Selected reference profile</dt>
          <dd>
            <select
              aria-label="Selected reference profile"
              value={draft.profile}
              onChange={(event) => changeProfile(Number(event.target.value))}
            >
              {profileChoices.map((value) => (
                <option key={value} value={value}>{profileText(value)}</option>
              ))}
            </select>
          </dd>
        </div>
        <div><dt>Saved parts</dt><dd>{completenessLabel(partsCompleteness(car.parts))}</dd></div>
        <div><dt>Confirmation</dt><dd title={confirmation.title}>{confirmation.label}</dd></div>
        <div><dt>Imported rank</dt><dd>{car.raw.manualRank ?? '—'}</dd></div>
      </dl>
      {errors.profile ? <p role="alert" className="config-error">{errors.profile}</p> : null}

      <div className="config-editor-body cb-body">
        <div className="cb-column">
          <div className="config-presets" role="group" aria-label="Player presets">
            {playerPresets.map((option) => (
              <button
                key={option.kind}
                type="button"
                data-preset={option.kind}
                disabled={!option.ok}
                title={option.reason || 'Fills the draft only — nothing is saved until you save'}
                onClick={() => applyPreset(option.kind)}
              >
                {option.label}
              </button>
            ))}
            <button
              type="button"
              className="cb-advanced-toggle"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen(!advancedOpen)}
            >
              Advanced configuration
            </button>
          </div>
          {playerPresets.some((option) => !option.ok) ? (
            <ul className="muted cb-preset-reasons">
              {playerPresets.filter((option) => !option.ok).map((option) => <li key={option.kind}>{option.label}: {option.reason}</li>)}
            </ul>
          ) : null}
          <EipPanel rows={eipRows} overall={overall} ownedStars={ownedStars} errors={errors} onSetCount={setEpicCount} />
          {!advancedOpen && nonEpicErrors.length ? (
            <p role="alert" className="config-error">
              Fix in Advanced configuration: {nonEpicErrors.map((error) => error.message).join('; ')}
            </p>
          ) : null}
        </div>

        <div className="cb-column">
          <PerformancePanel
            text={obsText}
            errors={parsedObs.errors}
            sourceLabel={obs.sourceLabel}
            freshnessRequired={obs.freshnessRequired}
            freshnessConfirmed={obs.freshnessConfirmed === true}
            calculated={calculated}
            onChange={(key, value) => setObsText((current) => ({...current, [key]: value}))}
            onFreshness={(checked) => setObs((current) => ({...current, freshnessConfirmed: checked}))}
          />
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
                <label className="config-write">
                  <input
                    type="checkbox"
                    checked={writeCandidate && plan.writable}
                    disabled={!plan.writable}
                    onChange={(event) => setWriteChoice(event.target.checked)}
                  />{' '}
                  Also write a fresh candidate for revision {nextRevision}
                  {plan.outcome === 'estimate' ? ' (Reference-profile estimate)' : ''}
                </label>
              </>
            ) : <p className="muted">Fix the highlighted fields to preview.</p>}
          </section>
        </div>
      </div>

      {advancedOpen ? (
        <section className="cb-advanced" aria-label="Advanced configuration">
          <h3>Advanced configuration</h3>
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
          <table className="config-parts">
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
          </table>
          <p className="muted">Blank = unknown. 0 = none installed. Limits are catalog slots at owned stars.</p>
          <button type="button" onClick={() => setAdvancedOpen(false)}>Hide advanced</button>
        </section>
      ) : null}

      {diff?.changed ? (
        <section className="config-review" aria-label="Pending changes">
          <h3>Pending parts changes</h3>
          <table className="config-diff">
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
          </table>
          <p className="muted">
            “unknown” means not recorded; 0 means none installed. Saving records revision {car.revision} → {nextRevision}
            {workspaceId ? <> in workspace <code>{workspaceId}</code></> : null}; any current observation becomes stale.
            Nothing is marked verified and manual rank is kept.
            {isPersonalWorkspaceId(workspaceId) ? ' This is your personal garage.' : ''}
            {car.configurationConfirmation?.kind ? ' The existing confirmation record is left unchanged and describes the previous parts.' : ''}
          </p>
        </section>
      ) : null}

      <ReferenceDetails
        car={car}
        reference={reference}
        targets={targets}
        observed={parsedObs.values}
        plan={plan}
        draft={draft}
        limits={validation.limits}
      >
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
      </ReferenceDetails>

      <CostPanel parts={validation.ok ? validation.parts : null} reference={reference} ownedStars={ownedStars} />

      {message ? <p role="alert" className="config-error">{message}</p> : null}
      <div className="toolbar config-actions">
        <div className="config-advanced">
          {onManualStats ? <button type="button" onClick={() => leave(onManualStats)}>Manual stats…</button> : null}
          {onAdvancedParts ? <button type="button" onClick={() => leave(onAdvancedParts)}>Parts tab…</button> : null}
        </div>
        <div className="config-advanced">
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
      </div>
      </>}
    </dialog>,
    document.body,
  );
}
