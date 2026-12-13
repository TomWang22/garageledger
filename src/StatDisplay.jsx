import React from 'react';
import {deltaAriaLabel, deltaPlan, formatDelta, statRows} from './stat-display.js';
import {formatRank, formatStat} from './asphalt-format.js';
import {metrics} from './model.js';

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

function kmhToMph(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(value * 0.621371 * 10) / 10
    : null;
}

/**
 * Gold-max → tuned rows from saved.evo (same arithmetic as compare evoTunedComparison).
 * Kept local to avoid a circular import with compare-resolution.js.
 */
function evoTunedComparisonFromSaved(savedBuild) {
  const evo = savedBuild?.evo;
  if (evo?.available !== true || !evo.baseline || !evo.tuned) return null;
  const pairs = [
    ['rank', evo.baseline.rank, evo.tuned.rank],
    ['top_speed_mph', kmhToMph(evo.baseline.topSpeed), kmhToMph(evo.tuned.topSpeed)],
    ['acceleration', evo.baseline.acceleration, evo.tuned.acceleration],
    ['handling', evo.baseline.handling, evo.tuned.handling],
    ['nitro', evo.baseline.nitro, evo.tuned.nitro],
  ];
  const label = Object.fromEntries(metrics.map(([key, text]) => [key, text]));
  return {
    archetype: evo.tuned.archetype?.id ?? null,
    rows: pairs.map(([key, goldMax, tuned]) => {
      const delta = typeof goldMax === 'number' && typeof tuned === 'number'
        ? Math.round((tuned - goldMax) * 100) / 100
        : null;
      return {key, label: label[key] ?? key, goldMax, tuned, delta, formatted: formatDelta(delta, key)};
    }),
  };
}

/** Compact gold-max → tuned changes from saved.evo (no new arithmetic). */
function EvoGoldMaxChanges({comparison}) {
  if (!comparison?.rows?.length) return null;
  const archetype = comparison.archetype
    ? comparison.archetype.charAt(0).toUpperCase() + comparison.archetype.slice(1)
    : null;
  return (
    <div className="evo-goldmax-changes" data-evo-changes="gold-max">
      <p className="evo-goldmax-changes-title">
        EVO Tuned{archetype ? ` · ${archetype}` : ''}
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
    </div>
  );
}

export function StatDisplay({
  resolution,
  deltaBase,
  garageRank = null,
  showEvoChanges = true,
  compactProvenance = true,
}) {
  const rows = statRows(resolution, {garageRank});
  const plan = deltaPlan(resolution, deltaBase, {garageRank});
  const evoComparison = showEvoChanges ? evoTunedComparisonFromSaved(resolution?.savedBuild) : null;
  const wholeEstimated = resolution?.source === 'reference_estimate'
    || resolution?.source === 'saved_build_estimated'
    || String(resolution?.provenance || '').includes('estimate');
  const estimatedInputs = wholeEstimated
    || Object.values(resolution?.estimatedMetrics || {}).some(Boolean);

  if (evoComparison) {
    const provenance = garageRank?.label || resolution?.label || 'EVO calculated';
    return (
      <div className="stat-display" data-presentation="evo-tuned">
        <EvoGoldMaxChanges comparison={evoComparison} />
        {compactProvenance ? (
          <p className="muted vehicle-rank-provenance">{provenance}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="stat-display">
      {rows.map((row) => {
        const formatted = formatDelta(plan.deltas[row.key], row.key);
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
                    : deltaAriaLabel(formatted)
                }
              >
                {formatted.text}
              </small>
            ) : (
              <small className="vehicle-delta" />
            )}
          </div>
        );
      })}
      {plan.warning ? <p className="vehicle-delta-warning">{plan.warning}</p> : null}
      {estimatedInputs && deltaBase ? (
        <p className="vehicle-delta-warning">Deltas include estimated inputs — not independently exact.</p>
      ) : null}
    </div>
  );
}
