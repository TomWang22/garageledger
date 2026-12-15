import React from 'react';
import {deltaAriaLabel} from './stat-display.js';
import {PerformanceBar} from './StatDisplay.jsx';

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

function conflictMetricLabels(selection) {
  const metrics = Array.isArray(selection?.metrics) ? selection.metrics : [];
  if (!metrics.length) return 'some metrics';
  return metrics.map((key) => {
    switch (key) {
      case 'top_speed_mph': return 'top speed';
      case 'acceleration': return 'acceleration';
      case 'handling': return 'handling';
      case 'nitro': return 'nitro';
      case 'rank': return 'rank';
      default: return key;
    }
  }).join(', ');
}

function StandardDetail({headline}) {
  const stars = headline.targetStars;
  const selection = headline.providerSelection;
  if (selection?.required) {
    const labels = conflictMetricLabels(selection);
    return (
      <span data-provider-selection-required="true">
        Published endpoints disagree on {labels}. Choose Prefer A9Garage or Prefer ASEC in Settings, or set Compatible endpoint provider for this car in Custom Build.
      </span>
    );
  }
  if (headline.remainingText) return <span>{headline.remainingText}</span>;
  if (headline.targetDisplay) return <span>Remaining withheld · parts unknown</span>;
  // Missing published owned-star reference (not a provider disagreement).
  return (
    <span data-owned-star-target="missing">
      {Number.isInteger(stars)
        ? `Full ${stars}★ rank unavailable — no published owned-star reference for this configuration`
        : 'Owned-star rank unavailable — no published owned-star reference'}
    </span>
  );
}

function EvoDetail({headline}) {
  switch (headline.goldMaxState) {
    case 'available': {
      const delta = headline.goldMaxDelta;
      return (
        <span title="Original standard gold-max rank — a baseline, not the EVO maximum">
          Original gold-max {headline.goldMaxDisplay}
          {delta ? (
            <small
              className={`vehicle-delta ${deltaClass(delta.tone)}`}
              role="img"
              aria-label={`${deltaAriaLabel(delta)} versus original gold-max`}
              data-delta-vs="gold-max"
            >
              {delta.text}
            </small>
          ) : null}
        </span>
      );
    }
    case 'withheld':
      return <span>Original gold-max rank withheld</span>;
    case 'unavailable':
      return <span>Original gold-max rank unavailable</span>;
    default: {
      const unexpected = headline.goldMaxState;
      throw new Error(`Unexpected gold-max state: ${String(unexpected)}`);
    }
  }
}

/** Card headline: effective configured rank, owned-star target and completion. */
export function VehicleRankHeadline({headline, activeConfig = null}) {
  const {tone, completion} = headline;
  const standard = headline.mode === 'standard';
  const rankMetric = standard ? headline.progress.metrics.rank : null;
  const targetTitle = Number.isInteger(headline.targetStars)
    ? `Full upgrade rank at ${headline.targetStars}★ owned`
    : undefined;
  return (
    <section
      className="vehicle-rank-headline"
      data-stat="rank"
      data-rank-mode={headline.mode}
      data-completion-tone={tone.tone}
    >
      <span className="vehicle-rank-label">{headline.label}</span>
      <div className="vehicle-rank-line">
        <b className="vehicle-rank-value">{headline.rankDisplay}</b>
        {standard && headline.targetDisplay ? (
          <span className="vehicle-rank-target" title={targetTitle}>/ {headline.targetDisplay}</span>
        ) : null}
      </div>
      <span className="vehicle-rank-chips">
        <span
          className="vehicle-completion-chip"
          data-completion-tone={tone.tone}
          data-completion-kind={completion.kind}
          title={completion.label}
        >
          {tone.label}
        </span>
        {activeConfig ? (
          <span
            className="vehicle-evo-mode"
            data-evo-mode={activeConfig.mode}
            data-evo-calculable={activeConfig.calculable == null ? undefined : String(activeConfig.calculable)}
            title={activeConfig.title}
          >
            {activeConfig.label}
          </span>
        ) : null}
      </span>
      <div className="vehicle-rank-bar" aria-hidden="true">
        {rankMetric?.fillRatio != null ? <PerformanceBar metric={rankMetric} /> : null}
      </div>
      <p className="vehicle-rank-detail muted">
        {standard ? <StandardDetail headline={headline} /> : <EvoDetail headline={headline} />}
        {headline.provenance ? (
          <span className="vehicle-rank-provenance" title={headline.provenanceNote || undefined}>
            {headline.provenance}
            {headline.provenanceNote ? ' · historical' : ''}
          </span>
        ) : null}
      </p>
    </section>
  );
}
