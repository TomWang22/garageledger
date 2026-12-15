import React from 'react';
import {
  EVO_SOURCE_CATEGORIES,
  getA9OnlyReferencePolicy,
} from './evo-reference.js';
import {isA9OnlySelectionGated} from './evo-editor-eligibility.js';
import {
  isStockSelection,
  isUnknownSelection,
  ownershipState,
} from './evo-configuration.js';
import {isCompatibleGoldMaxStandard} from './evo-evaluate.js';
import {goldMaxExpectedPackage} from './gold-max-config.js';
import {formatRank, formatStat, formatStatDelta} from './asphalt-format.js';
import {formatDelta} from './stat-display.js';
import {evoReasonLabel} from './evo-reasons.js';
import {REVERSE_MATCH_CLASS} from './evo-reverse-match.js';
import {kmhGroundToDisplayMph} from './evo-gold-max-delta.js';
import {nitroEncodingLabel} from './evo-extended-effects.js';

/** Evaluator topSpeed is km/h; presentation uses Collection MPH tenths. */
function kmhToMph(kmh) {
  return kmhGroundToDisplayMph(kmh);
}

const CATEGORY_LABELS = Object.freeze({
  engine: 'Engine',
  drivetrain: 'Transmission / drivetrain',
  nitroSys: 'Nitro system',
  nitroGainSys: 'Nitro gain system',
  specialPack: 'Special pack',
});

const EFFECT_LABELS = Object.freeze({
  weight: {label: 'Weight', unit: 'kg', digits: 0},
  rank: {label: 'Rank', unit: null, digits: 0},
  'topSpeed.ground': {label: 'Top speed', unit: 'mph', digits: 1, fromKmh: true},
  'accel.ground': {label: 'Acceleration', unit: null, digits: 2},
  'handling.main': {label: 'Handling', unit: null, digits: 2},
  'nitro.basic': {label: 'Nitro', unit: null, digits: 2},
});

const PRIMARY_EFFECT_KEYS = Object.freeze(Object.keys(EFFECT_LABELS));

function formatSigned(value, digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const body = Number.isInteger(value) && digits === 0
    ? String(value)
    : value.toFixed(digits);
  return value > 0 ? `+${body}` : body;
}

function formatEffectLine(key, value) {
  const meta = EFFECT_LABELS[key];
  if (!meta || typeof value !== 'number') return null;
  const display = meta.fromKmh ? kmhToMph(value) : value;
  if (typeof display !== 'number') return null;
  const signed = formatSigned(display, meta.digits);
  return meta.unit ? `${meta.label}: ${signed} ${meta.unit}` : `${meta.label}: ${signed}`;
}

function primaryEffectsList(effects = {}) {
  return PRIMARY_EFFECT_KEYS
    .map((key) => formatEffectLine(key, effects[key]))
    .filter(Boolean);
}

function optionLabel(part) {
  const name = part.name || part.id;
  if (part.stock) return `${name} · stock`;
  const compact = [];
  if (typeof part.effects?.rank === 'number') compact.push(`rank ${formatSigned(part.effects.rank, 0)}`);
  if (typeof part.effects?.weight === 'number') compact.push(`${formatSigned(part.effects.weight, 0)} kg`);
  return compact.length ? `${name} · ${compact.join(', ')}` : name;
}

function sourceAvailabilityText(compatibility, bundles) {
  const asec = !!bundles?.asec;
  const a9 = !!bundles?.a9garage;
  const status = compatibility?.status;
  switch (status) {
    case 'identical':
      return 'ASEC and A9Garage both available and match on primary stats. Choose one explicitly — they are not auto-merged.';
    case 'primary_aligned':
      return 'ASEC and A9Garage both available; primary stats align. Choose one explicitly — they are not auto-merged.';
    case 'asec_only':
      return asec
        ? 'ASEC catalog available for this vehicle. A9Garage is not available here.'
        : 'No EVO catalog source is available for this vehicle.';
    case 'a9_only':
      return a9
        ? 'A9Garage catalog available for this vehicle. ASEC is not available here.'
        : 'No EVO catalog source is available for this vehicle.';
    case 'divergent':
      return 'ASEC and A9Garage both available but differ. Choose one explicitly — conflicts are never auto-merged.';
    default: {
      if (asec && a9) {
        return 'ASEC and A9Garage both available. Choose one explicitly — they are not auto-merged.';
      }
      if (asec) return 'ASEC catalog available for this vehicle. A9Garage is not available here.';
      if (a9) return 'A9Garage catalog available for this vehicle. ASEC is not available here.';
      return 'No EVO catalog source is loaded for this vehicle.';
    }
  }
}

