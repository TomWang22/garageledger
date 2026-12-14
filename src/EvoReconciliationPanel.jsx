import React, {useEffect, useMemo, useState} from 'react';
import {EVO_SOURCE_CATEGORIES} from './evo-reference.js';
import {EVO_UNLOCK_STATES, isStockSelection, ownershipState, setUnlock} from './evo-configuration.js';
import {
  equipEvoComponent,
  evoDraftChanged,
  evoIncomplete,
  selectEvoProvider,
  setEvoActiveMode,
  setEvoOwnership,
} from './evo-editor.js';
import {
  confirmEvoGoldMaxReconciliation,
  evoReconciliationDraft,
  evoReconciliationStatusLabel,
  evoReconciliationStepText,
  planEvoReconciliation,
  recordEvoConfiguration,
} from './evo-reconciliation.js';
import {getEvoVehicleRow} from './evo-reference-index.js';
import {evoReasonLabel} from './evo-reasons.js';
import {formatRank} from './asphalt-format.js';

const CATEGORY_LABELS = Object.freeze({
  engine: 'Engine',
  drivetrain: 'Transmission / drivetrain',
  nitroSys: 'Nitro system',
  nitroGainSys: 'Nitro gain system',
  specialPack: 'Special pack',
});

const PROVIDER_LABELS = Object.freeze({asec: 'ASEC', a9garage: 'A9Garage'});

function referenceText(row) {
  if (row.reference.gated) return 'Policy gated';
  if (!row.reference.providers.asec && !row.reference.providers.a9garage) return 'Not loaded';
  return row.reference.usable_providers.map((provider) => PROVIDER_LABELS[provider]).join(' · ') || 'Unavailable';
}

function goldMaxText(row) {
  if (row.goldMax.recorded) return 'Recorded';
  if (row.goldMax.confirmable) return 'Ready to confirm';
  return evoReasonLabel(row.goldMax.reason);
}

function componentsText(row) {
  const {recorded, total, stock, non_stock: nonStock} = row.equipped;
  if (!recorded) return `0/${total} recorded`;
  return `${recorded}/${total} recorded · ${stock} stock · ${nonStock} upgraded`;
}

function tunedText(row) {
  if (row.tuned.calculable) return `Rank ${formatRank(row.tuned.rank)}`;
  if (row.activeMode === 'standard') return 'Standard active';
  if (row.activeMode === 'evo') return evoReasonLabel(row.tuned.reason);
  return 'Mode not recorded';
}

