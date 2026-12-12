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
  const estimated = resolution?.source === 'reference_estimate'
    || String(resolution?.provenance || '').includes('estimate');
  return (
    <div className="stat-display">
      {rows.map((row) => {
        const formatted = formatDelta(plan.deltas[row.key], row.key === 'manualRank' ? 'rank' : row.key);
        return (
          <div className="stat vehicle-stat" key={row.key} data-stat={row.key}>
            <span>{row.label}</span>
            <b aria-label={estimated && !row.unknown ? `Estimated ${row.display}` : undefined}>{row.display}</b>
            {estimated && !row.unknown ? <small className="muted">Estimated</small> : null}
            {formatted ? (
              <small className={`vehicle-delta ${deltaClass(formatted.tone)}`} role="img" aria-label={deltaAriaLabel(formatted)}>
                {formatted.text}
              </small>
            ) : (
              <small className="vehicle-delta" />
            )}
          </div>
        );
      })}
      {plan.warning ? <p className="vehicle-delta-warning">{plan.warning}</p> : null}
    </div>
  );
}
