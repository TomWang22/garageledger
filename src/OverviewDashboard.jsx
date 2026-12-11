import React, {useMemo} from 'react';
import {classAccent, classBadgeProps} from './class-colors.js';
import {
  CANDIDATE_CATEGORIES,
  CONFIRMATION_CATEGORIES,
  PERFORMANCE_CATEGORIES,
  candidateLabel,
  confirmationHint,
  confirmationLabel,
  overviewTallies,
  performanceHint,
  performanceLabel,
} from './overview-dashboard.js';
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

function Ownership({ownership, unlocked, locked}) {
  const widest = Math.max(1, ...ownership.map((r) => r.unlocked + r.locked));
  return (
    <article className="overview-card">
      <h2>Ownership by class</h2>
      <p className="muted overview-sub">{unlocked} unlocked · {locked} locked</p>
      <div className="ownership-rows">
        {ownership.filter((r) => r.cls !== 'Unknown' || r.unlocked + r.locked > 0).map((r) => {
          const badge = classBadgeProps(r.cls);
          const color = `var(${classAccent(r.cls).cssVar})`;
          return (
            <div className="ownership-row" key={r.cls}>
              <span className={badge.className} title={r.cls === 'Unknown' ? 'Class unknown' : `Class ${r.cls}`}>{badge.letter}</span>
              <div className="ownership-track" role="img" aria-label={`Class ${r.cls}: ${r.unlocked} unlocked, ${r.locked} locked`}>
                <i className="owned" style={{width: pct(r.unlocked, widest), background: color}}/>
                <i className="locked" style={{width: pct(r.locked, widest), borderColor: color}}/>
              </div>
              <b>{r.unlocked}</b>
              <span className="muted">{r.locked ? `+${r.locked} locked` : ''}</span>
            </div>
          );
        })}
      </div>
      <p className="muted overview-foot">Solid bars are unlocked cars; outlined segments are locked records. Class comes from the catalog or manual entry.</p>
    </article>
  );
}

function ConfigurationReview({confirmation, onReview}) {
  const rows = CONFIRMATION_CATEGORIES.map((k) => ({key: k, value: confirmation[k], label: confirmationLabel(k), hint: confirmationHint(k)}));
  return (
    <article className="overview-card">
      <h2>Configuration review</h2>
      <p className="muted overview-sub">
        {confirmation.operator_confirmed} of {confirmation.total} installed configurations confirmed by you
      </p>
      <StackBar segments={rows} total={confirmation.total} label="Configuration review"/>
      <Legend rows={rows} total={confirmation.total}/>
      <button type="button" onClick={onReview}>Review configurations</button>
    </article>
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
export function OverviewDashboard({cars, records, catalog, onOpen}) {
  const t = useMemo(() => overviewTallies({cars, records, catalog}), [cars, records, catalog]);
  if (!cars.length) {
    return (
      <section className="overview">
        <article className="overview-hero">
          <div>
            <p className="eyebrow">Your collection</p>
            <h2 className="overview-count">No cars yet</h2>
            <p className="muted">Import your garage export to see ownership, review progress, and performance coverage here.</p>
          </div>
          <div className="overview-actions">
            <button type="button" className="primary" onClick={() => onOpen('Import & Review')}>Start import &amp; review</button>
          </div>
        </article>
      </section>
    );
  }
  return (
    <section className="overview">
      <article className="overview-hero">
        <div>
          <p className="eyebrow">Your collection</p>
          <h2 className="overview-count">{t.unlocked}<span> cars unlocked</span></h2>
          <p className="muted">
            {t.locked} locked · {t.confirmation.operator_confirmed} confirmed by you · {t.performance.verified} verified in-game
          </p>
        </div>
        <div className="overview-actions">
          <button type="button" className="primary" onClick={() => onOpen('My Garage')}>Open My Garage</button>
          <button type="button" onClick={() => onOpen('Compare')}>Compare cars</button>
          <button type="button" onClick={() => onOpen('Import & Review')}>Import &amp; review</button>
        </div>
      </article>
      <div className="overview-grid">
        <Ownership ownership={t.ownership} unlocked={t.unlocked} locked={t.locked}/>
        <ConfigurationReview confirmation={t.confirmation} onReview={() => onOpen('My Garage', 'Completion')}/>
        <Performance performance={t.performance} candidates={t.candidates}/>
      </div>
      <details className="overview-diagnostics">
        <summary>Technical coverage diagnostics</summary>
        <Quality cars={cars}/>
      </details>
    </section>
  );
}
