import React from 'react';
import {deltaAriaLabel, deltaPlan, formatDelta, statRows} from './stat-display.js';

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

export function StatDisplay({resolution, deltaBase}) {
  const rows = statRows(resolution);
  const plan = deltaPlan(resolution, deltaBase);
  const wholeEstimated = resolution?.source === 'reference_estimate'
    || resolution?.source === 'saved_build_estimated'
    || String(resolution?.provenance || '').includes('estimate');
  const estimatedInputs = wholeEstimated
    || Object.values(resolution?.estimatedMetrics || {}).some(Boolean);
  return (
    <div className="stat-display">
      {rows.map((row) => {
        const formatted = formatDelta(plan.deltas[row.key], row.key === 'manualRank' ? 'rank' : row.key);
        const rowEstimated = !row.unknown && (
          resolution?.estimatedMetrics?.[row.key] === true
          || (wholeEstimated && row.key !== 'manualRank' && row.key !== 'rank')
        );
        return (
          <div className="stat vehicle-stat" key={row.key} data-stat={row.key}>
            <span>{row.label}</span>
            <b aria-label={rowEstimated ? `Estimated ${row.display}` : undefined}>{row.display}</b>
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