function goldMaxRankLabel(bundle) {
  const rank = bundle?.stock?.rank;
  if (rank == null) return 'unavailable';
  return `original gold-max rank ${formatRank(rank)}`;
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
  pendingActualConfirm = false,
  skipGoldMaxPrompt = false,
}) {
  const confirmed = mode === 'evo' && goldMaxOk && unlock === 'unlocked';
  return (
    <section className="cb-evo-active" aria-label="Active configuration">
      <h3>Active configuration</h3>
      <p className="muted">
        Independent of Calculated / Imported / Manual.
        {catalogCapable ? ' Catalog-capable.' : ''}
        {historicalRawEvo ? ' Historical EVO flag is not unlock evidence.' : ''}
        {confirmed ? ' Actual EVO Tuned confirmed.' : ''}
        {gatedA9Only ? ' A9-only eligibility gated.' : ''}
      </p>
      <div className="cb-mode-row" role="radiogroup" aria-label="Standard or EVO Tuned">
        {['standard', 'evo'].map((value) => (
          <label key={value} className="cb-chip">
            <input
              type="radio"
              name="evo-active-mode"
              value={value}
              checked={pendingActualConfirm ? value === 'evo' : mode === value}
              onChange={() => onChange(value)}
            />
            <span>{value === 'standard' ? 'Standard' : 'EVO Tuned'}</span>
          </label>
        ))}
      </div>
      {pendingActualConfirm ? (
        <p role="status" className="config-warn">
          Confirm actual EVO Tuned below. EVO requires the complete compatible standard gold-max package.
          Historical import flags do not auto-install parts.
        </p>
      ) : null}
      {!pendingActualConfirm && !goldMaxOk && mode === 'evo' && !skipGoldMaxPrompt ? (
        <p role="status" className="config-warn">
          Compatible gold-max standard configuration is not recorded. Confirm actual EVO Tuned to apply it — parts are not auto-installed.
        </p>
      ) : null}
      {!pendingActualConfirm && mode === 'evo' && incomplete ? (
        <p role="status" className="config-warn">EVO configuration incomplete — tuned rank stays unavailable.</p>
      ) : null}
    </section>
  );
}

