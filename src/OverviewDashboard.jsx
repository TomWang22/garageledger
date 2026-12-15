import React, {useMemo, useState} from 'react';
import {formatCredits} from './asphalt-format.js';
import {classAccent, classBadgeProps} from './class-colors.js';
import {estimatePreferenceEnabled} from './custom-build-estimate-pref.js';
import {readStandardEndpointPreference} from './standard-endpoint-preference.js';
import {garageProgressionTallies, garageResourceSummary} from './garage-progression.js';
import {
  CANDIDATE_CATEGORIES,
  PERFORMANCE_CATEGORIES,
  candidateLabel,
  evoDisclosureTallies,
  overviewTallies,
  performanceHint,
  performanceLabel,
} from './overview-dashboard.js';
import {completionFilterLabel, progressionMetricGroups} from './progression-metrics.js';
import {Quality} from './Workspaces.jsx';

const pct = (n, total) => `${(100 * n) / Math.max(1, total)}%`;

function StackBar({segments, total, label}) {
  const text = segments.map((s) => `${s.label} ${s.value}`).join(', ');
  return (
    <div className="stack-bar" role="img" aria-label={`${label}: ${text} of ${total}`}>
      {segments.filter((s) => s.value > 0).map((s) => (
        <i key={s.key} data-segment={s.key} style={{width: pct(s.value, total)}} title={`${s.label}: ${s.value}`}/>
      ))}
    </div>
  );
}

function Legend({rows, total}) {
  return (
    <ul className="overview-legend">
      {rows.map((r) => (
        <li key={r.key}>
          <span className="legend-swatch" data-segment={r.key} aria-hidden="true"/>
          <span>
            <strong>{r.label}</strong>
            {r.hint && <small>{r.hint}</small>}
          </span>
          <b>{r.value}<span className="muted">/{total}</span></b>
        </li>
      ))}
    </ul>
  );
}

function MetricLink({metric, onOpenCollection, valueOnly = false}) {
  const {label, value, completionFilter} = metric;
  return (
    <button type="button" className="overview-metric"
      aria-label={`${completionFilterLabel(completionFilter)}: ${value} ${value === 1 ? 'car' : 'cars'}`}
      onClick={() => onOpenCollection(completionFilter)}>
      {!valueOnly && <span>{label}</span>}
      <strong>{value}</strong>
    </button>
  );
}

function MetricList({metrics, onOpenCollection, className = ''}) {
  return (
    <ul className={`overview-metrics ${className}`}>
      {metrics.map(metric => (
        <li key={metric.completionFilter.kind}><MetricLink metric={metric} onOpenCollection={onOpenCollection}/></li>
      ))}
    </ul>
  );
}

