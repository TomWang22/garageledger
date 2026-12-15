import React from 'react';
import {deltaAriaLabel, deltaPlan, formatDelta, statRows} from './stat-display.js';
import {formatRank, formatStat} from './asphalt-format.js';
import {
  EVO_GOLD_MAX_DELTA_SOURCE_KIND,
  resolveEvoGoldMaxDeltaPresentation,
} from './evo-gold-max-delta.js';
import {resolvePerformanceProgress} from './performance-progress.js';
import {evoActiveOnCar} from './saved-build-resolution.js';

function deltaClass(tone) {
  switch (tone) {
    case 'positive':
      return 'positive';
    case 'negative':
      return 'negative';
    case 'neutral':
      return 'muted';
    default: {
      const unexpected = tone;
      throw new Error(`Unexpected delta tone: ${String(unexpected)}`);
    }
  }
}

function evoDeltaTone(delta) {
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) return 'neutral';
  return delta > 0 ? 'positive' : 'negative';
}

/** Compact gold-max → displayed changes (calculated or Manual/Imported). */
function EvoGoldMaxChanges({comparison, showRank = true}) {
  if (comparison?.withheld) {
    return (
      <div className="evo-goldmax-changes" data-evo-changes="withheld" data-reason={comparison.reason || undefined}>
        <p className="muted" role="status">
          {comparison.reason === 'gold_max_baseline_conflict'
            ? 'Original gold-max baselines disagree across providers — select a compatible EVO reference before deltas can display.'
            : 'Original gold-max reference unavailable — deltas withheld.'}
        </p>
      </div>
    );
  }
  if (!comparison?.rows?.length) return null;
  const archetype = comparison.archetype
    ? comparison.archetype.charAt(0).toUpperCase() + comparison.archetype.slice(1)
    : null;
  const title = comparison.title || 'Performance';
  const calculated = comparison.sourceKind === EVO_GOLD_MAX_DELTA_SOURCE_KIND.evo_calculated;
  return (
    <div
      className="evo-goldmax-changes"
      data-evo-changes="gold-max"
      data-source-kind={comparison.sourceKind || undefined}
    >
      <p className="evo-goldmax-changes-title">
        {title}{archetype && calculated ? ` · ${archetype}` : ''}
        <span className="muted"> · changes from original gold-max</span>
      </p>
      <dl className="evo-goldmax-changes-grid">
        {comparison.rows.filter((row) => showRank || row.key !== 'rank').map((row) => {
          const formatted = row.formatted || formatDelta(row.delta, row.key);
          const tunedDisplay = row.key === 'rank'
            ? (formatRank(row.tuned) ?? '—')
            : (formatStat(row.key, row.tuned, {unit: true}) ?? '—');
          const baseDisplay = row.key === 'rank'
            ? (formatRank(row.goldMax) ?? '—')
            : (formatStat(row.key, row.goldMax, {unit: row.key === 'top_speed_mph'}) ?? '—');
          return (
            <div key={row.key} className="evo-goldmax-change" data-stat={row.key}>
              <dt>{row.key === 'top_speed_mph' ? 'Top speed' : row.label}</dt>
              <dd>
                <span className="muted" title="Original gold-max">{baseDisplay}</span>
                {' → '}
                <b>{tunedDisplay}</b>
                {formatted ? (
                  <small
                    className={`vehicle-delta ${deltaClass(formatted.tone || evoDeltaTone(row.delta))}`}
                    role="img"
                    aria-label={deltaAriaLabel(formatted)}
                  >
                    {formatted.text}
                  </small>
                ) : null}
              </dd>
            </div>
          );
        })}
      </dl>
      {!calculated ? (
        <p className="muted">
          {comparison.sourceKind === EVO_GOLD_MAX_DELTA_SOURCE_KIND.manual
            ? 'Manual provenance'
            : comparison.sourceKind === EVO_GOLD_MAX_DELTA_SOURCE_KIND.imported
              ? 'Imported provenance'
              : 'Displayed performance'}
          {comparison.componentsRecorded === false
            ? ' · component configuration not recorded'
            : null}
          . Not EVO calculated.
        </p>
      ) : null}
    </div>
  );
}

