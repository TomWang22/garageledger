import React from 'react';
import {customBuildRemaining} from './custom-build-costs.js';
import {
  ATTRIBUTE_LABELS,
  OBSERVATION_FIELDS,
  STAT_KEY_BY_ATTRIBUTE,
  buildStatText,
  eipOverallText,
  estimateReasonText,
  installedMaxDisplay,
  observedGap,
} from './custom-build-view.js';
import {metrics} from './model.js';
import {PERFORMANCE_MODES} from './performance-source.js';
import {referenceRankReasonText} from './reference-rank.js';

const PRECISION = Object.fromEntries(metrics.map(([key, , precision]) => [key, precision]));
const ATTRIBUTES = Object.keys(STAT_KEY_BY_ATTRIBUTE);
const OBSERVATION_BY_KEY = Object.fromEntries(OBSERVATION_FIELDS.map((field) => [field.key, field]));

function fmt(value, key) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(PRECISION[key] ?? 2) : '—';
}

function fmtGap(value, key) {
  if (value == null) return '—';
  const text = Math.abs(value).toFixed(PRECISION[key] ?? 2);
  if (Number(text) === 0) return text;
  return `${value > 0 ? '+' : '−'}${text}`;
}

function credits(value) {
  return value == null ? 'unknown' : value.toLocaleString('en-US');
}

function importParts(parts) {
  if (!parts || parts.common == null) return 'unknown';
  return `${parts.common} common · ${parts.rare} rare · ${parts.epic} epic`;
}

function starsText(stars) {
  return stars == null ? '?★' : `${stars}★`;
}

function countText(value) {
  return value == null ? 'unknown' : String(value);
}

/** Owned stars draft. Conflicts are listed, never resolved silently. */
export function OwnedStarsSection({stars, savedStars, maxStars, locked, conflicts, profileConflict, onChange, onFit}) {
  const changed = stars !== savedStars;
  const hasConflicts = conflicts.length > 0 || profileConflict != null;
  return (
    <section className="cb-owned" aria-label="Owned stars">
      <h3>Owned stars</h3>
      {locked ? (
        <p className="muted">Locked vehicle · {starsText(savedStars)} / {starsText(maxStars)}. Track stars in Blueprint progression.</p>
      ) : (
        <div className="cb-stepper">
          <button
            type="button"
            aria-label="Decrease owned stars"
            disabled={stars == null || stars <= 1}
            onClick={() => onChange(stars - 1)}
          >−</button>
          <output>{starsText(stars)} / {starsText(maxStars)}</output>
          <button
            type="button"
            aria-label="Increase owned stars"
            disabled={maxStars == null ? stars != null : stars != null && stars >= maxStars}
            onClick={() => onChange(stars == null ? 1 : stars + 1)}
          >+</button>
          {changed ? (
            <small className="cb-draft-note" role="status">Saved {starsText(savedStars)} · draft until Save configuration</small>
          ) : null}
        </div>
      )}
      {hasConflicts ? (
        <div className="cb-conflicts" role="alert">
          <p>Recorded configuration exceeds {starsText(stars)} caps. Nothing was removed — fit it or change owned stars before saving.</p>
          <ul>
            {conflicts.map((conflict) => (
              <li key={`${conflict.attribute}.${conflict.kind}`}>
                {ATTRIBUTE_LABELS[conflict.attribute]} {conflict.kind}: {conflict.installed} recorded · {conflict.limit} max
              </li>
            ))}
            {profileConflict != null ? <li>Reference profile {profileConflict}★ is above {starsText(stars)} owned</li> : null}
          </ul>
          <button type="button" onClick={onFit}>Fit parts to {starsText(stars)} caps</button>
        </div>
      ) : null}
    </section>
  );
}

