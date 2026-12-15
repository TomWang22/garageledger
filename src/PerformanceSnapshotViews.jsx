/**
 * Read-only presentation of resolvePerformanceSnapshot for Details and Compare.
 * No draft, no Save, no provider writes.
 */
import React from 'react';
import {formatPerfStat, formatRank, formatTopSpeedMph} from './asphalt-format.js';
import {nitroEncodingLabel} from './evo-extended-effects.js';

function availLabel(availability, provenance = null) {
  switch (availability) {
    case 'calculated': return null;
    case 'estimated': return 'Estimated';
    case 'imported': return 'Imported';
    case 'manual':
      if (provenance === 'provider_guidance') return 'Provider guidance';
      if (provenance === 'manual_entry') return 'Manual entry';
      return 'Manual';
    case 'reference_only': return 'Reference package';
    case 'unavailable': return 'Unavailable';
    default: return availability || null;
  }
}

function MphValue({metric}) {
  if (!metric) return <>—</>;
  if (metric.availability === 'reference_only' && metric.valueMph == null) {
    return <>— <small className="muted">Reference package</small></>;
  }
  if (typeof metric.valueMph !== 'number') {
    const tag = availLabel(metric.availability, metric.provenance);
    return <>—{tag ? <small className="muted"> {tag}</small> : null}</>;
  }
  const tag = availLabel(metric.availability, metric.provenance);
  const speed = formatTopSpeedMph(metric.valueMph, {unit: true});
  return (
    <>
      {speed}
      {tag ? <small className="muted"> · {tag}</small> : null}
      {typeof metric.deltaMph === 'number' ? (
        <small className={metric.deltaMph > 0 ? 'positive' : metric.deltaMph < 0 ? 'negative' : 'muted'}>
          {' '}{metric.deltaMph > 0 ? '+' : ''}{formatTopSpeedMph(metric.deltaMph) || metric.deltaMph} EVO
        </small>
      ) : null}
    </>
  );
}

function DynamicsValue({row}) {
  if (!row) return '—';
  if (row.availability === 'unavailable' || row.value == null) {
    return <>—{row.note ? <small className="muted" title={row.note}> · {availLabel(row.availability, row.provenance) || 'Unavailable'}</small> : null}</>;
  }
  if (row.availability === 'reference_only') {
    return <>— <small className="muted">Reference package</small></>;
  }
  let text;
  if (typeof row.value !== 'number') text = String(row.value);
  else if (row.key === 'weight') text = `${Math.round(row.value)} kg`;
  else if (row.key === 'rank') text = formatRank(Math.round(row.value)) || String(row.value);
  else if (row.key === 'archetype') text = String(row.value);
  else text = formatPerfStat(row.value) || String(row.value);
  const tag = availLabel(row.availability, row.provenance);
  return (
    <>
      {text}
      {tag ? <small className="muted"> · {tag}</small> : null}
      {typeof row.delta === 'number' ? (
        <small className={row.delta > 0 ? 'positive' : row.delta < 0 ? 'negative' : 'muted'}>
          {' '}{row.delta > 0 ? '+' : ''}{row.key === 'rank' ? Math.round(row.delta) : (formatPerfStat(row.delta) || row.delta)}
        </small>
      ) : null}
    </>
  );
}

