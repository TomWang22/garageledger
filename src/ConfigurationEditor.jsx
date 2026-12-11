import React, {useCallback, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {BlueprintInventoryEditor} from './BlueprintInventoryEditor.jsx';
import {confirmationStatus} from './confirmation-provenance.js';
import {COMPLETENESS, partsCompleteness} from './configuration-evidence.js';
import {
  PART_ATTRIBUTES,
  PART_KINDS,
  comparisonColumns,
  confirmConfiguration,
  defaultWriteCandidate,
  draftFromCar,
  maxStarsOf,
  presetDraft,
  presetOptions,
  previewConfiguration,
  setDraftProfile,
  setDraftValue,
} from './configuration-editor.js';
import {StatDisplay} from './StatDisplay.jsx';
import {statRows} from './stat-display.js';
import {isPersonalWorkspaceId} from './workspace-slot.js';

const ATTRIBUTE_LABELS = {top_speed: 'Top speed', acceleration: 'Acceleration', handling: 'Handling', nitro: 'Nitro'};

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

function credits(value) {
  return value == null ? '—' : value.toLocaleString('en-US');
}

/**
 * Per-car Configuration editor opened from Collection Edit.
 * Edits a draft only; Cancel/Escape discards it. Review & confirm makes one parts write
 * (one revision bump) plus an optional single-car candidate write.
 */
export function ConfigurationEditor({car, state, catalog, workspaceId, onCommit, onClose, onManualStats, onAdvancedParts}) {
  const dialogRef = useRef(null);
  const [draft, setDraft] = useState(() => draftFromCar(car));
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
  const preview = useMemo(() => previewConfiguration(state, carId, draft, catalog), [state, carId, draft, catalog]);
  const {validation, diff, plan, remaining} = preview;
  const errors = Object.fromEntries(validation.errors.map((error) => [error.field, error.message]));
  const presets = presetOptions(car, reference, draft.profile);
  const columns = comparisonColumns(car, catalog, draft.profile);
  const writeCandidate = writeChoice ?? defaultWriteCandidate(plan);
  const confirmation = confirmationStatus(car.configurationConfirmation?.kind);
  const canReview = validation.ok && !!diff?.changed;
  const profileChoices = Array.from({length: Math.max(0, Math.min(car.raw.star ?? 0, maxStars ?? car.raw.star ?? 0)) + 1}, (_, i) => i);

  function updateDraft(next) {
    setDraft(next);
    setWriteChoice(null);
    setMessage('');
  }

  function applyPreset(kind) {
    const result = presetDraft(kind, {car, reference, profile: draft.profile});
    if (result.ok) updateDraft(result.draft);
    else setMessage(result.reason);
  }

  function cancel() {
    dialogRef.current?.close();
    onClose?.();
  }

  function leave(callback) {
    cancel();
    callback?.(car);
  }

  function confirm() {
    try {
      const result = confirmConfiguration(state, carId, draft, {catalog, writeCandidate});
      if (onCommit(result.state)) onClose?.();
    } catch (error) {
      setMessage(error.message);
    }
  }

  return createPortal(
    <dialog ref={attach} className="modal config-editor" aria-labelledby="config-editor-title" onClose={() => onClose?.()}>
      <div className="refresh-dialog-head">
        <div>
          <small>{step === 'inventory' ? 'BLUEPRINT PROGRESSION' : 'CONFIGURATION'}</small>
          <h2 id="config-editor-title">{car.raw.car}</h2>
        </div>
        <button type="button" onClick={cancel}>Close</button>
      </div>

      {step !== 'review' && (
        <div className="tabs" role="group" aria-label="Vehicle editor">
          <button type="button" aria-pressed={step === 'edit'} onClick={() => setStep('edit')}>Installed configuration</button>
          <button type="button" aria-pressed={step === 'inventory'} onClick={() => setStep('inventory')}>Blueprint progression</button>
        </div>
      )}
      <div hidden={step !== 'inventory'}>
        <BlueprintInventoryEditor cars={[car]} state={state} catalog={catalog} onCommit={onCommit} />
      </div>
      {step !== 'inventory' && <>
      <dl className="config-facts">
        <div><dt>Owned stars</dt><dd>{car.raw.star ?? '?'} / {maxStars ?? '?'}</dd></div>
        <div>
          <dt>Selected reference profile</dt>
          <dd>
            {step === 'edit' ? (
              <select
                aria-label="Selected reference profile"
                value={draft.profile}
                onChange={(event) => updateDraft(setDraftProfile(draft, Number(event.target.value)))}
              >
                {profileChoices.map((value) => (
                  <option key={value} value={value}>{value === 0 ? 'Stock' : `${value}★`}</option>
                ))}
              </select>
            ) : (draft.profile === 0 ? 'Stock' : `${draft.profile}★`)}
          </dd>
        </div>
        <div><dt>Saved parts</dt><dd>{completenessLabel(partsCompleteness(car.parts))}</dd></div>
        <div><dt>Confirmation</dt><dd title={confirmation.title}>{confirmation.label}</dd></div>
        <div><dt>Imported rank</dt><dd>{car.raw.manualRank ?? '—'}</dd></div>
      </dl>
      {errors.profile ? <p role="alert" className="config-error">{errors.profile}</p> : null}

      {step === 'edit' ? (
        <div className="config-editor-body">
          <section aria-label="Installed parts">
            <div className="config-presets" role="group" aria-label="Draft presets">
              {presets.map((option) => (
                <button
                  key={option.kind}
                  type="button"
                  disabled={!option.ok}
                  title={option.reason || 'Fills the draft only — nothing is saved until you confirm'}
                  onClick={() => applyPreset(option.kind)}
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
          </section>

          <section className="config-preview" aria-label="Draft performance preview">
            <h3>Draft performance preview</h3>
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
            <h3>Remaining to max</h3>
            {remaining ? (
              <dl className="config-facts config-remaining">
                <div><dt>Credits</dt><dd>{credits(remaining.credits)}</dd></div>
                <div>
                  <dt>Import parts</dt>
                  <dd>{remaining.parts ? `${remaining.parts.common} common · ${remaining.parts.rare} rare · ${remaining.parts.epic} epic` : '—'}</dd>
                </div>
              </dl>
            ) : null}
            {remaining && remaining.credits == null ? (
              <p className="muted">Known for {remaining.knownSlots}/{remaining.totalSlots} priced slots — remaining stays unknown until every count is entered.</p>
            ) : null}
          </section>
        </div>
      ) : (
        <ReviewStep car={car} diff={diff} plan={plan} limits={validation.limits} draft={draft} workspaceId={workspaceId} writeCandidate={writeCandidate} onWriteCandidate={setWriteChoice} />
      )}

      <section aria-label="Reference comparisons">
        <h3>Comparisons</h3>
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
      </section>

      {message ? <p role="alert" className="config-error">{message}</p> : null}
      <div className="toolbar config-actions">
        <div className="config-advanced">
          {onManualStats ? <button type="button" onClick={() => leave(onManualStats)}>Manual stats…</button> : null}
          {onAdvancedParts ? <button type="button" onClick={() => leave(onAdvancedParts)}>Parts tab…</button> : null}
        </div>
        <div className="config-advanced">
          <button type="button" onClick={cancel}>Cancel</button>
          {step === 'edit' ? (
            <button type="button" className="primary" disabled={!canReview} title={canReview ? undefined : 'No valid changes to review'} onClick={() => setStep('review')}>
              Review &amp; confirm
            </button>
          ) : (
            <>
              <button type="button" onClick={() => setStep('edit')}>Back</button>
              <button type="button" className="primary" onClick={confirm}>Confirm &amp; record</button>
            </>
          )}
        </div>
      </div>
      </>}
    </dialog>,
    document.body,
  );
}

function ReviewStep({car, diff, plan, limits, draft, workspaceId, writeCandidate, onWriteCandidate}) {
  const nextRevision = (car.revision ?? 0) + 1;
  return (
    <section className="config-review" aria-label="Review changes">
      <h3>Changes</h3>
      <table className="config-diff">
        <thead><tr><th>Field</th><th>Saved</th><th>Draft</th></tr></thead>
        <tbody>
          {diff.profile.changed ? (
            <tr>
              <th scope="row">Selected reference profile</th>
              <td>{diff.profile.before == null ? 'unknown' : diff.profile.before === 0 ? 'Stock' : `${diff.profile.before}★`}</td>
              <td>{draft.profile === 0 ? 'Stock' : `${draft.profile}★`}</td>
            </tr>
          ) : null}
          {diff.changedRows.map((row) => (
            <tr key={`${row.attribute}.${row.kind}`} data-change={row.change}>
              <th scope="row">{ATTRIBUTE_LABELS[row.attribute]} {row.kind}</th>
              <td>{partText(row.before, null)}</td>
              <td>{partText(row.after, limits[row.attribute][row.kind])}{limits[row.attribute][row.kind] === 0 ? ' (0 recorded)' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">“unknown” means not recorded; 0 means none installed.</p>
      <h3>Candidate after save</h3>
      <div className="vehicle-card-meta">
        <span className="vehicle-source" data-evidence={plan.outcome}>{plan.label}</span>
        <span className="vehicle-source-note">Unverified</span>
      </div>
      <p className="muted config-plan-note">{planNote(plan)}</p>
      <label className="config-write">
        <input
          type="checkbox"
          checked={writeCandidate && plan.writable}
          disabled={!plan.writable}
          onChange={(event) => onWriteCandidate(event.target.checked)}
        />{' '}
        Also write a fresh candidate for revision {nextRevision}
        {plan.outcome === 'estimate' ? ' (Reference-profile estimate)' : ''}
      </label>
      <p className="muted">
        Records revision {car.revision} → {nextRevision} in this browser workspace
        {workspaceId ? <> <code>{workspaceId}</code></> : null}. Current stats become stale and the existing candidate is
        no longer current. Nothing is marked verified, manual rank is kept, and PostgreSQL is only updated when you save there.
        {isPersonalWorkspaceId(workspaceId) ? ' This is your personal garage.' : ''}
        {car.configurationConfirmation?.kind ? ' The existing confirmation record is left unchanged and describes the previous parts.' : ''}
      </p>
    </section>
  );
}
