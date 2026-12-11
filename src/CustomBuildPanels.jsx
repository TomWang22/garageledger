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

function EipControls({row, error, onSetCount}) {
  if (row.state === 'na') {
    return <span className="config-na" title="Catalog defines 0 EIP slots at owned stars">N/A · no EIP slots</span>;
  }
  const missing = row.state === 'applicable' && row.installed != null && !error
    ? row.slots.filter(({status}) => status === 'missing').length
    : 'unknown';
  return (
    <div className="cb-eip-controls">
      <label className="cb-field">
        <span className="cb-field-label">Installed EIPs</span>
        <input
          aria-label={`${row.label} EIP count`}
          aria-invalid={error ? true : undefined}
          inputMode="numeric"
          placeholder="unknown"
          value={row.text}
          onChange={(event) => onSetCount(row.attribute, event.target.value)}
        />
      </label>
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

function AttributeRows({rows, overall, partErrors, onSetCount, targets, observation, estimate}) {
  const sharedGoldTarget = targets.goldMax && targets.ownedStars === targets.maxStars
    && ATTRIBUTES.every((attribute) => {
      const key = STAT_KEY_BY_ATTRIBUTE[attribute];
      return targets.currentStar?.[key] === targets.goldMax[key];
    });
  const showGold = targets.goldMax != null && !sharedGoldTarget;
  return (
    <section className="cb-attributes" aria-label="Epic imports and observed performance">
      <div className="cb-attribute-toolbar">
        <div>
          <h3>Epic imports &amp; observed performance</h3>
          <p className="cb-eip-total" data-exact={overall.exact ? 'true' : 'false'}>
            {targets.ownedStars ?? '?'}★ owned · {eipOverallText(overall)}
          </p>
        </div>
        <ObservedField stat="rank" label="Observed rank" observation={observation} />
      </div>
      <p className="muted cb-source">Observation source: <strong>{observation.sourceLabel}</strong></p>
      <ul className="cb-attribute-list" role="list" data-gold={showGold} data-estimate={estimate != null}>
        {rows.map((row) => {
          const key = STAT_KEY_BY_ATTRIBUTE[row.attribute];
          const estimatedRow = estimate?.attributes[row.attribute];
          return (
            <li key={row.attribute} className="cb-attribute-row" data-attribute={row.attribute} data-state={row.state}>
              <h4>{row.label}{key === 'top_speed_mph' ? <small className="muted"> (mph)</small> : null}</h4>
              <EipControls row={row} error={partErrors[`${row.attribute}.epic`]} onSetCount={onSetCount} />
              <ObservedField stat={key} observation={observation} />
              <Readout
                label={sharedGoldTarget ? 'Current-star / gold-max' : 'Current-star'}
                value={fmt(targets.currentStar?.[key], key)}
                title="Catalog full-EIP target at owned stars"
              />
              {showGold ? <Readout label="Gold-max" value={fmt(targets.goldMax[key], key)} title="Catalog full gold-max target" /> : null}
              <Readout
                label="Observed gap"
                value={fmtGap(observedGap(observation.values, targets.currentStar, key), key)}
                title="Current-star target minus observed; not an estimate of EIP effects"
              />
              {estimate ? (
                <Readout
                  label="Estimated per EIP"
                  value={row.state === 'na' ? 'N/A' : estimatedRow ? fmt(estimatedRow.estimatedPerEip, key) : 'withheld'}
                  title="Experimental equal-increment estimate (unvalidated)"
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="cb-legend muted">
        <span className="cb-chip cb-chip-legend" data-status="installed">■</span> installed{' '}
        <span className="cb-chip cb-chip-legend" data-status="missing">□</span> missing{' '}
        <span className="cb-chip cb-chip-legend" data-status="unknown">?</span> not recorded · blank EIP count = unknown, 0 = none installed
      </p>
      {estimate ? (
        <div className="cb-estimate-note" role="status">
          <strong>{estimate.label}</strong> — not validated effects; never replaces observed, exact, or verified values.
          {estimate.ok ? null : <> {estimateReasonText(estimate.reason)}</>}
        </div>
      ) : null}
      {observation.freshnessRequired ? (
        <p className="cb-stale muted" role="status">
          Parts or profile changed after this observation. Reconfirm the values before saving them for the new configuration.
        </p>
      ) : null}
      <label className="config-write cb-freshness">
        <input
          type="checkbox"
          checked={observation.freshnessConfirmed}
          onChange={(event) => observation.onFreshness(event.target.checked)}
        />{' '}
        I confirm these values were freshly observed in-game for this configuration.
      </label>
      <p className="muted cb-observation-note">Saved as an operator draft — never marked verified. Imported rank and tracker captures are not overwritten.</p>
    </section>
  );
}

function EstimateCells({row, stat}) {
  if (!row) return <><td>withheld</td><td>—</td><td>—</td></>;
  return (
    <>
      <td>{fmt(row.estimatedStat, stat)}</td>
      <td>{fmt(row.estimatedMissingGain, stat)}</td>
      <td>{fmt(row.estimatedPerEip, stat)}</td>
    </>
  );
}

function ReferenceDetails({targets, observed, plan, estimate, onEstimateToggle, children}) {
  const calculated = plan && (plan.outcome === 'exact' || plan.outcome === 'installed') ? plan.stats : null;
  const rows = [
    {key: 'rank', label: 'Rank', attribute: null},
    ...ATTRIBUTES.map((attribute) => ({key: STAT_KEY_BY_ATTRIBUTE[attribute], label: ATTRIBUTE_LABELS[attribute], attribute})),
  ];
  return (
    <details className="cb-reference">
      <summary>Reference details</summary>
      <label className="config-write">
        <input
          type="checkbox"
          checked={estimate != null}
          onChange={(event) => onEstimateToggle(event.target.checked)}
        />{' '}
        Show experimental estimate (off by default)
      </label>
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
              {estimate ? <><th>Estimated value</th><th>Est. missing EIP gain</th><th>Est. per EIP</th></> : null}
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
                {estimate ? (row.attribute ? <EstimateCells row={estimate.attributes[row.attribute]} stat={row.key} /> : <><td>never estimated</td><td>—</td><td>—</td></>) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Observed gap = reference − observed. It is not the same as missing-EIP gain and is not attributed to missing EIPs.
        {targets.currentStar ? '' : ' No current-star full-EIP endpoint in the catalog.'}
      </p>
      {children}
    </details>
  );
}

/** Dual cost targets from the draft's installed counts. Unknown stays unknown. */
function CostPanel({parts, reference, ownedStars}) {
  const current = customBuildRemaining(parts, reference, {target: 'current_stars', ownedStars});
  const gold = customBuildRemaining(parts, reference, {target: 'gold_max', ownedStars});
  const targets = [
    {label: 'Finish current owned stars', result: current},
    {label: 'Reach full gold-max', result: gold},
  ];
  const future = gold.futureParts;
  return (
    <section className="cb-cost" aria-label="Cost targets">
      <h3>Cost</h3>
      <dl className="cb-cost-totals">
        {targets.map(({label, result}) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{credits(result.credits)} credits · {importParts(result.parts)} imports</dd>
          </div>
        ))}
      </dl>
      <details className="cb-cost-details">
        <summary>Cost details</summary>
        {targets.map(({label, result}) => <p key={label}><strong>{label}:</strong> {result.disclosure}</p>)}
        <p className="cb-future">
          Future slots (need more than {ownedStars ?? '?'}★):{' '}
          {future?.common == null ? 'unknown' : `${importParts(future)} · ${credits(future.credits)} credits`}
          {future?.common === 0 && future.rare === 0 && future.epic === 0 ? ' (none — all slots are installable now)' : ''}
        </p>
      </details>
    </section>
  );
}

export function CustomBuildPanel({
  car, reference, targets, plan, draft, limits, parts,
  rows, overall, partErrors, onSetCount, observation, children,
}) {
  const [estimateOn, setEstimateOn] = useState(false);
  const estimate = estimateOn ? estimateCustomBuildStats({
    reference,
    ownedStars: targets.ownedStars,
    installedEpics: Object.fromEntries(Object.entries(draftEpicCounts(draft)).filter(([, value]) => value != null)),
    enabled: true,
    modifiers: {
      evo: car.raw?.evo === true,
      oc: car.raw?.oc === true,
      regularsComplete: regularsCompleteInDraft(limits, draft),
    },
  }) : null;
  return (
    <>
      <AttributeRows
        rows={rows}
        overall={overall}
        partErrors={partErrors}
        onSetCount={onSetCount}
        targets={targets}
        observation={observation}
        estimate={estimate}
      />
      <CostPanel parts={parts} reference={reference} ownedStars={targets.ownedStars} />
      <ReferenceDetails
        targets={targets}
        observed={observation.values}
        plan={plan}
        estimate={estimate}
        onEstimateToggle={setEstimateOn}
      >
        {children}
      </ReferenceDetails>
    </>
  );
}
