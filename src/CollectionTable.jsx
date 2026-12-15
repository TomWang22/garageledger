import React from 'react';
import {referenceSchedule} from './analytics.js';
import {resolveBlueprintProgression} from './blueprint-progression.js';
import {classBadgeProps} from './class-colors.js';
import {evoActiveIndicator, evoRecordedInstalled} from './collection-evo.js';
import {provenanceIncludes} from './confirmation-provenance.js';
import {goldMaxEpicBlockCode} from './gold-max-config.js';
import {scheduleMaxParts} from './schedule-parts.js';
import {formatDelta, statRows} from './stat-display.js';
import {resolveEvoGoldMaxDeltaPresentation} from './evo-gold-max-delta.js';
import {resolvePerformanceProgress} from './performance-progress.js';
import {evoActiveOnCar} from './saved-build-resolution.js';
import {STOCK_PART_KINDS, STOCK_PART_METRICS} from './stock-config.js';
import {VehicleArtwork} from './VehicleArtwork.jsx';

/** Standard (non-EVO) slots, including applicable EIPs. Stars and profile aren't installed counts. */
export function standardCompletion(parts, ref) {
  const schedule = referenceSchedule(ref);
  if (!schedule.complete || schedule.conflicts || !parts) return null;
  const maxima = scheduleMaxParts(ref);
  if (!maxima || goldMaxEpicBlockCode(ref)) return null;
  let owned = 0, total = 0;
  for (const metric of STOCK_PART_METRICS) {
    for (const kind of STOCK_PART_KINDS) {
      const max = maxima[metric][kind];
      const value = parts[metric]?.[kind];
      if (!max && value == null) continue;
      if (!Number.isInteger(value) || value < 0 || value > max) return null;
      owned += value;
      total += max;
    }
  }
  return total && total === schedule.slots ? `${owned}/${total}` : null;
}