/** Explicit actual EVO Tuned confirmation — applies gold-max + unlock in one action. */
export function EvoActualTunedConfirmSection({
  visible,
  previewChanges = null,
  applyBlockedReason = null,
  starConflict = null,
  onConfirm,
  onCancel,
}) {
  if (!visible) return null;
  const changes = Array.isArray(previewChanges) ? previewChanges : [];
  return (
    <section className="cb-evo-reconcile" aria-label="Confirm actual EVO Tuned">
      <h3>Confirm actual EVO Tuned</h3>
      <p>
        EVO requires the complete compatible standard gold-max package (maximum owned stars,
        regular stages, common, rare, and epic imports). Confirming applies that package and
        records EVO unlock in this draft. Historical import flags are not unlock evidence.
      </p>
      {starConflict ? (
        <p role="alert" className="config-error">{starConflict}</p>
      ) : null}
      {changes.length ? (
        <details className="cb-evo-goldmax-preview">
          <summary>Preview standard stage / common / rare / epic changes ({changes.length})</summary>
          <ul>
            {changes.map((row) => (
              <li key={`${row.metric}-${row.kind}`}>
                {row.metric} {row.kind}: {row.from == null ? '—' : row.from} → {row.to}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="muted">No standard part changes required, or catalog gold-max preview unavailable.</p>
      )}
      <p className="cb-mode-row">
        <button
          type="button"
          className="btn"
          disabled={!!applyBlockedReason || !!starConflict}
          onClick={onConfirm}
        >
          Confirm actual EVO Tuned and apply gold-max
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </p>
      {applyBlockedReason ? <p className="muted">{applyBlockedReason}</p> : null}
    </section>
  );
}

/** Compact summary once compatible gold-max is established under actual EVO. */
export function EvoGoldMaxCompleteSummary({
  visible,
  ownedStars,
  maxStars,
  unlock,
  countsRecorded = false,
}) {
  if (!visible) return null;
  const stars = Number.isInteger(ownedStars) && Number.isInteger(maxStars)
    ? ` · ${ownedStars}/${maxStars} stars`
    : '';
  const unlocked = unlock === 'unlocked' ? ' · EVO unlock recorded' : '';
  return (
    <section className="cb-evo-goldmax-summary" aria-label="Gold-max complete">
      <h3>Gold-max complete</h3>
      <p role="status">
        {countsRecorded
          ? `Compatible standard gold-max package recorded${stars}${unlocked}. Remaining standard upgrade costs are zero.`
          : `Published max-star gold-max package confirmed${stars}${unlocked}.`}
        {' '}Return to Standard to edit individual EIP counters.
      </p>
    </section>
  );
}

/** Unequipped owned components — actual inventory, not hypothetical. */
export function EvoUnequippedInventorySection({
  rows,
  onClearOwnership,
  disabled,
}) {
  if (!rows?.length) return null;
  return (
    <section className="cb-evo-inventory" aria-label="Unequipped owned EVO components">
      <h3>Unequipped owned components</h3>
      <p className="muted">Owned but not currently equipped. Stock never appears here.</p>
      <ul className="cb-evo-inventory-list">
        {rows.map((row) => (
          <li key={`${row.category}:${row.componentId}`}>
            <span>{CATEGORY_LABELS[row.category] ?? row.category}: {row.name}</span>
            {typeof onClearOwnership === 'function' ? (
              <button
                type="button"
                className="linkish"
                disabled={disabled}
                onClick={() => onClearOwnership(row.category, row.componentId)}
              >
                Mark unowned
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EvoGoldMaxReconciliationSection({
  visible,
  reference,
  parts,
  onConfirmGoldMaxAndUnlock,
  applyBlockedReason,
  unlock = 'unknown',
  previewChanges = null,
}) {
  if (!visible) return null;
  const expected = goldMaxExpectedPackage(reference)?.parts ?? null;
  const check = isCompatibleGoldMaxStandard(parts, expected);
  if (check.ok && unlock === 'unlocked') {
    return (
      <section className="cb-evo-reconcile" aria-label="Gold-max reconciliation">
        <p className="muted">Compatible gold-max standard configuration and EVO unlock are recorded.</p>
      </section>
    );
  }
  if (check.ok && unlock !== 'unlocked') {
    return (
      <section className="cb-evo-reconcile" aria-label="Gold-max reconciliation">
        <h3>Gold-max reconciliation</h3>
        <p className="muted">
          Compatible gold-max parts are recorded. Confirm actual EVO Tuned unlock explicitly —
          historical import flags are not unlock evidence.
        </p>
        <button
          type="button"
          className="btn"
          disabled={!!applyBlockedReason}
          onClick={onConfirmGoldMaxAndUnlock}
        >
          Confirm actual EVO Tuned unlock
        </button>
        {applyBlockedReason ? <p role="alert" className="config-error">{applyBlockedReason}</p> : null}
      </section>
    );
  }
  const changes = Array.isArray(previewChanges) ? previewChanges : [];
  return (
    <section className="cb-evo-reconcile" aria-label="Gold-max reconciliation">
      <h3>Gold-max reconciliation</h3>
      <p className="muted">
        Confirm the full compatible gold-max standard package and actual EVO Tuned unlock in one action.
        Historical EVO flags are not unlock evidence and do not auto-install parts.
      </p>
      <p role="status">Reason: {evoReasonLabel(check.reason)}</p>
      {changes.length ? (
        <details className="cb-evo-goldmax-preview">
          <summary>Preview standard stage / common / rare / epic changes ({changes.length})</summary>
          <ul>
            {changes.map((row) => (
              <li key={`${row.metric}-${row.kind}`}>
                {row.metric} {row.kind}: {row.from == null ? '—' : row.from} → {row.to}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="muted">Preview unavailable until a catalog gold-max package is resolved.</p>
      )}
      <button
        type="button"
        className="btn"
        disabled={!!applyBlockedReason}
        onClick={onConfirmGoldMaxAndUnlock}
      >
        Confirm actual EVO Tuned and apply gold-max
      </button>
      {applyBlockedReason ? <p role="alert" className="config-error">{applyBlockedReason}</p> : null}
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
  preferredProvider = null,
  onPreferredProviderChange = null,
  confirmA9OnlyVisible = false,
  onConfirmA9OnlyEligibility = null,
}) {
  const asec = bundles?.asec ?? null;
  const a9 = bundles?.a9garage ?? null;
  return (
    <section className="cb-evo-reference" aria-label="EVO reference selection">
      <h3>EVO reference</h3>
      {gatedPolicy ? (
        <p role="status" className="config-warn">
          {confirmA9OnlyVisible
            ? `${gatedPolicy.car_id}: A9Garage catalog retained. Confirm actual EVO eligibility for this vehicle to select it. A historical EVO flag is not confirmation.`
            : `${gatedPolicy.car_id}: A9-only vehicle policy gated. Catalog retained; selection disabled until operator policy.`}
        </p>
      ) : null}
      {confirmA9OnlyVisible ? (
        <button type="button" className="btn" onClick={onConfirmA9OnlyEligibility}>
          Confirm actual EVO eligibility (A9Garage-only)
        </button>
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
          <span>ASEC{asec ? ` · ${goldMaxRankLabel(asec)}` : ' · unavailable'}</span>
        </label>
        <label className="cb-chip">
          <input
            type="radio"
            name="evo-provider"
            checked={selection?.provider === 'a9garage'}
            disabled={disabled || !a9 || !!gatedPolicy}
            onChange={() => onSelectProvider('a9garage')}
          />
          <span>A9Garage{a9 ? ` · ${goldMaxRankLabel(a9)}` : ' · unavailable'}</span>
        </label>
      </div>
      <details className="cb-about cb-evo-provider-details">
        <summary>Provider details{selection?.version ? ` · ${selection.version}` : ''}</summary>
        <p className="muted">
          Explicit provider selection. Conflicts are never auto-merged. Selection persists only on Save.
          Saved selection always wins over workspace preference and auto-select.
        </p>
        <p className="muted">{sourceAvailabilityText(compatibility, bundles)}</p>
        {selection?.version ? <p className="muted">Selected version: {selection.version}</p> : null}
        {typeof onPreferredProviderChange === 'function' ? (
          <div className="cb-mode-row" role="radiogroup" aria-label="Workspace catalog preference">
            <span className="muted">Workspace preference (new drafts only):</span>
            {[
              {value: null, label: 'None'},
              {value: 'asec', label: 'Prefer ASEC catalog'},
              {value: 'a9garage', label: 'Prefer A9Garage catalog'},
            ].map((option) => (
              <label key={String(option.value)} className="cb-chip">
                <input
                  type="radio"
                  name="evo-preferred-provider"
                  checked={preferredProvider === option.value}
                  onChange={() => onPreferredProviderChange(option.value)}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        ) : null}
      </details>
    </section>
  );
}

export function EvoReadinessSection({readiness, onJump}) {
  if (!readiness) return null;
  const {requirements, remaining, calculable, tunedRank} = readiness;
  return (
    <section className="cb-evo-readiness" aria-label="EVO readiness">
      <h3>EVO readiness</h3>
      {calculable ? (
        <p role="status" className="cb-evo-ready">
          Calculable — tuned rank {formatRank(tunedRank)}.
        </p>
      ) : (
        <p role="status" className="config-warn">
          {remaining.length
            ? `${remaining.length} requirement${remaining.length === 1 ? '' : 's'} remaining before tuned performance is available.`
            : 'Tuned performance unavailable.'}
        </p>
      )}
      <ol className="cb-evo-readiness-list">
        {requirements.map((row) => (
          <li key={row.id} data-ready={row.ready ? 'true' : 'false'}>
            <strong>{row.ready ? 'Ready' : 'Needed'}:</strong> {row.label}
            <span className="muted"> — {row.detail}</span>
            {!row.ready && onJump ? (
              <button type="button" className="linkish" onClick={() => onJump(row.id)}>
                {row.action}
              </button>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function EvoComponentEditorSection({
  bundle,
  equipped,
  ownership,
  onEquip,
  onOwnership,
  onSetAllStock,
  disabled,
  actualConfiguration = false,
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
      <p className="muted">
        {actualConfiguration
          ? 'Actual configuration: equipping a non-stock component records ownership. Stock has no acquisition cost. Hypothetical planning lives in Advanced compare tools.'
          : 'Stock is selectable and distinct from not recorded. Ownership is never inferred from flags.'}
      </p>
      {typeof onSetAllStock === 'function' ? (
        <p>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            onClick={onSetAllStock}
          >
            Set all EVO components to stock
          </button>
          <span className="muted">
            {actualConfiguration
              ? ' Prior owned components stay in inventory.'
              : ' Explicit action only — ownership stays unchanged.'}
          </span>
        </p>
      ) : null}
      {EVO_SOURCE_CATEGORIES.map((category) => {
        const parts = bundle.parts?.[category] ?? [];
        const stock = parts.find((part) => part.stock);
        const selected = equipped?.[category] ?? null;
        const missing = isUnknownSelection(selected);
        const selectedPart = parts.find((candidate) => candidate.id === selected) ?? null;
        const isStock = selected && stock ? isStockSelection(selected, stock.id) : false;
        const owned = selected ? ownershipState({ownership}, category, selected) === 'owned' : false;
        return (
          <div key={category} className="cb-evo-category">
            <div className="cb-evo-category-row">
              <label className="cb-field cb-evo-equip">
                <span className="cb-field-label">
                  {CATEGORY_LABELS[category] ?? category}
                  {missing ? <span className="config-warn"> · not recorded</span> : null}
                </span>
                <select
                  aria-label={`${CATEGORY_LABELS[category]} equipped`}
                  disabled={disabled}
                  value={selected ?? ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    onEquip(category, value === '' ? null : value);
                  }}
                >
                  <option value="">Not recorded</option>
                  {parts.map((part) => (
                    <option key={part.id} value={part.id}>{optionLabel(part)}</option>
                  ))}
                </select>
              </label>
            </div>
            {selected && stock ? (
              <p className="muted cb-evo-stock-note">
                {isStock
                  ? 'Stock selected — no acquisition cost'
                  : actualConfiguration && owned
                    ? 'Owned (equipped)'
                    : 'Non-stock selected'}
              </p>
            ) : null}
            {selected && !isStock && !actualConfiguration ? (
              <details className="cb-evo-extra">
                <summary>Ownership and effects</summary>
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
                <ComponentDetail part={selectedPart} />
              </details>
            ) : null}
            {selected && (isStock || actualConfiguration) ? (
              <details className="cb-evo-extra">
                <summary>Component effects</summary>
                <ComponentDetail part={selectedPart} />
              </details>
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
  const effects = primaryEffectsList(part.effects);
  return (
    <div className="cb-evo-part-detail">
      {part.description ? <p>{part.description}</p> : null}
      {effects.length ? (
        <ul>
          {effects.map((line) => <li key={line}>{line}</li>)}
        </ul>
      ) : null}
      <p className="muted">
        Acquisition (where known): ticket {formatCost(costs.ticket)} · EIP {formatCost(costs.eip)} · credits {formatCost(costs.credits)}
      </p>
      {(part.unsupported_effects || []).length ? (
        <p className="muted">
          Unsupported metrics remain unavailable
          ({[...new Set(part.unsupported_effects.map((row) => humanUnsupportedKey(row.key)))].join(', ')}).
        </p>
      ) : null}
    </div>
  );
}

function formatCost(value) {
  if (value == null) return '—';
  if (Array.isArray(value)) return value.join('/');
  if (typeof value === 'number' || typeof value === 'string') return String(value);
  return '—';
}

function humanUnsupportedKey(key) {
  if (typeof key !== 'string') return 'other';
  if (key.startsWith('accel.air')) return 'acceleration (air)';
  if (key.includes('nitro') && key.includes('topSpeed')) return 'nitro top-speed boost';
  if (key.includes('speedCoeff')) return 'drivetrain speed curve';
  return key.replaceAll('.', ' ');
}

export function EvoPerformanceComparisonSection({
  evaluation,
  goldMaxOk,
}) {
  if (!evaluation) {
    return (
      <section className="cb-evo-compare" aria-label="Live EVO performance impact" data-presentation="live-impact">
        <h3>Live performance impact</h3>
        <p className="muted">No evaluation yet.</p>
      </section>
    );
  }
  if (!goldMaxOk || evaluation.available !== true) {
    return (
      <section className="cb-evo-compare" aria-label="Live EVO performance impact" data-presentation="live-impact">
        <h3>Live performance impact</h3>
        <p role="status" className="config-warn">
          Effective tuned performance unavailable: {evoReasonLabel(evaluation.reason || (!goldMaxOk ? 'standard_parts_not_gold_max' : null))}.
          Original gold-max is not substituted for an unknown tuned rank. Manual or Imported gold-max deltas stay visible above when components are incomplete.
        </p>
        {evaluation.baseline ? (
          <p className="muted">
            Reference-only original gold-max rank {formatRank(evaluation.baseline.rank)} (not installed tuned performance).
          </p>
        ) : null}
      </section>
    );
  }
  const {baseline, tuned, deltas} = evaluation;
  const speedBreakdown = evaluation.metrics?.extended?.speedBreakdown;
  const realAirCalculated = speedBreakdown?.correctedRealAir?.availability === 'calculated';
  const baseMph = kmhToMph(baseline.topSpeed);
  const tunedMph = kmhToMph(tuned.topSpeed);
  const deltaMph = typeof baseMph === 'number' && typeof tunedMph === 'number'
    ? Math.round((tunedMph - baseMph) * 10) / 10
    : null;
  const baseAirMph = kmhToMph(baseline.topSpeedAir);
  const tunedAirMph = kmhToMph(tuned.topSpeedAir);
  const deltaAirMph = typeof baseAirMph === 'number' && typeof tunedAirMph === 'number'
    ? Math.round((tunedAirMph - baseAirMph) * 10) / 10
    : null;
  const baseRealMph = realAirCalculated ? kmhToMph(baseline.realAir) : null;
  const tunedRealMph = realAirCalculated ? kmhToMph(tuned.realAir) : null;
  const deltaRealMph = typeof baseRealMph === 'number' && typeof tunedRealMph === 'number'
    ? Math.round((tunedRealMph - baseRealMph) * 10) / 10
    : null;
  const rows = [
    {
      key: 'top_speed_mph',
      label: 'Ground top speed',
      baseText: formatStat('top_speed_mph', baseMph, {unit: true}) ?? '—',
      tunedText: formatStat('top_speed_mph', tunedMph, {unit: true}) ?? '—',
      delta: formatStatDelta('top_speed_mph', deltaMph),
    },
    {
      key: 'top_speed_air',
      label: 'Maximum air speed',
      baseText: formatStat('top_speed_mph', baseAirMph, {unit: true}) ?? '—',
      tunedText: formatStat('top_speed_mph', tunedAirMph, {unit: true}) ?? '—',
      delta: formatStatDelta('top_speed_mph', deltaAirMph),
      note: 'Catalog topSpeed.air leaf',
    },
    {
      key: 'real_air',
      label: 'Corrected real air speed',
      baseText: formatStat('top_speed_mph', baseRealMph, {unit: true}) ?? '—',
      tunedText: formatStat('top_speed_mph', tunedRealMph, {unit: true}) ?? '—',
      delta: formatStatDelta('top_speed_mph', deltaRealMph),
      note: realAirCalculated
        ? 'ASEC correctedRealAirKmH — distinct from ground and catalog air'
        : (speedBreakdown?.correctedRealAir?.note
          || 'Corrected real air absolute withheld without established provider formula'),
    },
    {
      key: 'acceleration',
      label: 'Ground acceleration',
      baseText: formatStat('acceleration', baseline.acceleration) ?? '—',
      tunedText: formatStat('acceleration', tuned.acceleration) ?? '—',
      delta: formatStatDelta('acceleration', deltas.acceleration),
    },
    {
      key: 'handling',
      label: 'Handling',
      baseText: formatStat('handling', baseline.handling) ?? '—',
      tunedText: formatStat('handling', tuned.handling) ?? '—',
      delta: formatStatDelta('handling', deltas.handling),
    },
    {
      key: 'nitro',
      label: 'Nitro',
      baseText: formatStat('nitro', baseline.nitro) ?? '—',
      tunedText: formatStat('nitro', tuned.nitro) ?? '—',
      delta: formatStatDelta('nitro', deltas.nitro),
    },
    {
      key: 'rank',
      label: 'Rank',
      baseText: formatRank(baseline.rank) ?? '—',
      tunedText: formatRank(tuned.rank) ?? '—',
      delta: formatStatDelta('rank', deltas.rank),
    },
    {
      key: 'weight',
      label: 'Weight',
      baseText: typeof baseline.weight === 'number' ? `${baseline.weight} kg` : '—',
      tunedText: typeof tuned.weight === 'number' ? `${tuned.weight} kg` : '—',
      delta: formatDelta(deltas.weight),
    },
  ];
  if (typeof baseline.handlingSteer === 'number' || typeof tuned.handlingSteer === 'number') {
    rows.push({
      key: 'handling_steer',
      label: 'Handling steer',
      baseText: typeof baseline.handlingSteer === 'number' ? baseline.handlingSteer.toFixed(2) : '—',
      tunedText: typeof tuned.handlingSteer === 'number' ? tuned.handlingSteer.toFixed(2) : '—',
      delta: formatDelta(deltas.handlingSteer),
      note: 'Catalog handling.steer leaf when numeric',
    });
  }
  const archetype = tuned.archetype?.id
    ? tuned.archetype.id.charAt(0).toUpperCase() + tuned.archetype.id.slice(1)
    : '—';
  const baseArchetype = baseline.archetype?.id
    ? baseline.archetype.id.charAt(0).toUpperCase() + baseline.archetype.id.slice(1)
    : '—';
  return (
    <section className="cb-evo-compare" aria-label="Live EVO performance impact" data-presentation="live-impact">
      <h3>Live performance impact</h3>
      <p className="muted">
        Original gold-max → Effective tuned (from evaluateProductionEvo). Archetype {baseArchetype} → {archetype}
        {evaluation.provenance?.provider ? ` · ${evaluation.provenance.provider}` : ''}
        {evaluation.provenance?.version ? ` @ ${evaluation.provenance.version}` : ''}
      </p>
      <table className="cb-evo-table">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">Original gold-max</th>
            <th scope="col">Effective tuned</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const tone = row.delta?.tone ?? 'neutral';
            const toneClass = tone === 'positive'
              ? 'evo-delta-buff'
              : tone === 'negative'
                ? 'evo-delta-debuff'
                : 'evo-delta-neutral';
            return (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                <td>{row.baseText}</td>
                <td>{row.tunedText}</td>
                <td className={toneClass}>{row.delta?.text ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {evaluation.metrics?.extended?.speedBreakdown ? (
        <div className="cb-evo-nitro-modes" aria-label="Nitro mode speeds">
          <h4>Nitro mode speeds</h4>
          <p className="muted">
            Absolute mph and boost over unboosted ground.
            {nitroEncodingLabel(evaluation.metrics.extended.speedBreakdown.encoding)
              ? <> Formula: {nitroEncodingLabel(evaluation.metrics.extended.speedBreakdown.encoding)}.</>
              : null}
            {' '}Identical mode speeds are valid.
          </p>
          <table className="cb-evo-table">
            <thead>
              <tr>
                <th scope="col">Mode</th>
                <th scope="col">Original</th>
                <th scope="col">Tuned</th>
                <th scope="col">Boost</th>
                <th scope="col">EVO Δ</th>
              </tr>
            </thead>
            <tbody>
              {evaluation.metrics.extended.speedBreakdown.nitroModes.map((row) => {
                const tunedMph = row.tuned?.availability === 'calculated' ? row.tuned.absoluteMph : null;
                const goldMph = row.goldMax?.availability === 'calculated' ? row.goldMax.absoluteMph : null;
                // Boost is tuned gain over unboosted ground — never fall back to gold-max boost.
                const boostMph = row.tuned?.availability === 'calculated'
                  ? row.tuned.boostOverGroundMph
                  : null;
                const avail = row.tuned?.availability || row.goldMax?.availability || 'unavailable';
                return (
                  <tr key={row.mode} data-nitro-mode={row.mode} data-availability={avail}>
                    <th scope="row">{row.label}</th>
                    <td>{typeof goldMph === 'number' ? `${goldMph} mph` : '—'}</td>
                    <td>{typeof tunedMph === 'number' ? `${tunedMph} mph` : '—'}</td>
                    <td>{typeof boostMph === 'number' ? `+${boostMph}` : '—'}</td>
                    <td>{typeof row.evoDeltaMph === 'number' ? `${row.evoDeltaMph > 0 ? '+' : ''}${row.evoDeltaMph}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {(evaluation.metrics?.extended?.referenceOnly || []).length
        && evaluation.metrics?.extended?.speedBreakdown?.nitroModes?.every((row) => row.tuned?.availability !== 'calculated') ? (
        <div className="cb-evo-reference-only" aria-label="Reference-only nested nitro">
          <h4>Reference-only nested nitro</h4>
          <p className="muted">
            Nested boost fields retained; absolute mode speeds withheld for this encoding.
          </p>
          <ul>
            {evaluation.metrics.extended.referenceOnly.map((row) => (
              <li key={row.mode}>
                {row.label || row.mode}: topSpeedBoost {row.topSpeedBoost ?? '—'}
                {row.accelBoost != null ? ` · accelBoost ${row.accelBoost}` : ''}
                {row.time != null ? ` · time ${row.time}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {(evaluation.metrics?.extended?.unavailable || evaluation.metrics?.unsupported || []).length ? (
        <p className="muted">
          Unavailable / unsupported effects
          ({[...new Set(
            (evaluation.metrics.extended?.unavailable || evaluation.metrics.unsupported || [])
              .map((row) => humanUnsupportedKey(row.key)),
          )].join(', ')}). Air acceleration fold is never invented.
        </p>
      ) : null}
    </section>
  );
}

export function a9OnlyGateForCar(carId, confirmationSource = null) {
  if (!isA9OnlySelectionGated(carId, confirmationSource)) return null;
  return getA9OnlyReferencePolicy(carId);
}

function classificationLabel(classification) {
  switch (classification) {
    case REVERSE_MATCH_CLASS.unique:
      return 'Unique matching candidate';
    case REVERSE_MATCH_CLASS.multiple:
      return 'Multiple matching candidates';
    case REVERSE_MATCH_CLASS.approximate:
      return 'Approximate candidate(s)';
    case REVERSE_MATCH_CLASS.none:
      return 'No compatible match';
    case REVERSE_MATCH_CLASS.unsupported:
      return 'Unsupported or insufficient evidence';
    default: {
      const unexpected = /** @type {never} */ (classification);
      return String(unexpected);
    }
  }
}

function ProviderMatchPanel({
  provider,
  result,
  onAcceptCandidate,
  acceptDisabled,
}) {
  if (!result) return null;
  const title = provider === 'a9garage' ? 'A9Garage' : 'ASEC';
  return (
    <div className="cb-evo-assist-provider" data-provider={provider} data-classification={result.classification}>
      <h4>{title}</h4>
      <p role="status">
        {classificationLabel(result.classification)}
        {result.reason ? ` · ${result.reason}` : ''}
        {typeof result.elapsedMs === 'number' ? ` · ${result.elapsedMs} ms` : ''}
        {result.cached ? ' · cached' : ''}
        {typeof result.combos === 'number' ? ` · ${result.combos} combos` : ''}
        {typeof result.evaluated === 'number' ? ` · evaluated ${result.evaluated}` : ''}
        {typeof result.unavailable === 'number' && result.unavailable > 0
          ? ` · unavailable ${result.unavailable}`
          : ''}
        {result.exhaustive === true
          ? ' · exhaustive'
          : result.exhaustive === false
            ? ' · not exhaustive'
            : ''}
      </p>
      {(result.candidates || []).length === 0 ? (
        <p className="muted">No candidates to apply.</p>
      ) : (
        <ul className="cb-evo-assist-candidates">
          {result.candidates.map((candidate, index) => {
            const key = EVO_SOURCE_CATEGORIES.map((c) => candidate.equipped?.[c]).join('|') || String(index);
            return (
              <li key={key}>
                <p className="muted">
                  Suggestion {index + 1}
                  {candidate.predicted?.archetype ? ` · ${candidate.predicted.archetype}` : ''}
                  {candidate.predicted?.rank != null ? ` · predicted rank ${formatRank(candidate.predicted.rank)}` : ''}
                </p>
                <ul>
                  {EVO_SOURCE_CATEGORIES.map((category) => (
                    <li key={category}>
                      {CATEGORY_LABELS[category] ?? category}: {candidate.names?.[category] ?? candidate.equipped?.[category] ?? '—'}
                    </li>
                  ))}
                </ul>
                <p className="muted">
                  Residuals:
                  {' '}rank {candidate.residuals?.rank ?? '—'}
                  {' · TS '}{candidate.residuals?.top_speed_mph ?? '—'}
                  {' · Acc '}{candidate.residuals?.acceleration ?? '—'}
                  {' · Han '}{candidate.residuals?.handling ?? '—'}
                  {' · Nit '}{candidate.residuals?.nitro ?? '—'}
                </p>
                <button
                  type="button"
                  className="btn"
                  disabled={acceptDisabled}
                  onClick={() => onAcceptCandidate?.(provider, candidate)}
                >
                  Confirm as actual installed equipment
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * On-demand reverse-match suggestions. Search/preview never mutate ownership.
 * Explicit "actual installed" confirmation may set equipped + owned in the draft.
 */
export function EvoAssistedReconstructionSection({
  visible,
  canSearch,
  searching,
  results,
  observed,
  searchBlockedReason,
  resultsStale = false,
  onSearch,
  onCancelSearch,
  onAcceptCandidate,
}) {
  if (!visible) return null;
  const acceptDisabled = searching || resultsStale === true;
  return (
    <section className="cb-evo-assist" aria-label="Assisted EVO reconstruction">
      <h3>Assisted EVO reconstruction</h3>
      <p className="muted">
        Match displayed Manual or Imported performance against the selected catalog providers.
        Finding or previewing a candidate does not establish ownership. Confirming that a candidate
        is actual installed equipment updates equipped and owned state in this draft only — nothing
        persists until Save. Manual performance and Calculated source stay unchanged until you
        choose them explicitly. Provider selection stays an explicit player action.
      </p>
      {observed ? (
        <p className="muted">
          Target: rank {formatRank(observed.rank) ?? '—'}
          {' · TS '}{formatStat('top_speed_mph', observed.top_speed_mph, {unit: true}) ?? '—'}
          {' · Acc '}{formatStat('acceleration', observed.acceleration) ?? '—'}
          {' · Han '}{formatStat('handling', observed.handling) ?? '—'}
          {' · Nit '}{formatStat('nitro', observed.nitro) ?? '—'}
        </p>
      ) : (
        <p className="muted">No Manual or Imported performance target available.</p>
      )}
      <p>
        <button
          type="button"
          className="btn"
          disabled={!canSearch || searching || !!searchBlockedReason}
          onClick={onSearch}
        >
          {searching ? 'Searching…' : 'Find matching equipment (on demand)'}
        </button>
        {searching && typeof onCancelSearch === 'function' ? (
          <button type="button" className="btn" onClick={onCancelSearch}>
            Cancel search
          </button>
        ) : null}
      </p>
      {searchBlockedReason ? <p className="muted">{searchBlockedReason}</p> : null}
      {resultsStale ? (
        <p role="status" className="config-warn">
          Previous suggestions are stale — target, provider, or reference context changed. Search again before applying.
        </p>
      ) : null}
      {results && !resultsStale ? (
        <div className="cb-evo-assist-results">
          <ProviderMatchPanel
            provider="asec"
            result={results.asec}
            onAcceptCandidate={onAcceptCandidate}
            acceptDisabled={acceptDisabled}
          />
          <ProviderMatchPanel
            provider="a9garage"
            result={results.a9garage}
            onAcceptCandidate={onAcceptCandidate}
            acceptDisabled={acceptDisabled}
          />
        </div>
      ) : null}
    </section>
  );
}
