import React, {useState} from 'react';
import {estimateCustomBuildStats} from './custom-build-estimate.js';
import {customBuildRemaining} from './custom-build-costs.js';
import {
  ATTRIBUTE_LABELS,
  OBSERVATION_FIELDS,
  STAT_KEY_BY_ATTRIBUTE,
  draftEpicCounts,
  estimateReasonText,
  eipOverallText,
  observedGap,
  regularsCompleteInDraft,
} from './custom-build-view.js';
import {metrics} from './model.js';

const PRECISION = Object.fromEntries(metrics.map(([key, , precision]) => [key, precision]));
const ATTRIBUTES = Object.keys(STAT_KEY_BY_ATTRIBUTE);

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

/** Per-attribute installed / missing / unknown slot chips plus independent count editors. */
export function EipPanel({rows, overall, ownedStars, errors, onSetCount}) {
  return (
    <section className="cb-eip" aria-label="EIP installed slots">
      <h3>Epic imports @ {ownedStars ?? '?'}★ (owned)</h3>
      <div className="cb-eip-grid">
        {rows.map((row) => (
          <div key={row.attribute} className="cb-eip-row" data-attribute={row.attribute} data-state={row.state}>
            <div className="cb-eip-head">
              <strong>{row.label}</strong>
              <span className="cb-eip-count">
                {row.state === 'na' ? 'N/A' : `${row.installed ?? '?'}/${row.limit ?? '?'}`}
              </span>
            </div>
            {row.state === 'na' ? (
              <span className="config-na" title="Catalog defines 0 EIP slots at owned stars">N/A · no EIP slots</span>
            ) : (
              <>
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
                  {row.state === 'unknown_limit' ? <small className="muted">slot cap unknown</small> : null}
                </div>
                <label className="cb-eip-input">
                  <span className="muted">Installed</span>
                  <input
                    aria-label={`${row.label} EIP count`}
                    aria-invalid={errors[`${row.attribute}.epic`] ? true : undefined}
                    inputMode="numeric"
                    placeholder="unknown"
                    value={row.text}
                    onChange={(event) => onSetCount(row.attribute, event.target.value)}
                  />
                </label>
                {errors[`${row.attribute}.epic`] ? <small role="alert" className="config-error">{errors[`${row.attribute}.epic`]}</small> : null}
              </>
            )}
          </div>
        ))}
      </div>
      <p className="cb-eip-total" data-exact={overall.exact ? 'true' : 'false'}>{eipOverallText(overall)}</p>
      <p className="cb-legend muted">
        <span className="cb-chip cb-chip-legend" data-status="installed">■</span> installed{' '}
        <span className="cb-chip cb-chip-legend" data-status="missing">□</span> missing{' '}
        <span className="cb-chip cb-chip-legend" data-status="unknown">?</span> not recorded · blank = unknown, 0 = none installed
      </p>
    </section>
  );
}

/** Independently editable observed performance. Never fed by parts edits or reference numbers. */
export function PerformancePanel({text, errors, sourceLabel, freshnessRequired, freshnessConfirmed, calculated, onChange, onFreshness}) {
  return (
    <section className="cb-performance" aria-label="Current performance (observed)">
      <h3>Current performance (observed)</h3>
      <p className="muted cb-source">Source: <strong>{sourceLabel}</strong></p>
      <div className="cb-observed-grid">
        {OBSERVATION_FIELDS.map(({key, label, input}) => (
          <label key={key} className="cb-observed-field">
            <span>{label}</span>
            <input
              aria-label={input}
              aria-invalid={errors[key] ? true : undefined}
              inputMode="decimal"
              placeholder="unknown"
              value={text[key]}
              onChange={(event) => onChange(key, event.target.value)}
            />
            <small className="muted">Calculated: {calculated[key] == null ? 'unsupported' : fmt(calculated[key], key)}</small>
            {errors[key] ? <small role="alert" className="config-error">{errors[key]}</small> : null}
          </label>
        ))}
      </div>
      {freshnessRequired ? (
        <p className="cb-stale muted" role="status">
          Parts or profile changed after this observation. Reconfirm the values before saving them for the new configuration.
        </p>
      ) : null}
      <label className="config-write cb-freshness">
        <input
          type="checkbox"
          checked={freshnessConfirmed}
          onChange={(event) => onFreshness(event.target.checked)}
        />{' '}
        I confirm these values were freshly observed in-game for this configuration.
      </label>
      <p className="muted">Saved as an operator draft — never marked verified. Imported rank and tracker captures are not overwritten.</p>
    </section>
  );
}

function EstimateCells({estimate, attribute}) {
  const row = estimate.ok ? estimate.attributes[attribute] : null;
  const key = STAT_KEY_BY_ATTRIBUTE[attribute];
  if (!row) return <><td>withheld</td><td>—</td><td>—</td></>;
  return (
    <>
      <td><span className="cb-estimate-chip">estimate</span> {fmt(row.estimatedStat, key)}</td>
      <td><span className="cb-estimate-chip">estimate</span> {fmt(row.estimatedMissingGain, key)}</td>
      <td><span className="cb-estimate-chip">estimate</span> {fmt(row.estimatedPerEip, key)}</td>
    </>
  );
}