function EvoComponentRows({draft, bundle, onChange}) {
  if (!bundle) {
    return <p className="muted">Choose a provider to record components.</p>;
  }
  return (
    <div className="scroll">
      <table>
        <thead><tr><th>Category</th><th>Equipped</th><th>Ownership</th></tr></thead>
        <tbody>
          {EVO_SOURCE_CATEGORIES.map((category) => {
            const parts = bundle.parts?.[category] ?? [];
            const stock = parts.find((part) => part.stock);
            const selected = draft.equipped?.[category] ?? null;
            const label = CATEGORY_LABELS[category];
            return (
              <tr key={category} data-category={category}>
                <td>{label}</td>
                <td>
                  <select
                    aria-label={`Reconcile ${label} equipped`}
                    value={selected ?? ''}
                    onChange={(event) => onChange(equipEvoComponent(draft, category, event.target.value || null))}
                  >
                    <option value="">Not recorded</option>
                    {parts.map((part) => (
                      <option key={part.id} value={part.id}>{part.name || part.id}{part.stock ? ' · stock' : ''}</option>
                    ))}
                  </select>
                  {selected && stock ? (
                    <small className="muted">{isStockSelection(selected, stock.id) ? ' Stock recorded' : ' Upgrade recorded'}</small>
                  ) : null}
                </td>
                <td>
                  <select
                    aria-label={`Reconcile ${label} ownership`}
                    disabled={!selected}
                    value={selected ? ownershipState(draft, category, selected) : 'unknown'}
                    onChange={(event) => onChange(setEvoOwnership(draft, category, selected, event.target.value))}
                  >
                    <option value="unknown">Unknown</option>
                    <option value="owned">Owned</option>
                    <option value="unowned">Unowned</option>
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EvoReconciliationFocus({row, catalog, lookup, state, onApply, onReviewEvo, onDone, onDirty}) {
  const [draft, setDraft] = useState(() => evoReconciliationDraft(row.car, catalog, {lookup}));
  const [saved] = useState(() => evoReconciliationDraft(row.car, catalog, {lookup}));
  const [message, setMessage] = useState('');
  const vehicleRow = lookup(row.carId);
  const provider = draft.reference_selection?.provider ?? null;
  const bundle = provider && !vehicleRow?.unavailable?.[provider] ? vehicleRow?.bundles?.[provider] ?? null : null;
  const changed = evoDraftChanged(saved, draft);
  const dirty = changed || !row.cohort.saved_configuration;
  useEffect(() => {
    onDirty(changed);
    return () => onDirty(false);
  }, [changed, onDirty]);

  function chooseProvider(next) {
    const result = selectEvoProvider(draft, {
      carId: row.carId,
      provider: next,
      bundles: vehicleRow?.bundles,
      compatibility: vehicleRow?.compatibility,
    });
    if (result.ok) {
      setDraft(result.draft);
      setMessage('');
    } else {
      setMessage(evoReasonLabel(result.reason));
    }
  }

  function record() {
    try {
      const result = recordEvoConfiguration(state, row.carId, draft);
      if (!result.changed) {
        setMessage('Nothing changed — no configuration was recorded.');
        return;
      }
      onApply(result.state);
      onDone();
    } catch (error) {
      setMessage(error.message);
    }
  }

  return (
    <article className="evo-reconcile-focus" aria-label={`Reconcile EVO ${row.name}`} data-car-id={row.carId}>
      <h4>{row.name}</h4>
      <p className="muted">
        Record only what you see in game. Imported EVO flags and rank headlines are never read as components.
        {row.importedRank != null ? ` Imported rank ${formatRank(row.importedRank)} stays a historical headline.` : ''}
      </p>
      <div className="toolbar">
        <label>
          EVO unlock
          <select aria-label="Reconcile EVO unlock" value={draft.unlock} onChange={(event) => setDraft(setUnlock(draft, event.target.value))}>
            {EVO_UNLOCK_STATES.map((value) => <option key={value} value={value}>{value === 'unknown' ? 'Unknown' : value === 'locked' ? 'Locked' : 'Unlocked'}</option>)}
          </select>
        </label>
        <div className="cb-mode-row" role="radiogroup" aria-label="Reconcile active configuration">
          {['standard', 'evo'].map((value) => (
            <label key={value} className="cb-chip">
              <input
                type="radio"
                name={`evo-reconcile-mode-${row.carId}`}
                checked={draft.active_mode === value}
                onChange={() => setDraft(setEvoActiveMode(draft, value))}
              />
              <span>{value === 'standard' ? 'Standard' : 'EVO Tuned'}</span>
            </label>
          ))}
        </div>
        <div className="cb-mode-row" role="radiogroup" aria-label="Reconcile EVO provider">
          {['asec', 'a9garage'].map((value) => (
            <label key={value} className="cb-chip">
              <input
                type="radio"
                name={`evo-reconcile-provider-${row.carId}`}
                checked={provider === value}
                disabled={!row.reference.usable_providers.includes(value)}
                onChange={() => chooseProvider(value)}
              />
              <span>{PROVIDER_LABELS[value]}{row.reference.usable_providers.includes(value) ? '' : ' · unavailable'}</span>
            </label>
          ))}
        </div>
      </div>
      <EvoComponentRows draft={draft} bundle={bundle} onChange={setDraft} />
      {draft.active_mode === 'evo' && evoIncomplete(draft) ? (
        <p role="status" className="config-warn">EVO Tuned is incomplete — the tuned rank stays withheld until every component is recorded.</p>
      ) : null}
      {!row.goldMax.recorded ? (
        <p role="status" className="config-warn">Gold-max standard upgrades are not recorded — confirm them above; the tuned rank stays withheld until then.</p>
      ) : null}
      <div className="toolbar">
        <button type="button" className="primary" disabled={!dirty} onClick={record}>Record in working copy</button>
        <button type="button" disabled={!changed} onClick={() => { setDraft(saved); setMessage(''); }}>Discard draft</button>
        {onReviewEvo ? <button type="button" onClick={() => onReviewEvo(row.car)}>Open in Custom Build</button> : null}
      </div>
      <p className="muted">Recording updates the browser working copy only. Use Save changes for a durable PostgreSQL write, or Save to PostgreSQL from Settings.</p>
      {message ? <p role="status">{message}</p> : null}
    </article>
  );
}

export function EvoReconciliationPanel({state, cars, catalog, onApply, onReviewEvo = null, lookup = getEvoVehicleRow}) {
  const plan = useMemo(() => planEvoReconciliation(cars, catalog, {lookup}), [cars, catalog, lookup]);
  const [showResolved, setShowResolved] = useState(false);
  const [goldSelection, setGoldSelection] = useState(() => new Set());
  const [focusId, setFocusId] = useState('');
  const [focusDirty, setFocusDirty] = useState(false);
  const rows = plan.rows.filter((row) => showResolved || row.tier !== 'resolved');
  const confirmable = plan.rows.filter((row) => row.goldMax.confirmable);
  const selectedGold = [...goldSelection].filter((id) => confirmable.some((row) => row.carId === id));
  const focus = plan.rows.find((row) => row.carId === focusId) ?? null;
  const {summary} = plan;

  function toggleGold(id) {
    setGoldSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function confirmGold() {
    if (!selectedGold.length) return;
    const names = selectedGold.map((id) => plan.rows.find((row) => row.carId === id)?.name ?? id).join(', ');
    if (!confirm(
      `Confirm gold-max standard upgrades for ${selectedGold.length} EVO vehicle(s)?\n\n`
      + 'You confirm every applicable standard stage and import part is installed at gold-max. '
      + 'The EVO flag and imported rank do not authorize this. EVO components are not changed.\n\n'
      + names,
    )) return;
    const result = confirmEvoGoldMaxReconciliation(state, selectedGold, catalog);
    if (result.confirmed.length) onApply(result.state);
    setGoldSelection(new Set());
    alert([
      `Confirmed ${result.confirmed.length}`,
      result.idempotent.length ? `idempotent ${result.idempotent.length}` : null,
      result.rejected.length ? `rejected ${result.rejected.length}: ${result.rejected.map((r) => r.reasons.join(',')).join('; ')}` : null,
    ].filter(Boolean).join(' · '));
  }

  function chooseFocus(id) {
    if (focusDirty && !confirm('Discard the unrecorded EVO draft?')) return;
    setFocusId((current) => (current === id ? '' : id));
  }

  return (
    <section className="evo-reconcile" aria-label="EVO reconciliation">
      <h3>EVO configuration reconciliation</h3>
      <p className="muted">
        Vehicles with a usable EVO reference come first. Gold-max standard upgrades and EVO components are recorded
        separately and only by you — nothing is inferred from imported flags or ranks, nothing is installed automatically.
        Not recorded is not stock, and unknown ownership is not unowned.
      </p>
      <dl className="kpis evo-reconcile-kpis" aria-label="EVO reconciliation summary">
        <div data-evo-reconcile="cohort"><dt>EVO cohort</dt><dd>{summary.cohort}</dd></div>
        <div data-evo-reconcile="usable"><dt>Usable reference</dt><dd>{summary.eligibility.usable_reference}</dd></div>
        <div data-evo-reconcile="gold"><dt>Gold-max recorded</dt><dd>{summary.gold_max.recorded}</dd></div>
        <div data-evo-reconcile="equipped"><dt>Components complete</dt><dd>{summary.equipped.complete}</dd></div>
        <div data-evo-reconcile="calculable"><dt>EVO Tuned calculable</dt><dd>{summary.calculable_tuned}</dd></div>
        <div data-evo-reconcile="unresolved"><dt>Unresolved</dt><dd>{summary.unresolved}</dd></div>
      </dl>
      <div className="toolbar">
        <label>
          <input type="checkbox" checked={showResolved} onChange={(event) => setShowResolved(event.target.checked)} />
          {' '}Show resolved
        </label>
        <button type="button" className="primary" disabled={!selectedGold.length} onClick={confirmGold}>
          Confirm gold-max for selected ({selectedGold.length})
        </button>
      </div>
      {rows.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Gold-max</th><th>Vehicle</th><th>Reference</th><th>Gold-max status</th><th>Provider</th>
                <th>Components</th><th>Ownership</th><th>Tuned</th><th>Next step</th><th>Review</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.carId} data-car-id={row.carId} data-evo-status={row.status} data-evo-tier={row.tier}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select EVO gold-max ${row.name}`}
                      disabled={!row.goldMax.confirmable}
                      checked={goldSelection.has(row.carId)}
                      onChange={() => toggleGold(row.carId)}
                    />
                  </td>
                  <td>{row.name}<br /><small className="muted">{evoReconciliationStatusLabel(row.status)}</small></td>
                  <td>{referenceText(row)}</td>
                  <td title={row.goldMax.eligibility_reasons.join(', ')}>{goldMaxText(row)}</td>
                  <td>{row.provider ? PROVIDER_LABELS[row.provider] : '—'}</td>
                  <td>{componentsText(row)}</td>
                  <td>{row.ownership.owned} owned · {row.ownership.unowned} unowned · {row.ownership.unknown} unknown</td>
                  <td>{tunedText(row)}</td>
                  <td data-next-step={row.next ?? ''}>{row.next ? evoReconciliationStepText(row.next) : '—'}</td>
                  <td>
                    <button type="button" aria-label={`Reconcile ${row.name}`} onClick={() => chooseFocus(row.carId)}>
                      {focusId === row.carId ? 'Close' : 'Reconcile'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-state">No EVO vehicles need reconciliation.</p>
      )}
      {focus ? (
        <EvoReconciliationFocus
          key={`${focus.carId}:${focus.car.revision ?? 0}`}
          row={focus}
          catalog={catalog}
          lookup={lookup}
          state={state}
          onApply={onApply}
          onReviewEvo={onReviewEvo}
          onDone={() => setFocusId('')}
          onDirty={setFocusDirty}
        />
      ) : null}
    </section>
  );
}