export function CollectionTable({
  rows,
  catalog,
  selection,
  onEdit,
  onToggleCompare,
  registry,
  workspaceEndpointPref = null,
}) {
  return (
    <div className="collection-table-scroll" role="region" aria-label="Collection table, horizontally scrollable" tabIndex={0}>
      <table className="collection-table">
        <caption>Collection · <span className="collection-scroll-hint">Scroll for more columns. </span>— means unknown or unavailable. Standard slots exclude EVO.</caption>
        <thead><tr>
          {['Vehicle / class', 'Garage rank / source', 'Stars / max', 'Next-star BP shortfall', 'Upgrade reference',
            'Standard slots', 'EVO', 'Stat source', 'Top speed', 'Accel', 'Handling', 'Nitro', 'Actions']
            .map(label => <th key={label} scope="col">{label}</th>)}
        </tr></thead>
        <tbody>
          {rows.map(({car, displayClass, resolution, garageRank}) => {
            const {carId, car: name, upgStar} = car.raw;
            const badge = classBadgeProps(displayClass);
            const ref = catalog?.[carId];
            const p = resolveBlueprintProgression(car, ref?.raw?.blueprint_schedule);
            const activeConfig = evoActiveIndicator(car, {savedBuild: resolution?.savedBuild});
            const goldMaxDelta = resolveEvoGoldMaxDeltaPresentation({car, resolution, garageRank});
            const deltaByKey = goldMaxDelta && !goldMaxDelta.withheld && goldMaxDelta.rows
              ? Object.fromEntries(goldMaxDelta.rows.map((row) => [row.key, row]))
              : null;
            const evoActive = evoActiveOnCar(car);
            const progress = evoActive
              ? {completion: {kind: 'evo_tuned', label: 'EVO Tuned'}, metrics: {}}
              : resolvePerformanceProgress({
                resolution,
                car,
                reference: ref,
                garageRank,
                evoActive: false,
                workspaceEndpointPref,
              });
            const rankProgressDelta = progress.metrics.rank?.remainingDisplay || null;
            const rankDelta = deltaByKey?.rank?.formatted || rankProgressDelta || null;
            const rankDeltaVs = deltaByKey?.rank
              ? 'gold-max'
              : (rankProgressDelta ? 'owned-star-target' : undefined);
            return (
              <tr key={carId} data-car-id={carId} data-completion={progress.completion?.kind || undefined}>
                <th scope="row">
                  <div className="collection-table-vehicle">
                    <VehicleArtwork carId={carId} size="thumb" alt="" registry={registry} />
                    <span>
                      <span aria-label={`Class ${displayClass === 'Unknown' ? 'unknown' : displayClass}`} className={badge.className}>{badge.letter}</span>
                      {' '}{name}
                    </span>
                  </div>
                </th>
                <td data-stat="rank">
                  {garageRank.rank ?? '—'}
                  {garageRank.label ? <small className="muted"> · {garageRank.label}</small> : null}
                  {rankDelta ? (
                    <small className={`vehicle-delta ${rankDelta.tone === 'positive' ? 'positive' : rankDelta.tone === 'negative' ? 'negative' : 'muted'}`} data-delta-vs={rankDeltaVs}>
                      {' '}{rankDelta.text}
                    </small>
                  ) : null}
                </td>
                <td>{p.ownedStars ?? '—'}/{p.maxStars ?? '—'}</td>
                <td>{p.atMax ? (p.ownedStars === p.maxStars ? 'At max' : 'Review stars') : p.nextShortfall ?? '—'}</td>
                <td>
                  {progress.completion?.kind && progress.completion.kind !== 'unknown'
                    ? progress.completion.label
                    : (upgStar === 0 ? 'Stock'
                      : Number.isInteger(upgStar) && upgStar > 0 ? `Profile ${upgStar}` : '—')}
                </td>
                <td>{standardCompletion(car.parts, ref) ?? '—'}</td>
                <td>{evoRecordedInstalled(car) ? 'Installed (import)' : car.raw.evo === false ? 'Not installed (import)' : '—'}
                  {activeConfig ? (
                    <small className="vehicle-evo-mode" data-evo-mode={activeConfig.mode} title={activeConfig.title}>{activeConfig.label}</small>
                  ) : null}
                </td>
                <td>{resolution.label}
                  {provenanceIncludes(resolution.provenance, 'unverified') && <small>Unverified</small>}
                  {resolution.source === 'tracker' && resolution.staleTracker && <small>Stale tracker</small>}
                  {resolution.disclosure && <small>{resolution.disclosure}</small>}
                  {goldMaxDelta && !goldMaxDelta.withheld && goldMaxDelta.componentsRecorded === false ? (
                    <small> · component configuration not recorded</small>
                  ) : null}
                </td>
                {statRows(resolution, {garageRank}).filter(({key}) => key !== 'rank')
                  .map((stat) => {
                    const delta = deltaByKey?.[stat.key];
                    const progressMetric = progress.metrics[stat.key];
                    const formatted = delta?.formatted
                      || (delta ? formatDelta(delta.delta, stat.key) : null)
                      || progressMetric?.remainingDisplay
                      || null;
                    const deltaVs = delta ? 'gold-max' : (progressMetric?.remainingDisplay ? 'owned-star-target' : undefined);
                    return (
                      <td key={stat.key} data-stat={stat.key} data-progress={progressMetric?.state || undefined}>
                        {stat.display}
                        {formatted ? (
                          <small className={`vehicle-delta ${formatted.tone === 'positive' ? 'positive' : formatted.tone === 'negative' ? 'negative' : 'muted'}`} data-delta-vs={deltaVs}>
                            {' '}{formatted.text}
                          </small>
                        ) : null}
                        {progressMetric && progressMetric.fillRatio != null ? (
                          <div className="vehicle-perf-track vehicle-perf-track-table" data-state={progressMetric.state} aria-hidden="true">
                            <i className="vehicle-perf-fill" style={{width: `${Math.round(progressMetric.fillRatio * 1000) / 10}%`}} />
                            {progressMetric.remainingRatio > 0 ? (
                              <i className="vehicle-perf-remain" style={{width: `${Math.round(progressMetric.remainingRatio * 1000) / 10}%`}} />
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                    );
                  })}
                <td><div className="collection-table-actions">
                  <button type="button" onClick={() => onEdit(car)}>Edit</button>
                  <button type="button" aria-pressed={selection.includes(carId)} disabled={p.locked === true}
                    title={p.locked ? 'Compare is available for unlocked vehicles' : undefined}
                    onClick={() => onToggleCompare?.(car)}>Compare</button>
                </div></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
