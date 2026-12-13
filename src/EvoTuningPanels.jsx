import React from 'react';
import {
  EVO_SOURCE_CATEGORIES,
  getA9OnlyReferencePolicy,
} from './evo-reference.js';
import {
  isStockSelection,
  isUnknownSelection,
  ownershipState,
} from './evo-configuration.js';
import {isCompatibleGoldMaxStandard} from './evo-evaluate.js';
import {maxPartsFromReference} from './gold-max-config.js';
import {formatRank} from './asphalt-format.js';

const CATEGORY_LABELS = Object.freeze({
  engine: 'Engine',
  drivetrain: 'Transmission / drivetrain',
  nitroSys: 'Nitro system',
  nitroGainSys: 'Nitro gain system',
  specialPack: 'Special pack',
});

function deltaClass(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value === 0) return 'evo-delta-neutral';
  return value > 0 ? 'evo-delta-buff' : 'evo-delta-debuff';
}

function formatSigned(value, digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const body = Number.isInteger(value) ? String(value) : value.toFixed(digits);
  return value > 0 ? `+${body}` : body;
}

function primaryEffectsList(effects = {}) {
  const keys = ['weight', 'rank', 'topSpeed.ground', 'accel.ground', 'handling.main', 'nitro.basic'];
  return keys
    .filter((key) => typeof effects[key] === 'number')
    .map((key) => `${key}: ${formatSigned(effects[key])}`);
}

export function ActiveConfigurationSection({
  mode,
  onChange,
  catalogCapable,
  historicalRawEvo,
  unlock,
  goldMaxOk,
  incomplete,
  gatedA9Only,
}) {
  return (
    <section className="cb-evo-active" aria-label="Active configuration">
      <h3>Active configuration</h3>
      <p className="muted">
        Independent of Calculated / Imported / Manual. Catalog-capable: {catalogCapable ? 'yes' : 'no'}
        {historicalRawEvo ? ' · historical EVO flag' : ''}
        {unlock && unlock !== 'unknown' ? ` · unlock ${unlock}` : ''}
        {gatedA9Only ? ' · A9-only eligibility gated' : ''}
      </p>
      <div className="cb-mode-row" role="radiogroup" aria-label="Standard or EVO Tuned">
        {['standard', 'evo'].map((value) => (
          <label key={value} className="cb-chip">
            <input
              type="radio"
              name="evo-active-mode"
              value={value}
              checked={mode === value}
              onChange={() => onChange(value)}
            />
            <span>{value === 'standard' ? 'Standard' : 'EVO Tuned'}</span>
          </label>
        ))}
      </div>
      {!goldMaxOk && mode === 'evo' ? (
        <p role="status" className="config-warn">
          Compatible gold-max standard configuration is not recorded. Use reconciliation below — parts are not auto-installed.
        </p>
      ) : null}
      {mode === 'evo' && incomplete ? (
        <p role="status" className="config-warn">EVO configuration incomplete — tuned rank stays unavailable.</p>
      ) : null}
    </section>
  );
}

export function EvoGoldMaxReconciliationSection({
  visible,
  reference,
  parts,
  onApplyDraft,
  applyBlockedReason,
}) {
  if (!visible) return null;
  const expected = maxPartsFromReference(reference);
  const check = isCompatibleGoldMaxStandard(parts, expected);
  if (check.ok) {
    return (
      <section className="cb-evo-reconcile" aria-label="Gold-max reconciliation">
        <p className="muted">Compatible gold-max standard configuration is recorded.</p>
      </section>
    );
  }
  return (
    <section className="cb-evo-reconcile" aria-label="Gold-max reconciliation">
      <h3>Gold-max reconciliation</h3>
      <p className="muted">
        Historical EVO flag without a recorded gold-max installed package. Review the catalog gold-max reference
        (reference-only — not actual installed performance), then explicitly apply the Full gold-max draft if eligible.
      </p>
      <p role="status">Reason: {check.reason}</p>
      <button
        type="button"
        className="btn"
        disabled={!!applyBlockedReason}
        onClick={onApplyDraft}
      >
        Apply Full gold-max draft (explicit)
      </button>
      {applyBlockedReason ? <p className="muted">{applyBlockedReason}</p> : null}
    </section>
  );
}