function ClassProgression({classes, onOpenCollection}) {
  return (
    <article className="overview-card">
      <h2>By class</h2>
      <div className="overview-class-scroll">
        <table className="overview-classes" aria-label="Garage progression by class">
          <thead><tr>
            <th scope="col">Class</th><th scope="col">Unlocked</th><th scope="col">Locked</th>
            <th scope="col">Max stars</th><th scope="col">Gold-max</th><th scope="col">Not gold-max</th>
          </tr></thead>
          <tbody>{classes.map(({cls, metrics}) => {
            const badge = classBadgeProps(cls);
            return (
              <tr key={cls} style={{'--overview-class-color': `var(${classAccent(cls).cssVar})`}}>
                <th scope="row"><span className={badge.className} aria-label={cls}>{badge.letter}</span></th>
                {metrics.map(metric => <td key={metric.completionFilter.kind}>
                  <MetricLink metric={metric} onOpenCollection={onOpenCollection} valueOnly/>
                </td>)}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <p className="muted overview-foot">Not gold-max includes unknown configurations.</p>
    </article>
  );
}

function Resources({summary}) {
  const resources = [
    ['BP to next step', summary.blueprintShortfall],
    ['Missing EIPs at owned stars', summary.installableEips],
    ['EIPs at future stars', summary.futureEips],
    ['Credits to gold-max', summary.remainingCredits],
  ];
  return (
    <article className="overview-card">
      <h2>Resources remaining</h2>
      <dl className="overview-resources">
        {resources.map(([label, {sum, known, total}]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{sum === null ? 'Unknown' : (label === 'Credits to gold-max'
              ? (formatCredits(sum, {style: 'full'})?.text ?? String(sum))
              : sum.toLocaleString('en-US'))}
              <small>{known}/{total} cars covered</small>
            </dd>
          </div>
        ))}
      </dl>
      <p className="muted overview-foot">
        Totals cover only cars with enough data. BP uses recorded, current balances for the next star or BP unlock;
        max-star unlocked and key-locked cars are excluded. Carry-forward to max isn’t assumed.
        EIPs (epic import parts) and credits cover unlocked cars. Future EIPs are slots gated by later stars;
        credits are reference prices for all remaining standard upgrades, including future stars.
      </p>
    </article>
  );
}

const EVO_AXES = [
  ['capable', 'Catalog-capable', 'EVO reference or catalog marks the car EVO-capable.'],
  ['historicalFlag', 'Historical EVO flag', 'Imported roster flag only — not equipped components.'],
  ['unlocked', 'Unlocked (recorded)', 'You recorded EVO as unlocked.'],
  ['active', 'EVO Tuned active', 'Saved active configuration is EVO Tuned.'],
  ['equipped', 'Fully equipped', 'Every EVO component slot recorded.'],
  ['calculable', 'Calculable', 'Saved EVO Tuned result resolves here (gold-max + loaded reference).'],
];

function EvoDisclosure({tally}) {
  return (
    <dl className="overview-resources overview-evo-axes" aria-label="EVO evidence">
      {EVO_AXES.map(([key, label, hint]) => (
        <div key={key} data-evo-axis={key} title={hint}>
          <dt>{label}</dt>
          <dd>{tally[key]}<small>/{tally.total}</small></dd>
        </div>
      ))}
    </dl>
  );
}

function Performance({performance, candidates}) {
  const rows = PERFORMANCE_CATEGORIES.map((k) => ({key: k, value: performance[k], label: performanceLabel(k), hint: performanceHint(k)}));
  const stored = CANDIDATE_CATEGORIES.filter((k) => candidates[k] > 0);
  return (
    <article className="overview-card overview-performance">
      <h2>Performance data</h2>
      <p className="muted overview-sub">
        {performance.available} of {performance.total} cars show stats in Auto · one source per car
      </p>
      <StackBar segments={rows} total={performance.total} label="Performance data"/>
      <Legend rows={rows} total={performance.total}/>
      {performance.partialFields > 0 && (
        <p className="muted overview-foot">{performance.partialFields} shown with one or more fields still missing.</p>
      )}
      {candidates.total > 0 && (
        <p className="muted overview-foot">
          {candidates.total} stored calculated candidates:{' '}
          {stored.map((k, i) => <React.Fragment key={k}>{i ? ' · ' : ''}{candidates[k]} {candidateLabel(k).toLowerCase()}</React.Fragment>)}.
          {' '}A stored calculation is evidence about a reference profile, not proof that it matches your car in-game.
        </p>
      )}
    </article>
  );
}

/**
 * Personal collection dashboard. Read-only: every action navigates; nothing here
 * confirms, calculates, or writes garage data.
 */
export function OverviewDashboard({
  cars,
  records,
  catalog,
  catalogLabel,
  onOpen,
  onOpenCollection,
  workspaceId = null,
  storage = null,
}) {
  const prefStorage = storage || (typeof localStorage === 'undefined' ? null : localStorage);
  const estimateEnabled = estimatePreferenceEnabled(workspaceId, prefStorage);
  const workspaceEndpointPref = readStandardEndpointPreference(workspaceId, prefStorage);
  const tallies = useMemo(() => garageProgressionTallies({cars, records, catalog}), [cars, records, catalog]);
  const resources = useMemo(() => garageResourceSummary({cars, records, catalog}), [cars, records, catalog]);
  const evoTally = useMemo(
    () => evoDisclosureTallies({cars, catalog, estimateEnabled, workspaceEndpointPref}),
    [cars, catalog, estimateEnabled, workspaceEndpointPref],
  );
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const diagnostics = useMemo(
    () => (diagnosticsOpen
      ? overviewTallies({cars, records, catalog, estimateEnabled, workspaceEndpointPref})
      : null),
    [cars, records, catalog, diagnosticsOpen, estimateEnabled, workspaceEndpointPref],
  );
  if (!tallies.ownership.tracked) {
    return (
      <section className="overview">
        <article className="overview-hero">
          <div>
            <p className="eyebrow">Your collection</p>
            <h2>No cars yet</h2>
            <p className="muted">Import your garage export to see ownership and completion progress.</p>
          </div>
          <div className="overview-actions">
            <button type="button" className="primary" onClick={() => onOpen('Import & Review')}>Start import &amp; review</button>
          </div>
        </article>
      </section>
    );
  }
  const metrics = progressionMetricGroups(tallies);
  return (
    <section className="overview">
      <article className="overview-hero">
        <div className="overview-hero-heading">
          <div>
            <h2>Garage progression</h2>
            <p className="muted">Reference catalog: {catalogLabel || 'Selected catalog'}. Select a count to see the cars in Collection.</p>
          </div>
          <button type="button" onClick={() => onOpen('My Garage')}>Open My Garage</button>
        </div>
        <MetricList className="overview-kpis" metrics={metrics.ownership} onOpenCollection={onOpenCollection}/>
      </article>
      <div className="overview-grid">
        <div className="overview-column">
          <article className="overview-card">
            <h2>Star progression</h2>
            <StackBar label="Star progression" total={tallies.ownership.unlocked}
              segments={metrics.stars.map(row => ({...row, key: row.completionFilter.kind}))}/>
            <MetricList className="overview-star-metrics" metrics={metrics.stars} onOpenCollection={onOpenCollection}/>
          </article>
          <ClassProgression classes={metrics.classes} onOpenCollection={onOpenCollection}/>
        </div>
        <article className="overview-card">
          <h2>Standard upgrade completion</h2>
          <p className="muted overview-sub">One category per unlocked car. Recorded parts are compared to owned-star limits; EVO is separate.</p>
          <MetricList metrics={metrics.standard} onOpenCollection={onOpenCollection}/>
        </article>
      </div>
      <div className="overview-grid overview-secondary-grid">
        <article className="overview-card">
          <h2>EVO status</h2>
          <MetricList metrics={metrics.evo} onOpenCollection={onOpenCollection}/>
          <MetricLink metric={metrics.goldMaxWithoutEvo} onOpenCollection={onOpenCollection}/>
          <EvoDisclosure tally={evoTally}/>
          <p className="muted overview-foot">
            Installed counts above come from the imported flag. Capable, unlocked, equipped, and calculable are separate:
            a flag never implies equipped components, and equipped is not calculable without gold-max and a loaded EVO reference.
          </p>
        </article>
        <article className="overview-card">
          <h2>Blueprint progression</h2>
          <MetricList metrics={metrics.blueprints} onOpenCollection={onOpenCollection}/>
          <p className="muted overview-foot">Unlock readiness may come from BP or a recorded key.</p>
        </article>
        <article className="overview-card">
          <h2>Configuration review</h2>
          <MetricList metrics={metrics.confirmation} onOpenCollection={onOpenCollection}/>
          <p className="muted overview-foot">Tooling-prepared configurations are pending, not operator-confirmed.</p>
          <button type="button" onClick={() => onOpen('My Garage', 'Completion')}>Review configurations</button>
        </article>
      </div>
      <Resources summary={resources}/>
      <details className="overview-diagnostics" onToggle={event => setDiagnosticsOpen(event.currentTarget.open)}>
        <summary>Technical coverage diagnostics</summary>
        {diagnostics && <>
          <Performance performance={diagnostics.performance} candidates={diagnostics.candidates}/>
          <Quality cars={cars}/>
        </>}
      </details>
    </section>
  );
}
