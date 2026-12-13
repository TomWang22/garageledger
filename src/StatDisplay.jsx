import React from 'react';
import {deltaAriaLabel, deltaPlan, formatDelta, statRows} from './stat-display.js';
import {formatRank, formatStat} from './asphalt-format.js';
import {
  EVO_GOLD_MAX_DELTA_SOURCE_KIND,
  resolveEvoGoldMaxDeltaPresentation,
} from './evo-gold-max-delta.js';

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
function EvoGoldMaxChanges({comparison}) {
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
        {comparison.rows.map((row) => {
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

export function StatDisplay({
  resolution,
  deltaBase,
  garageRank = null,
  showEvoChanges = true,
  compactProvenance = true,
  car = null,
  evoGoldMaxComparison = null,
}) {
  const rows = statRows(resolution, {garageRank});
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
  if (calculatedComparison) {
    const provenance = garageRank?.label || resolution?.label || 'EVO calculated';
    return (
      <div className="stat-display" data-presentation="evo-tuned">
        <EvoGoldMaxChanges comparison={comparison} />
        {compactProvenance ? (
          <p className="muted vehicle-rank-provenance">{provenance}</p>
        ) : null}
      </div>
    );
  }

  // Manual / Imported / incomplete: keep absolute stats; attach gold-max deltas on rows.
  const goldMaxDeltas = comparison && !comparison.withheld && comparison.rows
    ? Object.fromEntries(comparison.rows.map((row) => [row.key, row.delta]))
    : null;

  return (
    <div
      className="stat-display"
      data-presentation={comparison && !comparison.withheld ? 'evo-displayed-delta' : undefined}
    >
      {rows.map((row) => {
        const compareDelta = plan.deltas[row.key];
        const goldDelta = goldMaxDeltas ? goldMaxDeltas[row.key] : null;
        const formatted = formatDelta(
          compareDelta != null ? compareDelta : goldDelta,
          row.key,
        );
        const rowEstimated = !row.unknown && (
          resolution?.estimatedMetrics?.[row.key] === true
          || (wholeEstimated && row.key !== 'rank')
        );
        const provenance = row.provenance
          || (row.key === 'rank' && garageRank?.label)
          || null;
        return (
          <div className="stat vehicle-stat" key={row.key} data-stat={row.key}>
            <span>{row.label}</span>
            <b aria-label={rowEstimated ? `Estimated ${row.display}` : undefined}>{row.display}</b>
            {provenance && compactProvenance && row.key === 'rank' ? (
              <small className="muted vehicle-rank-provenance">{provenance}</small>
            ) : null}
            {row.provenanceNote ? (
              <small className="muted vehicle-rank-note">{row.provenanceNote}</small>
            ) : null}
            {rowEstimated ? <small className="muted">Estimated</small> : null}
            {formatted ? (
              <small
                className={`vehicle-delta ${deltaClass(formatted.tone)}`}
                role="img"
                aria-label={
                  estimatedInputs
                    ? `${deltaAriaLabel(formatted)} (includes estimated inputs)`
                    : goldMaxDeltas && compareDelta == null
                      ? `${deltaAriaLabel(formatted)} versus original gold-max`
                      : deltaAriaLabel(formatted)
                }
                data-delta-vs={goldMaxDeltas && compareDelta == null ? 'gold-max' : undefined}
              >
                {formatted.text}
              </small>
            ) : (
              <small className="vehicle-delta" />
            )}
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