export function EvoReferenceSelectionSection({
  selection,
  bundles,
  compatibility,
  onSelectProvider,
  gatedPolicy,
  disabled,
}) {
  const asec = bundles?.asec ?? null;
  const a9 = bundles?.a9garage ?? null;
  return (
    <section className="cb-evo-reference" aria-label="EVO reference selection">
      <h3>EVO reference</h3>
      <p className="muted">
        Explicit provider selection. Conflicts are never auto-merged. Selection persists only on Save.
      </p>
      {compatibility?.status ? (
        <p className="muted">
          Bundle compatibility: {compatibility.status}
          {compatibility.semantic_primary_compatible ? ' (semantic primary-compatible)' : ''}
        </p>
      ) : null}
      {gatedPolicy ? (
        <p role="status" className="config-warn">
          {gatedPolicy.car_id}: A9-only vehicle policy gated. Catalog retained; selection disabled until operator policy.
        </p>
      ) : null}
      <div className="cb-mode-row" role="radiogroup" aria-label="EVO provider">
        <label className="cb-chip">
          <input
            type="radio"
            name="evo-provider"
            checked={selection?.provider === 'asec'}
            disabled={disabled || !asec || !!gatedPolicy}
            onChange={() => onSelectProvider('asec')}
          />
          <span>ASEC{asec ? ` · stock rank ${asec.stock?.rank ?? '—'}` : ' · unavailable'}</span>
        </label>
        <label className="cb-chip">
          <input
            type="radio"
            name="evo-provider"
            checked={selection?.provider === 'a9garage'}
            disabled={disabled || !a9 || !!gatedPolicy}
            onChange={() => onSelectProvider('a9garage')}
          />
          <span>A9Garage{a9 ? ` · stock rank ${a9.stock?.rank ?? '—'}` : ' · unavailable'}</span>
        </label>
      </div>
      {selection?.version ? <p className="muted">Selected version: {selection.version}</p> : null}
    </section>
  );
}