/**
 * Collapsed by default. Reference endpoints, observed gap, and the optional equal-increment
 * estimate (off by default, never replaces observed values, no rank estimate).
 */
export function ReferenceDetails({car, reference, targets, observed, plan, draft, limits, children}) {
  const [estimateOn, setEstimateOn] = useState(false);
  const calculated = plan && (plan.outcome === 'exact' || plan.outcome === 'installed') ? plan.stats : null;
  const estimate = estimateCustomBuildStats({
    reference,
    ownedStars: targets.ownedStars,
    installedEpics: Object.fromEntries(Object.entries(draftEpicCounts(draft)).filter(([, value]) => value != null)),
    enabled: estimateOn,
    modifiers: {
      evo: car.raw?.evo === true,
      oc: car.raw?.oc === true,
      regularsComplete: regularsCompleteInDraft(limits, draft),
    },
  });
  const rows = [
    {key: 'rank', label: 'Rank', attribute: null},
    ...ATTRIBUTES.map((attribute) => ({key: STAT_KEY_BY_ATTRIBUTE[attribute], label: ATTRIBUTE_LABELS[attribute], attribute})),
  ];
  return (
    <details className="cb-reference">
      <summary>Reference details</summary>
      <div className="compare-scroll">
        <table className="config-compare cb-reference-table">
          <thead>
            <tr>
              <th>Stat</th>
              <th>Observed</th>
              <th>Calculated</th>
              <th>Current-star full-EIP target</th>
              <th>Gold-max target</th>
              <th>Observed gap · current-star</th>
              <th>Observed gap · gold-max</th>
              {estimateOn ? <><th>Estimated value</th><th>Est. missing EIP gain</th><th>Est. per EIP</th></> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} data-stat={row.key}>
                <th scope="row">{row.label}</th>
                <td>{fmt(observed[row.key], row.key)}</td>
                <td>{calculated?.[row.key] == null ? 'unsupported' : fmt(calculated[row.key], row.key)}</td>
                <td>{fmt(targets.currentStar?.[row.key], row.key)}</td>
                <td>{fmt(targets.goldMax?.[row.key], row.key)}</td>
                <td>{fmtGap(observedGap(observed, targets.currentStar, row.key), row.key)}</td>
                <td>{fmtGap(observedGap(observed, targets.goldMax, row.key), row.key)}</td>
                {estimateOn ? (row.attribute ? <EstimateCells estimate={estimate} attribute={row.attribute} /> : <><td>never estimated</td><td>—</td><td>—</td></>) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Observed gap = reference − observed. It is not the same as missing-EIP gain and is not attributed to missing EIPs.
        {targets.currentStar ? '' : ' No current-star full-EIP endpoint in the catalog.'}
      </p>
      <label className="config-write">
        <input
          type="checkbox"
          checked={estimateOn}
          onChange={(event) => setEstimateOn(event.target.checked)}
        />{' '}
        Show experimental estimate (off by default)
      </label>
      {estimateOn ? (
        <div className="cb-estimate-note" role="status">
          <strong>{estimate.label}</strong> — not validated effects; never replaces observed, exact, or verified values.
          {estimate.ok ? null : <> {estimateReasonText(estimate.reason)}</>}
        </div>
      ) : null}
      {children}
    </details>
  );
}

function CostBlock({title, result, ownedStars, showFuture}) {
  return (
    <div className="cb-cost-block">
      <h4>{title}</h4>
      <dl className="config-facts config-remaining">
        <div><dt>Credits</dt><dd>{credits(result.credits)}</dd></div>
        <div><dt>Import parts</dt><dd>{importParts(result.parts)}</dd></div>
      </dl>
      {showFuture ? (
        <p className="cb-future">
          Future slots (need more than {ownedStars}★):{' '}
          {result.futureParts?.common == null
            ? 'unknown'
            : `${importParts(result.futureParts)} · ${credits(result.futureParts.credits)} credits`}
          {result.futureParts?.common === 0 && result.futureParts.rare === 0 && result.futureParts.epic === 0
            ? ' (none — all slots are installable now)'
            : ''}
        </p>
      ) : null}
      <p className="muted">{result.disclosure}</p>
    </div>
  );
}

/** Dual cost targets from the draft's installed counts. Unknown stays unknown. */
export function CostPanel({parts, reference, ownedStars}) {
  const current = customBuildRemaining(parts, reference, {target: 'current_stars', ownedStars});
  const gold = customBuildRemaining(parts, reference, {target: 'gold_max', ownedStars});
  return (
    <section className="cb-cost" aria-label="Cost targets">
      <h3>Cost</h3>
      <div className="cb-cost-grid">
        <CostBlock title="Finish current owned stars" result={current} ownedStars={ownedStars} showFuture={false} />
        <CostBlock title="Reach full gold-max" result={gold} ownedStars={ownedStars} showFuture />
      </div>
    </section>
  );
}
