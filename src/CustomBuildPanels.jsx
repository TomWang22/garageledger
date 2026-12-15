import React from 'react';
import {formatCredits, formatRank, formatStat, formatStatDelta, statPresentation} from './asphalt-format.js';
import {customBuildRemaining} from './custom-build-costs.js';
import {
  ATTRIBUTE_LABELS,
  OBSERVATION_FIELDS,
  STAT_KEY_BY_ATTRIBUTE,
  buildStatText,
  eipOverallText,
  installedMaxDisplay,
  observedGap,
} from './custom-build-view.js';
import {PERFORMANCE_MODES} from './performance-source.js';
import {referenceRankReasonText} from './reference-rank.js';
import {evoReasonLabel} from './evo-reasons.js';

const ATTRIBUTES = Object.keys(STAT_KEY_BY_ATTRIBUTE);
const OBSERVATION_BY_KEY = Object.fromEntries(OBSERVATION_FIELDS.map((field) => [field.key, field]));

function fmt(value, key) {
  return formatStat(key, value, {unit: false}) ?? '—';
}

function fmtGap(value, key) {
  const delta = formatStatDelta(key, value);
  if (!delta) return '—';
  return delta.text.replace('-', '−');
}

function credits(value) {
  if (value == null) return 'unknown';
  return formatCredits(value, {style: 'full'})?.text ?? 'unknown';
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

/**
 * Single installed-package control (merges the former Upgrade status row):
 * Stock · 1★…owned packages · Maxed without EIPs · Maxed with custom EIPs · Custom.
 * Explicit pick may fill compatible component counts; never infers from rank.
 */
export function InstalledPackageSection({
  options,
  packageChoice,
  packageLabel,
  onSelect,
  fillPending = null,
  onConfirmFill = null,
  onCancelFill = null,
  onOpenAdvanced = null,
}) {
  return (
    <section className="cb-installed-package" aria-label="Installed upgrade package">
      <h3>Installed upgrade package</h3>
      <div className="cb-status-chips" role="group" aria-label="Installed package options">
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={packageChoice === option.value}
            className={packageChoice === option.value ? 'active' : undefined}
            disabled={!option.ok}
            title={option.ok ? option.title : option.reason}
            onClick={() => onSelect(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="muted cb-package-current" role="status">
        {packageChoice == null ? 'Choose what is installed to continue.' : `Current: ${packageLabel}.`}
        {' '}Draft only until you save.
      </p>
      {packageChoice === 'custom' && typeof onOpenAdvanced === 'function' ? (
        <p className="cb-package-custom">
          <button type="button" onClick={onOpenAdvanced}>Edit individual components</button>
          <span className="muted"> Stage, common, rare and epic counts live under Advanced configuration.</span>
        </p>
      ) : null}
      <details className="cb-about">
        <summary>About installed packages</summary>
        <p className="muted">
          The installed package is separate from owned stars and from individual parts. Historical imported
          upgStar stays provenance until you save an explicit choice. Unavailable options show their reason on hover.
        </p>
      </details>
      {fillPending != null && typeof onConfirmFill === 'function' ? (
        <div className="cb-package-fill" role="group" aria-label="Confirm package fill">
          <p role="status">
            Fill draft part counts from the compatible {fillPending === 0 ? 'Stock' : `${fillPending}★`} package?
            This updates the draft only — Save is still required. Original import history is not rewritten.
          </p>
          <div className="cb-save-buttons">
            <button type="button" className="primary" onClick={onConfirmFill}>Fill compatible counts</button>
            <button type="button" onClick={onCancelFill}>Keep current draft parts</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Steps a new/unset configuration has not reached yet, in mandatory order. */
export function EditorNextSteps({steps, reason}) {
  if (!steps.length) return null;
  return (
    <section className="cb-next-steps" aria-label="Next steps">
      <p className="muted" role="status">{reason}</p>
      <ol className="cb-next-steps-list">
        {steps.map(({step, label}) => <li key={step} data-step={step}>{label}</li>)}
      </ol>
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
        <small className="muted" title={build.label}>published</small>
      </>
    );
  }
  if (build.state === 'estimate') {
    const presented = statPresentation(key, build.value, {estimated: true, unit: false});
    return (
      <>
        <span title={build.label} aria-label={presented.ariaLabel}>{presented.text ?? buildStatText(build, key)}</span>{' '}
        <small className="muted">Estimated</small>
      </>
    );
  }
  return buildStatText(build, key);
}

/**
 * @param {{selection: object, storedProvider?: 'asec'|'a9garage'|'withhold'|null,
 *   effectiveReason?: string|null, onSelect?: Function}} props
 * Radios follow the vehicle-stored choice (not workspace-effective fills).
 */
export function EndpointProviderChoices({
  selection,
  storedProvider = null,
  effectiveReason = null,
  onSelect,
}) {
  if (!selection?.choices?.length) return null;
  const stored = storedProvider === 'asec' || storedProvider === 'a9garage' || storedProvider === 'withhold'
    ? storedProvider
    : null;
  return (
    <fieldset
      className="cb-provider-selection cb-provider-compact"
      title={selection.required
        ? 'These providers disagree on the listed metrics. Pick one for this car, withhold them, or follow the workspace preference. Agreeing published metrics stay as they are.'
        : 'Conflicted metrics follow the provider chosen for this car. Agreeing published metrics stay as they are.'}
    >
      <legend>Provider for {selection.metrics.join(', ')}</legend>
      <div role="radiogroup" aria-label="Compatible endpoint provider" className="cb-provider-options">
        <label>
          <input
            type="radio"
            name="compatible-endpoint-provider"
            checked={stored == null}
            onChange={() => onSelect?.(null)}
          />{' '}
          Workspace preference
        </label>
        <label>
          <input
            type="radio"
            name="compatible-endpoint-provider"
            checked={stored === 'withhold'}
            onChange={() => onSelect?.('withhold')}
          />{' '}
          Withhold
        </label>
        {selection.choices.map((choice) => (
          <label key={choice.provider}>
            <input
              type="radio"
              name="compatible-endpoint-provider"
              checked={stored === choice.provider}
              onChange={() => onSelect?.(choice.provider)}
            />{' '}
            {choice.label}
            <small className="muted">
              {selection.metrics.map((metric) => (
                choice.values[metric] == null ? null : ` ${metric} ${choice.values[metric]}`
              )).join(';')}
            </small>
          </label>
        ))}
      </div>
      {effectiveReason === 'workspace_preference' && stored == null ? (
        <p className="muted" role="status">
          Conflicted metrics currently follow the workspace preference (not saved on this car).
        </p>
      ) : null}
    </fieldset>
  );
}

/** Live Calculated-mode summary. Updates with the draft. */
export function BuildSummarySection({
  summary,
  estimateOn,
  onEstimateToggle,
  onEndpointProvider,
  storedEndpointProvider = null,
  endpointEffectiveReason = null,
}) {
  if (!summary) return null;
  return (
    <section className="cb-build-summary" aria-label="Build summary">
      <div className="cb-build-summary-head">
        <h3>Build summary</h3>
        <label className="config-write cb-estimate-toggle">
          <input
            type="checkbox"
            checked={estimateOn}
            onChange={(event) => onEstimateToggle(event.target.checked)}
          />{' '}
          Planning estimates (≈)
        </label>
      </div>
      {summary.withheld && !summary.relativeEipAvailable ? (
        <p className="muted" role="status">
          Reference rank unavailable
          {summary.withholdReasons?.length
            ? `: ${summary.withholdReasons.map((reason) => referenceRankReasonText(reason)).join('; ')}`
            : '.'}
        </p>
      ) : (
        <dl className="cb-build-summary-totals">
          <div><dt>Rank</dt><dd data-summary="rank">{formatRank(summary.rank) ?? '—'}</dd></div>
          <div><dt>Gold-max</dt><dd data-summary="target">{formatRank(summary.targetRank) ?? '—'}</dd></div>
          <div><dt>Remaining rank</dt><dd data-summary="remaining-rank">{formatRank(summary.remainingRankGain) ?? '—'}</dd></div>
          <div>
            <dt>Remaining EIP rank</dt>
            <dd data-summary="remaining-eip-rank">{formatRank(summary.remainingEipRank) ?? '—'}</dd>
          </div>
          <div><dt>Missing EIPs</dt><dd data-summary="missing-eips">{summary.missingEips ?? '—'}</dd></div>
          <div>
            <dt>Remaining credits</dt>
            <dd data-summary="remaining-credits">
              {summary.remainingCreditsKnown ? credits(summary.remainingCredits) : '—'}
            </dd>
          </div>
        </dl>
      )}
      {summary.withheld && summary.relativeEipAvailable ? (
        <p className="muted" role="status">
          Absolute configured rank withheld
          {summary.withholdReasons?.length
            ? `: ${summary.withholdReasons.map((reason) => referenceRankReasonText(reason)).join('; ')}`
            : '.'}
          {' '}Per-EIP rank contributions remain available.
        </p>
      ) : null}
      <p className="muted cb-build-summary-note">
        {estimateOn
          ? '≈ values are planning estimates between published endpoints — not exact per-EIP effects.'
          : 'Showing published endpoints only. Turn on planning estimates for partial EIP builds.'}
      </p>
      <EndpointProviderChoices
        selection={summary.providerSelection}
        storedProvider={storedEndpointProvider}
        effectiveReason={endpointEffectiveReason}
        onSelect={onEndpointProvider}
      />
      <details className="cb-calc-details">
        <summary>Calculation details</summary>
        {summary.disclosure ? <p>{summary.disclosure}</p> : null}
        {summary.model ? <p className="muted">Model: {summary.model}</p> : null}
        <p className="muted">A9Garage reference preview.</p>
      </details>
    </section>
  );
}

/** Unified attribute calculator: EIP controls + stats + rank + remaining EIP cost. */
export function AttributeCalculatorSection({rows, partErrors, onSetCount, ownedStars, overall, endpointsOnly}) {
  return (
    <section className="cb-attribute-calc" aria-label="Attribute calculator">
      <h3>Attribute calculator</h3>
      <p className="cb-eip-total" data-exact={overall.exact ? 'true' : 'false'}>
        {starsText(ownedStars)} owned · {eipOverallText(overall)}
        {endpointsOnly ? ' · published endpoints only' : ''}
      </p>
      <ul className="cb-calc-list" role="list">
        {rows.map((row) => {
          const key = STAT_KEY_BY_ATTRIBUTE[row.attribute];
          const error = partErrors[`${row.attribute}.epic`];
          return (
            <li
              key={row.attribute}
              className="cb-calc-row"
              data-attribute={row.attribute}
              data-state={row.eip.state}
              data-build={row.build.state}
            >
              <div className="cb-calc-primary">
                <h4>{row.label}</h4>
                <span className="cb-installed-max" data-state={row.eip.installedMax.state}>
                  {row.eip.installedMax.text}
                </span>
                <EipControls row={row.eip} error={error} onSetCount={onSetCount} />
              </div>
              <dl className="cb-calc-metrics">
                <div>
                  <dt>Configured</dt>
                  <dd data-field="build">{buildCell(row.build, key)}</dd>
                </div>
                <div>
                  <dt>Target</dt>
                  <dd data-field="target">{fmt(row.targetStat, key)}</dd>
                </div>
                <div>
                  <dt>Gain / EIP</dt>
                  <dd data-field="stat-per-eip" title={row.estimatedStatPerEipLabel || undefined}>
                    {row.eip.state === 'na'
                      ? 'N/A'
                      : row.estimatedStatPerEip == null
                        ? '—'
                        : (
                          <>
                            {fmt(row.estimatedStatPerEip, key)}
                            {row.build.state === 'estimate' ? <small className="muted"> Estimated</small> : null}
                          </>
                        )}
                  </dd>
                </div>
                <div>
                  <dt>Remaining</dt>
                  <dd data-field="stat-gain">
                    {row.eip.state === 'na' ? 'N/A' : row.remainingStatGain == null ? '—' : fmt(row.remainingStatGain, key)}
                  </dd>
                </div>
                <div>
                  <dt>Rank / EIP</dt>
                  <dd data-field="rank-per-eip">{row.rankPerEip == null ? '—' : `+${row.rankPerEip}`}</dd>
                </div>
                <div>
                  <dt>Rank in</dt>
                  <dd data-field="rank-installed">{row.installedRankContribution ?? '—'}</dd>
                </div>
                <div>
                  <dt>Rank left</dt>
                  <dd data-field="rank-remaining">{row.remainingRankContribution ?? '—'}</dd>
                </div>
                <div>
                  <dt>EIP cost left</dt>
                  <dd data-field="eip-cost">
                    {row.remainingEipCredits == null ? '—' : credits(row.remainingEipCredits)}
                  </dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ul>
      <p className="cb-legend muted">
        <span className="cb-chip cb-chip-legend" data-status="installed">■</span> installed{' '}
        <span className="cb-chip cb-chip-legend" data-status="missing">□</span> missing{' '}
        <span className="cb-chip cb-chip-legend" data-status="unknown">?</span> not recorded
      </p>
    </section>
  );
}

const MODE_LABELS = {
  calculated: 'Calculated',
  imported: 'Imported',
  manual: 'Manual',
};

const MODE_HINTS = {
  calculated: 'From the upgrade counts you record',
  imported: 'Last tracker / import snapshot (historical)',
  manual: 'Numbers you type',
};

/**
 * Performance source is independent of catalog policy.
 * Draft changes do not write until Save. Cancel discards the draft.
 * When needsChooser, no mode is selected until the player picks one.
 */
export function PerformanceSourceSection({
  mode,
  onChange,
  importedSummary,
  manualEditor,
  needsChooser = false,
}) {
  const chosen = mode === 'calculated' || mode === 'imported' || mode === 'manual';
  return (
    <section className="cb-perf-source" aria-label="Performance source">
      {/* Initial focus on open: a heading, never an input or a source chip. */}
      <h3 tabIndex={-1} data-editor-initial-focus="">
        {needsChooser && !chosen ? 'How should performance be shown?' : 'Performance source'}
      </h3>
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
      {needsChooser && !chosen ? (
        <ul className="muted cb-perf-source-hints">
          {PERFORMANCE_MODES.map((value) => (
            <li key={value}><strong>{MODE_LABELS[value]}</strong> — {MODE_HINTS[value]}</li>
          ))}
        </ul>
      ) : (
        <details className="cb-about cb-perf-source-note">
          <summary>About performance sources</summary>
          <p className="muted">
            Catalog policy stays separate. Imported is a historical snapshot; Manual is numbers you type.
            Save stores this choice for this vehicle; Cancel leaves the saved choice unchanged.
            Changing the source never changes the installed configuration.
            Optional in-game verification stays under Advanced. Collection Auto still works when no choice is saved.
          </p>
        </details>
      )}
      {mode === 'imported' ? <p className="muted" role="status">{importedSummary}</p> : null}
      {mode === 'manual' ? manualEditor : null}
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
 * Ordinary save confirmation. Writes nothing itself; `onConfirm` runs the single save.
 * Calculated/Manual: configuration (+ calculated result / manual values) only.
 * Optional in-game attestation lives under Advanced evidence — not ordinary confirm.
 */
export function SaveConfirmation({
  changes, limits, observation, record, onRecord, staleSavedObservation, onBack, onConfirm,
  manualChanged = false,
  performanceSourceChanged = false,
  evoConfigurationChanged = false,
  performanceMode = 'calculated',
  calculatorSummary = null,
  remaining = null,
  allowObservationAttestation = false,
  /** Active EVO Tuned summary: {available, rank, baselineRank, reason}. Null when Standard is active. */
  evoTuned = null,
  /** 'working' = browser garage only; 'durable' = also PostgreSQL */
  persistIntent = 'working',
  /** True when the browser garage already has other unsaved edits vs last PG ack */
  workspaceDirty = false,
  durableBusy = false,
  /** Working copy already applied; waiting for PostgreSQL ack (failed durable retry). */
  durableNeedsAck = false,
}) {
  const eip = changes.eip.filter((row) => limits?.[row.attribute]?.epic !== 0);
  const canRecord = allowObservationAttestation && observation.ok && observation.hasValue;
  const canConfirm = changes.changed
    || (allowObservationAttestation && record)
    || manualChanged
    || performanceSourceChanged
    || evoConfigurationChanged
    || (persistIntent === 'durable' && durableNeedsAck);
  const ordinaryNoObs = performanceMode === 'calculated' || performanceMode === 'manual';
  const durable = persistIntent === 'durable';
  return (
    <section className="cb-confirm" role="group" aria-label="Confirm save">
      <h3>{durable ? 'Save changes to PostgreSQL?' : 'Apply to working garage?'}</h3>
      <ul className="cb-confirm-summary">
        {performanceSourceChanged ? (
          <li>Performance source: save {MODE_LABELS[performanceMode] || performanceMode} for this vehicle.</li>
        ) : null}
        {evoConfigurationChanged ? (
          <li>EVO configuration: save active mode, reference selection, ownership, and equipped components.</li>
        ) : null}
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
        {manualChanged ? <li>Manual performance: save user-entered values (no in-game confirmation required).</li> : null}
        {evoTuned?.available === true && evoTuned.rank != null ? (
          <li>
            EVO Tuned rank: {evoTuned.rank.toLocaleString('en-US')} (calculated, not verified in-game)
            {evoTuned.baselineRank != null
              ? ` · original gold-max ${evoTuned.baselineRank.toLocaleString('en-US')} (reference)`
              : ''}
          </li>
        ) : null}
        {evoTuned && evoTuned.available !== true ? (
          <li>
            EVO Tuned rank withheld: {evoReasonLabel(evoTuned.reason)}. Original gold-max is not substituted.
          </li>
        ) : null}
        {!evoTuned && performanceMode === 'calculated' && calculatorSummary?.rank != null ? (
          <li>
            Calculated rank: {calculatorSummary.rank.toLocaleString('en-US')}
            {calculatorSummary.remainingCredits != null
              ? ` · remaining ${calculatorSummary.remainingCredits.toLocaleString('en-US')} credits`
              : ''}
            {calculatorSummary.missingEips != null ? ` · ${calculatorSummary.missingEips} EIP(s) left` : ''}
          </li>
        ) : null}
        {remaining?.complete && remaining.parts?.epic != null ? (
          <li>Remaining epics: {remaining.parts.epic}</li>
        ) : null}
      </ul>
      {durable ? (
        <p className="muted" role="status">
          Applies this vehicle into the browser working garage, then writes the garage snapshot to PostgreSQL.
          Success is shown only after the server acknowledges the write.
          {workspaceDirty
            ? ' Scope: the entire browser garage — including other unsaved edits — will be persisted.'
            : ' Scope: current browser garage snapshot (this vehicle plus any already-applied working-copy state).'}
        </p>
      ) : (
        <p className="muted" role="status">
          Applies into the browser working garage only. Use Save changes for a durable PostgreSQL write,
          or Save to PostgreSQL from Settings for batch/admin workflows.
        </p>
      )}
      {ordinaryNoObs && !allowObservationAttestation ? (
        <p className="cb-confirm-observation" role="status">
          In-game observation attestation is not part of ordinary save.
          {staleSavedObservation ? ' Existing observations are kept and marked stale when the configuration changes.' : ''}
          {' '}Optional attestation remains under Advanced evidence.
        </p>
      ) : (
        <>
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
          </p>
        </>
      )}
      <div className="cb-save-buttons">
        <button type="button" onClick={onBack} disabled={durableBusy}>Back to editing</button>
        <button
          type="button"
          className="primary"
          disabled={!canConfirm || durableBusy}
          onClick={onConfirm}
        >
          {durableBusy ? 'Saving…' : durable ? 'Confirm and save to PostgreSQL' : 'Confirm apply'}
        </button>
      </div>
    </section>
  );
}
