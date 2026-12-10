import React, {useState} from 'react';
import {ComparePage} from './ComparePage.jsx';
import {compareCardResolution} from './compare-resolution.js';
import {
  COMPARE_MODES,
  COMPARE_MODE_LABELS,
  compareDelta,
  compareValue,
  modeUsesOppositeBaseline,
} from './compare-modes.js';
import {metrics} from './model.js';
import {StatDisplay} from './StatDisplay.jsx';
import {formatDelta} from './stat-display.js';
import {VehicleArtwork} from './VehicleArtwork.jsx';
import {VehicleIdentity} from './VehicleIdentity.jsx';

const fmt = (v, p = 2) => (v == null ? '—' : Number(v).toFixed(p));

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

function heatClass(tone) {
  switch (tone) {
    case 'positive':
      return 'heatplus';
    case 'negative':
      return 'heatminus';
    case 'neutral':
      return '';
    default: {
      const unexpected = tone;
      throw new Error(`Unexpected delta tone: ${String(unexpected)}`);
    }
  }
}

function CompareResults({
  cars,
  catalog,
  filtered,
  selection,
  setSelection,
  toggle,
  baselineId,
  setBaselineId,
  onRemove,
}) {
  const [mode, setMode] = useState('current_vs_current');
  const [sortKey, setSortKey] = useState('rank');
  const [sortDesc, setSortDesc] = useState(true);
  const [tab, setTab] = useState(selection.length > 4 ? 'Table' : 'Cards');
  const selected = cars.filter((c) => selection.includes(c.raw.carId));
  const baseline = selected.find((c) => c.raw.carId === baselineId) || selected[0] || null;
  const opposite = modeUsesOppositeBaseline(mode);
  const baselineResolution = baseline
    ? compareCardResolution(baseline, catalog, mode, {asBaseline: opposite})
    : null;

  function sorted() {
    return [...selected].sort((a, b) => {
      const av = compareValue(a, catalog, mode, sortKey).value;
      const bv = compareValue(b, catalog, mode, sortKey).value;
      if (av == null && bv == null) return a.raw.car.localeCompare(b.raw.car);
      if (av == null) return 1;
      if (bv == null) return -1;
      return (sortDesc ? bv - av : av - bv) || a.raw.car.localeCompare(b.raw.car);
    });
  }

  function cell(car, metric, precision) {
    const sub = compareValue(car, catalog, mode, metric);
    const base = baseline
      ? compareValue(baseline, catalog, mode, metric, {asBaseline: opposite})
      : {value: null};
    const baseVal = opposite
      ? base.value
      : compareValue(baseline || {}, catalog, mode, metric).value;
    const d = compareDelta(sub.value, baseline && car.raw.carId !== baseline.raw.carId ? baseVal : null);
    const formatted = formatDelta(d);
    const heat = tab === 'Heatmap' && formatted ? heatClass(formatted.tone) : '';
    return (
      <td key={metric} className={heat}>
        <b>{fmt(sub.value, precision)}</b>
        <div className="muted" style={{fontSize: 11}}>{sub.basis}</div>
        {sub.note && <div className="muted" style={{fontSize: 10}}>{sub.note}</div>}
        {formatted && <div className={deltaClass(formatted.tone)}>{formatted.text}</div>}
      </td>
    );
  }

  return (
    <>
      <p className="muted">
        Gold-max and stock references are never used as stand-ins for missing verified current stats.
        Tracker-displayed and calculated-candidate modes are configuration evidence only — they are not
        independently verified in-game performance. Manual ranks stay preserved on calculated performance-only rows.
        Attribute cells stay blank when that side has no value.
      </p>
      <details>
        <summary>Bulk select ({selected.length})</summary>
        <button type="button" onClick={() => setSelection([...new Set([...selection, ...filtered.map((c) => c.raw.carId)])])}>Select filtered</button>
        <button type="button" onClick={() => setSelection([])}>Clear</button>
        <div className="pick">
          {filtered.map((c) => (
            <label key={c.raw.carId}>
              <input type="checkbox" checked={selection.includes(c.raw.carId)} onChange={() => toggle(c)} />
              {c.raw.car}
            </label>
          ))}
        </div>
      </details>
      <div className="toolbar">
        <label>
          Mode{' '}
          <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Compare mode">
            {COMPARE_MODES.map((m) => <option key={m} value={m}>{COMPARE_MODE_LABELS[m]}</option>)}
          </select>
        </label>
        <label>
          Baseline{' '}
          <select value={baseline?.raw.carId ?? ''} onChange={(e) => setBaselineId(e.target.value)} aria-label="Baseline car">
            {selected.map((c) => <option key={c.raw.carId} value={c.raw.carId}>{c.raw.car}</option>)}
          </select>
        </label>
        <label>
          Sort{' '}
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value)} aria-label="Sort metric">
            {metrics.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setSortDesc((x) => !x)}>{sortDesc ? 'Descending' : 'Ascending'}</button>
      </div>
      <div className="tabs">
        {['Cards', 'Table', 'Heatmap'].map((t) => (
          <button key={t} type="button" className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {!selected.length ? (
        <p className="empty-state">Select two or more cars to compare. Large selections use the table layout.</p>
      ) : tab === 'Cards' && selected.length <= 4 ? (
        <div className="cards compare-scroll">
          {sorted().map((c) => {
            const isBaseline = baseline && c.raw.carId === baseline.raw.carId;
            const asBaseline = isBaseline && opposite;
            const resolution = compareCardResolution(c, catalog, mode, {asBaseline});
            return (
              <article key={c.raw.carId} className="vehicle-card" data-car-id={c.raw.carId}>
                <VehicleArtwork carId={c.raw.carId} size="compare" alt={c.raw.car} />
                <VehicleIdentity car={c} />
                {isBaseline ? <p className="gold compare-card-note">Baseline</p> : null}
                {asBaseline ? (
                  <p className="muted compare-card-note">
                    Showing opposite evidence side for this mode (not the same source as the other cards).
                  </p>
                ) : null}
                <p className="muted compare-card-note">
                  {resolution.label}{resolution.note ? ` · ${resolution.note}` : ''}
                </p>
                <StatDisplay
                  resolution={resolution}
                  deltaBase={isBaseline ? undefined : baselineResolution || undefined}
                />
                <div className="vehicle-card-actions">
                  <button type="button" onClick={() => onRemove?.(c.raw.carId)}>Remove</button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="scroll compare-scroll">
          <table>
            <thead>
              <tr>
                <th>Car</th>
                <th>Stars</th>
                {metrics.map(([k, l]) => <th key={k}>{l}</th>)}
              </tr>
            </thead>
            <tbody>
              {sorted().map((c) => (
                <tr key={c.raw.carId}>
                  <td>{c.raw.car}</td>
                  <td>{c.raw.star}/{c.maxStars ?? '?'}</td>
                  {metrics.map(([k, , p]) => cell(c, k, p))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function CompareWorkspace(props) {
  return (
    <ComparePage
      cars={props.cars}
      selection={props.selection}
      setSelection={props.setSelection}
      filters={props.filters}
    >
      {(slot) => (
        <CompareResults
          cars={props.cars}
          catalog={props.catalog}
          filtered={props.filtered}
          selection={props.selection}
          setSelection={props.setSelection}
          toggle={props.toggle}
          baselineId={slot.baselineId}
          setBaselineId={slot.setBaselineId}
          onRemove={slot.onRemove}
        />
      )}
    </ComparePage>
  );
}