export function EvoComponentEditorSection({
  bundle,
  equipped,
  ownership,
  onEquip,
  onOwnership,
  disabled,
}) {
  if (!bundle) {
    return (
      <section className="cb-evo-components" aria-label="EVO components">
        <h3>EVO components</h3>
        <p className="muted">Select a compatible reference provider to edit components.</p>
      </section>
    );
  }
  return (
    <section className="cb-evo-components" aria-label="EVO components">
      <h3>EVO components</h3>
      <p className="muted">Stock is selectable and distinct from unknown. Ownership is never inferred from flags.</p>
      {EVO_SOURCE_CATEGORIES.map((category) => {
        const parts = bundle.parts?.[category] ?? [];
        const stock = parts.find((part) => part.stock);
        const selected = equipped?.[category] ?? null;
        const missing = isUnknownSelection(selected);
        return (
          <div key={category} className="cb-evo-category">
            <h4>{CATEGORY_LABELS[category] ?? category}</h4>
            {missing ? <p role="status" className="config-warn">Missing selection</p> : null}
            <label className="cb-field">
              <span className="cb-field-label">Equipped</span>
              <select
                aria-label={`${CATEGORY_LABELS[category]} equipped`}
                disabled={disabled}
                value={selected ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  onEquip(category, value === '' ? null : value);
                }}
              >
                <option value="">Unknown (not stock)</option>
                {parts.map((part) => (
                  <option key={part.id} value={part.id}>
                    {part.name || part.id}
                    {part.stock ? ' · stock' : ''}
                    {primaryEffectsList(part.effects).length
                      ? ` · ${primaryEffectsList(part.effects).join(', ')}`
                      : ''}
                  </option>
                ))}
              </select>
            </label>
            {selected && stock ? (
              <p className="muted">
                {isStockSelection(selected, stock.id) ? 'Stock selected' : 'Non-stock selected'}
              </p>
            ) : null}
            {selected ? (
              <label className="cb-field">
                <span className="cb-field-label">Ownership</span>
                <select
                  aria-label={`${CATEGORY_LABELS[category]} ownership`}
                  disabled={disabled}
                  value={ownershipState({ownership}, category, selected)}
                  onChange={(event) => onOwnership(category, selected, event.target.value)}
                >
                  <option value="unknown">Unknown</option>
                  <option value="owned">Owned</option>
                  <option value="unowned">Unowned</option>
                </select>
              </label>
            ) : null}
            {selected ? (
              <ComponentDetail part={parts.find((candidate) => candidate.id === selected)} />
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

function ComponentDetail({part}) {
  if (!part) return null;
  const costs = part.costs || {};
  return (
    <div className="cb-evo-part-detail">
      <p>{part.description || 'No description.'}</p>
      <ul>
        {primaryEffectsList(part.effects).map((line) => <li key={line}>{line}</li>)}
        {typeof part.effects?.weight === 'number' ? (
          <li>Weight change: {formatSigned(part.effects.weight)} (neutral display)</li>
        ) : null}
      </ul>
      <p className="muted">
        Costs: ticket {JSON.stringify(costs.ticket ?? '—')} · eip {JSON.stringify(costs.eip ?? '—')} · credits {JSON.stringify(costs.credits ?? '—')}
      </p>
      {(part.unsupported_effects || []).length ? (
        <p className="muted">Unsupported / retained raw effects: {part.unsupported_effects.map((row) => row.key).join(', ')}</p>
      ) : null}
    </div>
  );
}

export function EvoPerformanceComparisonSection({
  evaluation,
  goldMaxOk,
}) {
  if (!evaluation) {
    return (
      <section className="cb-evo-compare" aria-label="EVO performance comparison">
        <h3>EVO performance</h3>
        <p className="muted">No evaluation yet.</p>
      </section>
    );
  }
  if (!goldMaxOk || evaluation.available !== true) {
    return (
      <section className="cb-evo-compare" aria-label="EVO performance comparison">
        <h3>EVO performance</h3>
        <p role="status" className="config-warn">
          Tuned performance unavailable: {evaluation.reason || 'incomplete configuration'}.
          Standard gold-max is not substituted for an unknown tuned rank.
        </p>
        {evaluation.baseline ? (
          <p className="muted">
            Reference-only gold-max baseline rank {formatRank(evaluation.baseline.rank)} (not installed tuned performance).
          </p>
        ) : null}
      </section>
    );
  }
  const {baseline, tuned, deltas} = evaluation;
  const rows = [
    {label: 'Rank', base: baseline.rank, tuned: tuned.rank, delta: deltas.rank, format: formatRank},
    {label: 'Top speed (ground km/h)', base: baseline.topSpeed, tuned: tuned.topSpeed, delta: deltas.topSpeed},
    {label: 'Acceleration', base: baseline.acceleration, tuned: tuned.acceleration, delta: deltas.acceleration},
    {label: 'Handling', base: baseline.handling, tuned: tuned.handling, delta: deltas.handling},
    {label: 'Nitro', base: baseline.nitro, tuned: tuned.nitro, delta: deltas.nitro},
    {label: 'Weight (kg)', base: baseline.weight, tuned: tuned.weight, delta: deltas.weight, neutral: true},
  ];
  return (
    <section className="cb-evo-compare" aria-label="EVO performance comparison">
      <h3>EVO performance</h3>
      <p className="muted">
        Archetype {tuned.archetype?.id ?? '—'} · provenance {evaluation.provenance?.provider ?? '—'}
        {evaluation.provenance?.version ? ` @ ${evaluation.provenance.version}` : ''}
      </p>
      <table className="cb-evo-table">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">Gold-max baseline</th>
            <th scope="col">EVO tuned</th>
            <th scope="col">Delta</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.format ? row.format(row.base) : row.base ?? '—'}</td>
              <td>{row.format ? row.format(row.tuned) : row.tuned ?? '—'}</td>
              <td className={row.neutral ? 'evo-delta-neutral' : deltaClass(row.delta)}>
                {formatSigned(row.delta)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {(evaluation.metrics?.unsupported || []).length ? (
        <p className="muted">
          Unsupported / non-primary metrics remain unavailable: {[...new Set(evaluation.metrics.unsupported.map((row) => row.key))].join(', ')}
        </p>
      ) : null}
    </section>
  );
}

export function a9OnlyGateForCar(carId) {
  const policy = getA9OnlyReferencePolicy(carId);
  return policy && policy.allow_reference_selection !== true ? policy : null;
}