/** Speed & Aerodynamics block — ground, max air, corrected real air, nitro table. */
export function SpeedAerodynamicsSection({snapshot, heading = 'Speed & Aerodynamics'}) {
  if (!snapshot?.metrics) return null;
  const {groundTopSpeed, maximumAirSpeed, correctedRealAir, nitroModes} = snapshot.metrics;
  const evo = snapshot.configuration === 'evo';
  return (
    <section className="perf-snapshot-speed" aria-label={heading} data-configuration={snapshot.configuration}>
      <h3>{heading}</h3>
      <dl className="perf-snapshot-speed-grid">
        <div className="perf-speed-card" data-metric="ground_top_speed">
          <dt>{groundTopSpeed?.label || 'Ground top speed'}</dt>
          <dd><MphValue metric={groundTopSpeed} /></dd>
          {groundTopSpeed?.note ? <small className="muted">{groundTopSpeed.note}</small> : null}
        </div>
        <div className="perf-speed-card" data-metric="maximum_air_speed">
          <dt>{maximumAirSpeed?.label || 'Maximum air speed'}</dt>
          <dd><MphValue metric={maximumAirSpeed} /></dd>
          {maximumAirSpeed?.note ? <small className="muted">{maximumAirSpeed.note}</small> : null}
        </div>
        <div className="perf-speed-card" data-metric="corrected_real_air">
          <dt>{correctedRealAir?.label || 'Corrected real air speed'}</dt>
          <dd><MphValue metric={correctedRealAir} /></dd>
          {correctedRealAir?.note ? <small className="muted">{correctedRealAir.note}</small> : null}
        </div>
      </dl>
      <h4>Nitro speed</h4>
      <p className="muted">
        All speeds in mph. Boost is the gain over unboosted ground speed.
        {nitroEncodingLabel(snapshot.encoding) ? <> {nitroEncodingLabel(snapshot.encoding)}.</> : null}
        {snapshot.referencePackage ? (
          <> Absolute values are the {snapshot.referencePackage} reference package under the selected provider — not a partial installed upgrade, and not independently verified in-game.</>
        ) : null}
      </p>
      <table className="perf-snapshot-nitro">
        <thead>
          <tr>
            <th scope="col">Mode</th>
            {evo ? <th scope="col">Original</th> : null}
            <th scope="col">{evo ? 'Tuned' : 'Absolute (gold-max ref)'}</th>
            <th scope="col">Boost</th>
            {evo ? <th scope="col">EVO Δ</th> : null}
          </tr>
        </thead>
        <tbody>
          {(nitroModes || []).map((row) => (
            <tr key={row.mode} data-nitro-mode={row.mode} data-availability={row.availability}>
              <th scope="row">{row.label}</th>
              {evo ? <td>{typeof row.goldMaxMph === 'number' ? (formatTopSpeedMph(row.goldMaxMph) || '—') : '—'}</td> : null}
              <td>{typeof row.absoluteMph === 'number' ? (formatTopSpeedMph(row.absoluteMph) || '—') : '—'}</td>
              <td>{typeof row.boostOverGroundMph === 'number' ? `+${formatTopSpeedMph(row.boostOverGroundMph) || row.boostOverGroundMph}` : '—'}</td>
              {evo ? (
                <td>
                  {typeof row.evoDeltaMph === 'number'
                    ? `${row.evoDeltaMph > 0 ? '+' : ''}${formatTopSpeedMph(row.evoDeltaMph) || row.evoDeltaMph}`
                    : '—'}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Vehicle dynamics — accel, handling, steer, weight, archetype, nitro, rank. */
export function VehicleDynamicsSection({snapshot, heading = 'Aerodynamic and vehicle dynamics'}) {
  const rows = snapshot?.metrics?.dynamics || [];
  if (!rows.length) return null;
  return (
    <section className="perf-snapshot-dynamics" aria-label={heading}>
      <h3>{heading}</h3>
      <dl className="perf-snapshot-dynamics-list">
        {rows.map((row) => (
          <div key={row.key} data-metric={row.key} data-availability={row.availability}>
            <dt>{row.label}</dt>
            <dd><DynamicsValue row={row} /></dd>
            {row.note ? <small className="muted">{row.note}</small> : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

function SnapshotMeta({snapshot}) {
  if (!snapshot) return null;
  return (
    <p className="muted" data-configuration={snapshot.configuration} data-provider={snapshot.provider || undefined}>
      {snapshot.configuration === 'evo' ? 'EVO Tuned' : 'Standard'}
      {snapshot.provider ? ` · ${snapshot.provider}` : ''}
      {snapshot.source ? ` · ${snapshot.source}` : ''}
      {(snapshot.disclosures || []).length
        ? ` · ${(snapshot.disclosures[0] || '').slice(0, 120)}${snapshot.disclosures[0]?.length > 120 ? '…' : ''}`
        : ''}
    </p>
  );
}

/** Compare two snapshots: subject vs baseline, Speed & Nitro deltas. */
export function CompareSpeedNitroSection({subject, baseline, subjectName, baselineName}) {
  if (!subject?.metrics) return null;
  const baseModes = new Map((baseline?.metrics?.nitroModes || []).map((row) => [row.mode, row]));
  const speedKeys = [
    ['groundTopSpeed', 'Ground top speed'],
    ['maximumAirSpeed', 'Maximum air speed'],
    ['correctedRealAir', 'Corrected real air'],
  ];
  return (
    <section className="perf-compare-speed" aria-label="Speed & Nitro comparison">
      <h3>Speed & Nitro</h3>
      <SnapshotMeta snapshot={subject} />
      <p className="muted">
        {subjectName || 'Subject'} vs {baselineName || 'baseline'}. Unknown / incompatible cells stay blank — no winner highlight.
        Standard air/nitro values are gold-max reference package numbers under the saved provider selection, not silently treated as installed tuned.
      </p>
      <table className="perf-snapshot-nitro">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">{subjectName || 'Subject'}</th>
            <th scope="col">{baselineName || 'Baseline'}</th>
            <th scope="col">Δ</th>
          </tr>
        </thead>
        <tbody>
          {speedKeys.map(([key, label]) => {
            const a = subject.metrics[key];
            const b = baseline?.metrics?.[key];
            const av = typeof a?.valueMph === 'number' ? a.valueMph : null;
            const bv = typeof b?.valueMph === 'number' ? b.valueMph : null;
            const delta = av != null && bv != null ? Math.round((av - bv) * 10) / 10 : null;
            return (
              <tr key={key} data-metric={key}>
                <th scope="row">{label}</th>
                <td>{av != null ? `${av}` : '—'}</td>
                <td>{bv != null ? `${bv}` : '—'}</td>
                <td>{delta != null ? `${delta > 0 ? '+' : ''}${delta}` : '—'}</td>
              </tr>
            );
          })}
          {(subject.metrics.nitroModes || []).map((row) => {
            const other = baseModes.get(row.mode);
            const av = typeof row.absoluteMph === 'number' ? row.absoluteMph : null;
            const bv = typeof other?.absoluteMph === 'number' ? other.absoluteMph : null;
            const delta = av != null && bv != null ? Math.round((av - bv) * 10) / 10 : null;
            return (
              <tr key={`nitro-${row.mode}`} data-nitro-mode={row.mode}>
                <th scope="row">{row.label} nitro</th>
                <td>{av != null ? `${av}` : '—'}</td>
                <td>{bv != null ? `${bv}` : '—'}</td>
                <td>{delta != null ? `${delta > 0 ? '+' : ''}${delta}` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export function CompareDynamicsSection({subject, baseline, subjectName, baselineName}) {
  const rows = subject?.metrics?.dynamics || [];
  if (!rows.length) return null;
  const baseMap = new Map((baseline?.metrics?.dynamics || []).map((row) => [row.key, row]));
  return (
    <section className="perf-compare-dynamics" aria-label="Vehicle Dynamics comparison">
      <h3>Vehicle Dynamics</h3>
      <table className="perf-snapshot-nitro">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">{subjectName || 'Subject'}</th>
            <th scope="col">{baselineName || 'Baseline'}</th>
            <th scope="col">Δ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const other = baseMap.get(row.key);
            const av = typeof row.value === 'number' ? row.value : null;
            const bv = typeof other?.value === 'number' ? other.value : null;
            const delta = av != null && bv != null ? Math.round((av - bv) * 100) / 100 : null;
            return (
              <tr key={row.key} data-metric={row.key}>
                <th scope="row">{row.label}</th>
                <td>{av != null ? String(av) : (row.value != null ? String(row.value) : '—')}</td>
                <td>{bv != null ? String(bv) : (other?.value != null ? String(other.value) : '—')}</td>
                <td>{delta != null ? `${delta > 0 ? '+' : ''}${delta}` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