export function UpgradeStatusSection({options, onApply}) {
  const available = options.some((option) => option.ok);
  return (
    <section className="cb-status" aria-label="Upgrade status">
      <h3>Upgrade status</h3>
      <div className="cb-status-chips" role="group" aria-label="Upgrade status options">
        {options.map((option) => (
          <button
            key={option.kind}
            type="button"
            disabled={!option.ok}
            title={option.ok ? 'Fills the draft only — nothing is saved until Save configuration' : option.reason}
            onClick={() => onApply(option.kind)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {available ? null : (
        <p className="muted cb-preset-note">Unavailable: {[...new Set(options.map((option) => option.reason))].join('; ')}.</p>
      )}
    </section>
  );
}

function EipControls({row, error, onSetCount}) {
  if (row.state === 'na') {
    return <span className="config-na" title="Catalog defines 0 EIP slots at owned stars">N/A · no EIP slots</span>;
  }
  const missing = row.state === 'applicable' && row.installed != null && !error
    ? row.slots.filter(({status}) => status === 'missing').length
    : 'unknown';
  return (
    <div className="cb-eip-controls">
      <div className="cb-stepper">
        <button
          type="button"
          aria-label={`Decrease ${row.label} EIPs`}
          disabled={row.installed == null || row.installed <= 0}
          onClick={() => onSetCount(row.attribute, row.installed - 1)}
        >−</button>
        <input
          aria-label={`${row.label} EIP count`}
          aria-invalid={error ? true : undefined}
          inputMode="numeric"
          placeholder="unknown"
          value={row.text}
          onChange={(event) => onSetCount(row.attribute, event.target.value)}
        />
        <button
          type="button"
          aria-label={`Increase ${row.label} EIPs`}
          disabled={row.limit != null && row.installed != null && row.installed >= row.limit}
          onClick={() => onSetCount(row.attribute, (row.installed ?? 0) + 1)}
        >+</button>
      </div>
      <div className="cb-slot-info">
        <small className="muted">{row.limit == null ? 'Slot cap unknown' : `${row.limit} available`} · missing {missing}</small>
        {row.slots.length ? (
          <div className="cb-chips" role="group" aria-label={`${row.label} EIP slots`}>
            {row.slots.map((slot) => (
              <button
                key={slot.index}
                type="button"
                className="cb-chip"
                data-status={slot.status}
                aria-label={`${row.label} EIP slot ${slot.index}: ${slot.status}`}
                aria-pressed={slot.status === 'installed'}
                title={slot.status === 'installed' ? 'Installed — click to remove from here' : 'Click to record installed up to this slot'}
                onClick={() => onSetCount(row.attribute, row.installed === slot.index ? slot.index - 1 : slot.index)}
              >
                {slot.status === 'installed' ? '■' : slot.status === 'missing' ? '□' : '?'}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {error ? <small role="alert" className="config-error">{error}</small> : null}
    </div>
  );
}

export function EipSection({rows, overall, partErrors, onSetCount, ownedStars}) {
  return (
    <section className="cb-attributes" aria-label="Epic imports">
      <h3>Epic imports (EIPs)</h3>
      <p className="cb-eip-total" data-exact={overall.exact ? 'true' : 'false'}>
        {starsText(ownedStars)} owned · {eipOverallText(overall)}
      </p>
      <ul className="cb-eip-list" role="list">
        {rows.map((row) => (
          <li key={row.attribute} className="cb-eip-row" data-attribute={row.attribute} data-state={row.state}>
            <h4>{row.label}</h4>
            <span className="cb-installed-max" data-state={row.installedMax.state} title="Installed / available at owned stars">
              {row.installedMax.text}
            </span>
            <EipControls row={row} error={partErrors[`${row.attribute}.epic`]} onSetCount={onSetCount} />
          </li>
        ))}
      </ul>
      <p className="cb-legend muted">
        <span className="cb-chip cb-chip-legend" data-status="installed">■</span> installed{' '}
        <span className="cb-chip cb-chip-legend" data-status="missing">□</span> missing{' '}
        <span className="cb-chip cb-chip-legend" data-status="unknown">?</span> not recorded · blank = unknown, 0 = none installed
      </p>
    </section>
  );
}

function buildCell(build, key) {
  if (build.state === 'validated') return fmt(build.value, key);
  if (build.state === 'endpoint') {
    return (
      <>
        {fmt(build.value, key)}{' '}
        <small className="muted" title={build.label}>endpoint</small>
      </>
    );
  }
  return buildStatText(build);
}

const MODE_LABELS = {
  calculated: 'Calculated',
  imported: 'Imported',
  manual: 'Manual',
};

/** Display mode is independent of catalog policy. Switching modes does not write. */
export function PerformanceSourceSection({mode, onChange, importedSummary, manualEditor}) {
  return (
    <section className="cb-perf-source" aria-label="Performance source">
      <h3>Performance source</h3>
      <div className="cb-status-chips" role="radiogroup" aria-label="Performance source mode">
        {PERFORMANCE_MODES.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            className={mode === value ? 'primary' : undefined}
            onClick={() => onChange(value)}
          >
            {MODE_LABELS[value]}
          </button>
        ))}
      </div>
      <p className="muted cb-perf-source-note">
        Catalog policy stays separate. Calculated is a Custom Build preview only — not Collection/Auto/Compare rank.
        Imported values are retained independently. Manual entry does not require an in-game observation declaration.
        Optional in-game confirmation remains a separate attestation on save.
      </p>
      {mode === 'imported' ? <p className="muted" role="status">{importedSummary}</p> : null}
      {mode === 'manual' ? manualEditor : null}
    </section>
  );
}

export function ReferenceRankSection({rank}) {
  if (!rank) return null;
  if (rank.status === 'withheld') {
    return (
      <section className="cb-ref-rank" aria-label="Reference-calculated rank" data-status="withheld">
        <h3>Reference-calculated rank</h3>
        <p className="muted">
          {rank.invalid_configuration ? 'Invalid configuration for A9Garage reference rank.' : 'Reference rank unavailable.'}
        </p>
        <ul className="cb-ref-rank-reasons">
          {rank.reasons.map((reason) => (
            <li key={reason}>{referenceRankReasonText(reason)}</li>
          ))}
        </ul>
        {rank.conflicts?.length ? (
          <ul className="cb-conflicts">
            {rank.conflicts.map((conflict) => (
              <li key={`${conflict.attribute}.${conflict.kind}.${conflict.code}`}>
                {ATTRIBUTE_LABELS[conflict.attribute] || conflict.attribute} {conflict.kind}: installed {conflict.installed}
                {conflict.limit != null ? ` · unlock/cap ${conflict.limit}` : ''}
                {conflict.stage != null ? ` at stage ${conflict.stage}` : ''}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="muted">{rank.disclosure}</p>
      </section>
    );
  }
  return (
    <section className="cb-ref-rank" aria-label="Reference-calculated rank" data-status="calculated">
      <h3>Reference-calculated rank</h3>
      <dl className="cb-ref-rank-totals">
        <div><dt>Build rank</dt><dd>{rank.predicted_rank}</dd></div>
        <div><dt>Gold-max target</dt><dd>{rank.target_rank ?? '—'}</dd></div>
        <div><dt>Remaining rank gain</dt><dd>{rank.remaining_rank_gain ?? '—'}</dd></div>
      </dl>
      <div className="compare-scroll">
        <table className="config-compare">
          <thead>
            <tr>
              <th>Attribute</th>
              <th>Per-EIP rank</th>
              <th>Installed EIP rank</th>
              <th>Remaining EIP rank</th>
            </tr>
          </thead>
          <tbody>
            {Object.keys(ATTRIBUTE_LABELS).map((attribute) => {
              const per = rank.per_eip?.[attribute];
              const installed = rank.installed_rank?.[attribute];
              return (
                <tr key={attribute}>
                  <th scope="row">{ATTRIBUTE_LABELS[attribute]}</th>
                  <td>{per ? `+${per.value}` : '—'}</td>
                  <td>{installed ? installed.epic_installed_rank : '—'}</td>
                  <td>{installed ? installed.epic_remaining_rank : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted">{rank.disclosure} · rank_validated unset.</p>
    </section>
  );
}

/** Endpoints are labeled references; the build stat stays unknown unless supported or estimated. */
export function BuildPerformanceSection({rows, estimateOn, onEstimateToggle}) {
  const first = rows[0];
  const estimateReason = rows.find((row) => row.estimateReason)?.estimateReason ?? null;
  const showGold = first?.goldMax != null;
  return (
    <section className="cb-performance" aria-label="Build performance">
      <h3>Build performance</h3>
      <label className="config-write">
        <input type="checkbox" checked={estimateOn} onChange={(event) => onEstimateToggle(event.target.checked)} />{' '}
        Show planning estimates for partial EIP builds (off by default — approximate only)
      </label>
      <div className="compare-scroll">
        <table className="config-compare cb-performance-table">
          <thead>
            <tr>
              <th>Attribute</th>
              <th>Installed/max</th>
              <th>Missing</th>
              <th>Configured build</th>
              <th>Rank ref / EIP</th>
              <th>Published no-EIP</th>
              <th>{first?.endpoint.label ?? 'Published full-EIP'}</th>
              {showGold ? <th>{first.goldMax.label}</th> : null}
              <th>Remaining to full-EIP</th>
              {estimateOn ? <th>Est. per EIP</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const key = STAT_KEY_BY_ATTRIBUTE[row.attribute];
              const rankRef = row.rankReference;
              return (
                <tr key={row.attribute} data-perf={row.attribute} data-build={row.build.state}>
                  <th scope="row">{row.label}</th>
                  <td>{row.installedMax.text}</td>
                  <td>{row.installedMax.state === 'na' ? 'N/A' : countText(row.missing)}</td>
                  <td>{buildCell(row.build, key)}</td>
                  <td title={rankRef?.label}>
                    {row.installedMax.state === 'na'
                      ? 'N/A'
                      : rankRef == null
                        ? '—'
                        : `+${rankRef.value}`}
                    {rankRef ? <small className="muted"> {rankRef.label}</small> : null}
                  </td>
                  <td>{row.noEipEndpoint == null ? '—' : fmt(row.noEipEndpoint, key)}</td>
                  <td>{fmt(row.endpoint.value, key)}</td>
                  {showGold ? <td>{fmt(row.goldMax.value, key)}</td> : null}
                  <td>
                    {row.installedMax.state === 'na'
                      ? 'N/A'
                      : row.missingGain == null
                        ? 'Unknown'
                        : fmt(row.missingGain, key)}
                  </td>
                  {estimateOn ? <td>{row.perEip.state === 'estimate' ? fmt(row.perEip.value, key) : row.perEip.state === 'na' ? 'N/A' : 'withheld'}</td> : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted cb-performance-note">
        Published no-EIP and full-EIP columns are catalog endpoints, not your live car. Configured build shows a
        matching endpoint when regulars are complete at 0 or full EIP; partial EIP stays Unknown until you enable
        planning estimates. Estimates use equal increments between those endpoints and are approximate planning aids —
        not exact per-EIP effects. Rank ref / EIP is informational only. Estimates stay off unless you turn them on.
      </p>
      {estimateOn ? (
        <div className="cb-estimate-note" role="status">
          <strong>Planning estimate (approximate)</strong> — equal-increment between published no-EIP and full-EIP
          endpoints. Does not replace imported, manual, or in-game observed values.
          {estimateReason ? <> {estimateReasonText(estimateReason)}</> : null}
        </div>
      ) : null}
    </section>
  );
}

function eipRemainingText(eip) {
  if (!eip || eip.missing == null) return 'Remaining EIPs: unknown';
  const cost = eip.credits == null ? 'EIP credits unknown' : `${credits(eip.credits)} EIP credits`;
  return `Remaining EIPs: ${eip.missing} · ${cost}`;
}

/** Dual cost targets from the draft's installed counts. Unknown stays unknown. */
export function CostPanel({parts, reference, ownedStars}) {
  const current = customBuildRemaining(parts, reference, {target: 'current_stars', ownedStars});
  const gold = customBuildRemaining(parts, reference, {target: 'gold_max', ownedStars});
  const future = gold.futureParts;
  const goldImports = gold.complete ? {
    common: gold.parts.common + future.common,
    rare: gold.parts.rare + future.rare,
    epic: gold.parts.epic + future.epic,
  } : null;
  const targets = [
    {label: 'Finish current owned stars', result: current, imports: current.parts},
    {label: 'Reach full gold-max', result: gold, imports: goldImports},
  ];
  return (
    <section className="cb-cost" aria-label="Cost targets">
      <h3>Cost</h3>
      <dl className="cb-cost-totals">
        {targets.map(({label, result, imports}) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {credits(result.credits)} credits · Imports remaining: {importParts(imports)}
              {!result.complete && result.eip?.missing != null ? (
                <>
                  <br />
                  <span className="muted">{eipRemainingText(result.eip)} (EIP subtotal only — not a complete total)</span>
                </>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
      <details className="cb-cost-details">
        <summary>Cost details</summary>
        {targets.map(({label, result}) => (
          <p key={label}>
            <strong>{label}:</strong> {result.disclosure}
            {result.eip?.disclosure ? <> {result.eip.disclosure}</> : null}
          </p>
        ))}
        <p className="cb-future">
          Future slots (need more than {ownedStars ?? '?'}★):{' '}
          {future?.common == null ? 'unknown' : `${importParts(future)} · ${credits(future.credits)} credits`}
          {future?.common === 0 && future.rare === 0 && future.epic === 0 ? ' (none — all slots are installable now)' : ''}
        </p>
      </details>
    </section>
  );
}

function ObservedField({stat, label = 'Observed', observation}) {
  const {input} = OBSERVATION_BY_KEY[stat];
  const error = observation.errors[stat];
  return (
    <label className="cb-field">
      <span className="cb-field-label">{label}</span>
      <input
        aria-label={input}
        aria-invalid={error ? true : undefined}
        inputMode={stat === 'rank' ? 'numeric' : 'decimal'}
        placeholder="unknown"
        value={observation.text[stat]}
        onChange={(event) => observation.onChange(stat, event.target.value)}
      />
      {error ? <small role="alert" className="config-error">{error}</small> : null}
    </label>
  );
}

function Readout({label, value, title}) {
  return (
    <div className="cb-field" title={title}>
      <span className="cb-field-label">{label}</span>
      <span>{value}</span>
    </div>
  );
}

/** Observed in-game numbers. Independent of the configuration draft; recorded only from the save confirmation. */
export function ObservationsSection({observation, targets}) {
  const atMax = targets.ownedStars != null && targets.ownedStars === targets.maxStars;
  const endpointLabel = `Gap to ${starsText(targets.ownedStars)} endpoint`;
  return (
    <details className="cb-observations" aria-label="Performance observations">
      <summary>Performance observations</summary>
      <p className="muted cb-source">Observation source: <strong>{observation.sourceLabel}</strong></p>
      <div className="cb-observe-rank"><ObservedField stat="rank" label="Observed rank" observation={observation} /></div>
      <ul className="cb-observe-list" role="list">
        {ATTRIBUTES.map((attribute) => {
          const key = STAT_KEY_BY_ATTRIBUTE[attribute];
          return (
            <li key={attribute} className="cb-observe-row" data-observe={attribute}>
              <h4>{ATTRIBUTE_LABELS[attribute]}{key === 'top_speed_mph' ? <small className="muted"> (mph)</small> : null}</h4>
              <ObservedField stat={key} observation={observation} />
              <Readout
                label={endpointLabel}
                value={fmtGap(observedGap(observation.values, targets.currentStar, key), key)}
                title="Full-EIP endpoint at owned stars minus observed; not attributed to missing EIPs"
              />
              {atMax ? null : (
                <Readout
                  label="Gap to gold-max"
                  value={fmtGap(observedGap(observation.values, targets.goldMax, key), key)}
                  title="Gold-max endpoint minus observed"
                />
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted cb-observation-note">
        Observed values are recorded only when you confirm, while saving, that they were freshly observed in-game for this configuration.
        Saved as an operator draft — never marked verified. Imported rank and tracker captures are not overwritten.
      </p>
    </details>
  );
}

function observedSummary(values) {
  const parts = OBSERVATION_FIELDS
    .filter(({key}) => values[key] != null)
    .map(({key, label}) => `${label} ${fmt(values[key], key)}`);
  return parts.length ? parts.join(' · ') : 'none entered';
}

/**
 * Option A save confirmation. Writes nothing itself; `onConfirm` runs the single save.
 * Observations are recorded only when `record` is explicitly checked.
 */
export function SaveConfirmation({
  changes, limits, observation, record, onRecord, staleSavedObservation, onBack, onConfirm,
  manualChanged = false,
}) {
  const eip = changes.eip.filter((row) => limits?.[row.attribute]?.epic !== 0);
  const canRecord = observation.ok && observation.hasValue;
  const canConfirm = changes.changed || record || manualChanged;
  return (
    <section className="cb-confirm" role="group" aria-label="Confirm save">
      <h3>Save configuration?</h3>
      <ul className="cb-confirm-summary">
        <li>
          Owned stars: {changes.stars.changed
            ? `${starsText(changes.stars.before)} → ${starsText(changes.stars.after)}`
            : `${starsText(changes.stars.after)} (unchanged)`}
        </li>
        {eip.map((row) => {
          const limit = limits?.[row.attribute]?.epic;
          return (
            <li key={row.attribute}>
              {ATTRIBUTE_LABELS[row.attribute]} EIPs: {countText(row.before)} → {installedMaxDisplay(row.after, limit).text}
            </li>
          );
        })}
        {changes.regular.length ? (
          <li>
            <details>
              <summary>{changes.regular.length} regular upgrade field{changes.regular.length === 1 ? '' : 's'} changed</summary>
              <ul>
                {changes.regular.map((row) => (
                  <li key={`${row.attribute}.${row.kind}`}>
                    {ATTRIBUTE_LABELS[row.attribute]} {row.kind}: {countText(row.before)} → {countText(row.after)}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ) : null}
        {changes.profile.changed ? (
          <li>Reference profile (Advanced): {starsText(changes.profile.before)} → {starsText(changes.profile.after)}</li>
        ) : null}
        {changes.changed ? null : <li>No configuration changes.</li>}
        {manualChanged ? <li>Manual performance: save user-entered values (independent of observations).</li> : null}
      </ul>
      <label className="config-write cb-freshness">
        <input type="checkbox" checked={record} disabled={!canRecord} onChange={(event) => onRecord(event.target.checked)} />{' '}
        Record observed values ({observedSummary(observation.values)}) — I confirm they were freshly observed in-game for this configuration.
      </label>
      {!canRecord ? (
        <p className="muted">
          {observation.ok ? 'No observed values entered.' : 'Fix the observed values in Performance observations to record them.'}
        </p>
      ) : null}
      {canRecord && observation.freshnessRequired && !observation.edited ? (
        <p className="cb-stale">These prefilled values were observed for the previous configuration. Record them only if you re-checked them in-game.</p>
      ) : null}
      <p className="cb-confirm-observation" role="status">
        {record
          ? 'Observations will be recorded as an operator draft (never verified).'
          : 'Observations will not be recorded.'}
        {!record && observation.edited ? ' Your edited observed values will not be saved.' : ''}
        {!record && staleSavedObservation ? ' Your saved observation will be kept but marked stale.' : ''}
        {manualChanged
          ? (record
            ? ' Manual performance will also be saved in its own channel.'
            : ' Manual performance will be saved without requiring in-game confirmation.')
          : ''}
      </p>
      <div className="cb-save-buttons">
        <button type="button" onClick={onBack}>Back to editing</button>
        <button type="button" className="primary" disabled={!canConfirm} onClick={onConfirm}>Confirm save</button>
      </div>
    </section>
  );
}