export function PerformanceBar({metric}) {
  if (metric.fillRatio == null) {
    return (
      <div
        className="vehicle-perf-track"
        data-state={metric.state}
        role="img"
        aria-label={`${metric.label} progress unavailable`}
      />
    );
  }
  const fillPct = `${Math.round(metric.fillRatio * 1000) / 10}%`;
  const remainPct = `${Math.round(metric.remainingRatio * 1000) / 10}%`;
  return (
    <div
      className="vehicle-perf-track"
      data-state={metric.state}
      role="img"
      aria-label={
        metric.overTarget
          ? `${metric.label} ${metric.currentDisplay}, above current-star target ${metric.targetDisplay}`
          : `${metric.label} ${metric.currentDisplay} of ${metric.targetDisplay} at current stars`
      }
    >
      <i className="vehicle-perf-fill" style={{width: fillPct}} />
      {metric.remainingRatio > 0 ? (
        <i className="vehicle-perf-remain" style={{width: remainPct}} />
      ) : null}
    </div>
  );
}

export function StatDisplay({
  resolution,
  deltaBase,
  garageRank = null,
  showEvoChanges = true,
  compactProvenance = true,
  car = null,
  evoGoldMaxComparison = null,
  showProgress = true,
  reference = null,
  showRank = true,
  showCompletion = true,
  progress: progressOverride = null,
  workspaceEndpointPref = null,
}) {
  const rows = statRows(resolution, {garageRank}).filter((row) => showRank || row.key !== 'rank');
  const plan = deltaPlan(resolution, deltaBase, {garageRank});
  const comparison = showEvoChanges
    ? (evoGoldMaxComparison ?? (car
      ? resolveEvoGoldMaxDeltaPresentation({car, resolution, garageRank})
      : null))
    : null;
  const calculatedComparison = comparison
    && !comparison.withheld
    && comparison.sourceKind === EVO_GOLD_MAX_DELTA_SOURCE_KIND.evo_calculated;
  const wholeEstimated = resolution?.source === 'reference_estimate'
    || resolution?.source === 'saved_build_estimated'
    || String(resolution?.provenance || '').includes('estimate');
  const estimatedInputs = wholeEstimated
    || Object.values(resolution?.estimatedMetrics || {}).some(Boolean);

  // Complete Calculated EVO: gold-max → tuned change grid is the primary presentation.
  // Do not substitute standard current-star bars for EVO tuned deltas.
  if (calculatedComparison) {
    const provenance = garageRank?.label || resolution?.label || 'EVO calculated';
    return (
      <div className="stat-display" data-presentation="evo-tuned">
        <EvoGoldMaxChanges comparison={comparison} showRank={showRank} />
        {compactProvenance && showRank ? (
          <p className="muted vehicle-rank-provenance">{provenance}</p>
        ) : null}
      </div>
    );
  }

  // Manual / Imported / incomplete: keep absolute stats; attach gold-max deltas on rows.
  const goldMaxDeltas = comparison && !comparison.withheld && comparison.rows
    ? Object.fromEntries(comparison.rows.map((row) => [row.key, row.delta]))
    : null;

  // Active EVO (calculated or Manual/Imported): keep gold-max deltas; do not add
  // standard current-owned-star bars that would treat gold-max as the EVO ceiling.
  const evoActive = evoActiveOnCar(car);
  const progress = showProgress && !evoActive
    ? (progressOverride || resolvePerformanceProgress({
      resolution,
      car,
      reference,
      garageRank,
      evoActive: false,
      workspaceEndpointPref,
    }))
    : null;

  return (
    <div
      className={`stat-display${progress ? ' has-perf-progress' : ''}`}
      data-presentation={comparison && !comparison.withheld ? 'evo-displayed-delta' : undefined}
      data-completion={progress?.completion?.kind || undefined}
    >
      {progress?.completion && showCompletion ? (
        <p className="muted vehicle-completion" data-completion-kind={progress.completion.kind}>
          {progress.completion.label}
          {Number.isInteger(progress.targetOwnedStars)
            ? ` · target ${progress.targetOwnedStars}★`
            : ''}
        </p>
      ) : null}
      {progress?.sharedProvenance && compactProvenance ? (
        <p className="muted vehicle-rank-provenance" data-shared-provenance="">
          {progress.sharedProvenance}
        </p>
      ) : null}
      {rows.map((row) => {
        const metric = progress?.metrics?.[row.key] || null;
        const compareDelta = plan.deltas[row.key];
        const goldDelta = goldMaxDeltas ? goldMaxDeltas[row.key] : null;
        // Prefer signed remaining-to-owned-star-target when progress is available;
        // Compare baseline deltas and EVO gold-max deltas still win when present.
        const progressRemaining = metric?.remainingDisplay && !goldMaxDeltas && compareDelta == null
          ? metric.remainingDisplay
          : null;
        const formatted = progressRemaining || formatDelta(
          compareDelta != null ? compareDelta : goldDelta,
          row.key,
        );
        const rowEstimated = !row.unknown && (
          resolution?.estimatedMetrics?.[row.key] === true
          || (wholeEstimated && row.key !== 'rank')
        );
        const provenance = metric?.provenance
          || row.provenance
          || (row.key === 'rank' && garageRank?.label)
          || null;
        // Consolidate shared provenance at the card level, but keep Rank's Manual/Imported
        // chip on the rank row so durable-source assertions and scanners still find it.
        const showRowProvenance = provenance && (
          !progress?.sharedProvenance || row.key === 'rank'
        );
        return (
          <div
            className="stat vehicle-stat"
            key={row.key}
            data-stat={row.key}
            data-progress={metric ? metric.state : undefined}
          >
            <div className="vehicle-stat-main">
              <span>{row.label}</span>
              <b aria-label={rowEstimated ? `Estimated ${row.display}` : undefined}>
                {metric?.currentDisplay || row.display}
              </b>
              {formatted ? (
                <small
                  className={`vehicle-delta ${deltaClass(formatted.tone)}`}
                  role="img"
                  aria-label={
                    progressRemaining
                      ? `${deltaAriaLabel(formatted)} remaining to current-star target`
                      : estimatedInputs
                        ? `${deltaAriaLabel(formatted)} (includes estimated inputs)`
                        : goldMaxDeltas && compareDelta == null
                          ? `${deltaAriaLabel(formatted)} versus original gold-max`
                          : deltaAriaLabel(formatted)
                  }
                  data-delta-vs={
                    progressRemaining ? 'owned-star-target'
                      : (goldMaxDeltas && compareDelta == null ? 'gold-max' : undefined)
                  }
                >
                  {formatted.text}
                </small>
              ) : (
                <small className="vehicle-delta" />
              )}
            </div>
            {metric ? <PerformanceBar metric={metric} /> : null}
            {metric ? (
              <div className="vehicle-stat-foot muted">
                <span>
                  {metric.targetDisplay !== '—'
                    ? `Target ${metric.targetDisplay}`
                    : 'Target unavailable'}
                </span>
                {showRowProvenance ? <span>{provenance}</span> : null}
                {rowEstimated && !showRowProvenance ? <span>Estimated</span> : null}
              </div>
            ) : (
              <>
                {showRowProvenance && compactProvenance && row.key === 'rank' ? (
                  <small className="muted vehicle-rank-provenance">{provenance}</small>
                ) : null}
                {row.provenanceNote ? (
                  <small className="muted vehicle-rank-note">{row.provenanceNote}</small>
                ) : null}
                {rowEstimated ? <small className="muted">Estimated</small> : null}
              </>
            )}
            {row.provenanceNote && metric ? (
              <small className="muted vehicle-rank-note">{row.provenanceNote}</small>
            ) : null}
          </div>
        );
      })}
      {comparison?.withheld ? <EvoGoldMaxChanges comparison={comparison} /> : null}
      {goldMaxDeltas ? (
        <p className="muted vehicle-rank-provenance" data-evo-delta-note="gold-max">
          {comparison.title}
          {' · changes from original gold-max'}
          {comparison.componentsRecorded === false ? ' · component configuration not recorded' : ''}
          {comparison.sourceKind !== EVO_GOLD_MAX_DELTA_SOURCE_KIND.evo_calculated
            ? ' · not EVO calculated'
            : ''}
        </p>
      ) : null}
      {plan.warning ? <p className="vehicle-delta-warning">{plan.warning}</p> : null}
      {estimatedInputs && deltaBase ? (
        <p className="vehicle-delta-warning">Deltas include estimated inputs — not independently exact.</p>
      ) : null}
    </div>
  );
}
