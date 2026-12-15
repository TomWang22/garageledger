import React, {useEffect, useId, useState} from 'react';
import {ComparePage} from './ComparePage.jsx';
import {useOperatorArtwork} from './use-operator-artwork.js';
import {
  COMPARE_PROVENANCE_LABELS,
  compareCardResolution,
  compareLayoutRow,
  evoDeltaDisclosure,
  mixedSourceDeltaDisclosure,
} from './compare-resolution.js';
import {
  COMPARE_MODES,
  COMPARE_MODE_LABELS,
  compareValue,
  modeUsesOppositeBaseline,
  readCompareMode,
  writeCompareMode,
} from './compare-modes.js';
import {estimatePreferenceEnabled} from './custom-build-estimate-pref.js';
import {readStandardEndpointPreference} from './standard-endpoint-preference.js';
import {resolvePerformanceSnapshot} from './resolved-performance.js';
import {
  CompareDynamicsSection,
  CompareSpeedNitroSection,
} from './PerformanceSnapshotViews.jsx';
import {metrics} from './model.js';
import {CATALOG_POLICY_LABELS} from './catalog-policy.js';
import {StatDisplay} from './StatDisplay.jsx';
import {deltaAriaLabel} from './stat-display.js';
import {VehicleArtwork} from './VehicleArtwork.jsx';
import {VehicleIdentity} from './VehicleIdentity.jsx';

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

function providerName(provider) {
  switch (provider) {
    case 'asec':
      return 'ASEC';
    case 'a9garage':
      return 'A9Garage';
    default:
      return 'EVO reference';
  }
}

/** Original gold-max vs displayed/calculated EVO performance — signed deltas, not a second config. */
function EvoTunedVsGoldMax({comparison, compact = false}) {
  if (!comparison?.rows?.length) return null;
  const source = `${providerName(comparison.provider)}${comparison.version ? ` @ ${comparison.version}` : ''}`;
  const title = comparison.title || 'EVO Tuned';
  const calculated = comparison.sourceKind === 'evo_calculated';
  if (compact) {
    const rank = comparison.rows.find((row) => row.key === 'rank');
    return (
      <div className="muted compare-evo-summary" data-evo-compare="summary" data-source-kind={comparison.sourceKind || undefined}>
        {title} vs original gold-max rank: {rank?.formatted?.text ?? '—'}
        {source && source !== '—' ? ` · ${source}` : ''}
      </div>
    );
  }
  return (
    <details className="compare-evo-detail" data-evo-compare="detail" data-source-kind={comparison.sourceKind || undefined}>
      <summary>{title} vs original gold-max</summary>
      <table className="cb-evo-table">
        <thead>
          <tr><th scope="col">Metric</th><th scope="col">Original gold-max</th><th scope="col">Displayed</th><th scope="col">Delta</th></tr>
        </thead>
        <tbody>
          {comparison.rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td>{row.goldMax ?? '—'}</td>
              <td>{row.tuned ?? '—'}</td>
              <td className={row.formatted ? deltaClass(row.formatted.tone) : 'muted'}>{row.formatted?.text ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        {calculated
          ? `Calculated from the saved EVO configuration (${source}${comparison.archetype ? ` · ${comparison.archetype} archetype` : ''}).`
          : `${title}${comparison.componentsRecorded === false ? ' · component configuration not recorded' : ''} · not EVO calculated.`}
        {' '}Original gold-max is a catalog reference, not installed performance. Not verified in-game.
      </p>
    </details>
  );
}

function CompareResults({
  cars,
  catalog,
  catalogPolicy = 'merged_strict',
  filtered,
  selection,
  setSelection,
  toggle,
  baselineId,
  setBaselineId,
  onRemove,
  registry,
  storage,
  workspaceId = null,
}) {
  const prefStorage = storage || (typeof localStorage === 'undefined' ? null : localStorage);
  const estimateEnabled = estimatePreferenceEnabled(workspaceId, prefStorage);
  const workspaceEndpointPref = readStandardEndpointPreference(workspaceId, prefStorage);
  const [mode, setMode] = useState(() => readCompareMode(prefStorage));
  const [sortKey, setSortKey] = useState('rank');
  const [sortDesc, setSortDesc] = useState(true);
  const canShowCards = selection.length <= 4;
  const COMPARE_VIEWS = ['Cards', 'Table', 'Heatmap', 'Speed & Nitro', 'Dynamics'];
  const [tab, setTab] = useState(canShowCards ? 'Cards' : 'Table');
  const [comparisonBasis, setComparisonBasis] = useState('configured');
  useEffect(() => {
    if (!canShowCards && tab === 'Cards') setTab('Table');
  }, [canShowCards, tab]);

  const baselineHintId = useId();
  const selected = cars.filter((c) => selection.includes(c.raw.carId));
  const baseline = selected.find((c) => c.raw.carId === baselineId) || selected[0] || null;
  const opposite = modeUsesOppositeBaseline(mode);
  const baselineResolution = baseline
    ? compareCardResolution(baseline, catalog, mode, {
      asBaseline: opposite,
      estimateEnabled,
      workspaceEndpointPref,
    })
    : null;

  function chooseMode(next) {
    setMode(writeCompareMode(next, prefStorage));
  }

  function sorted() {
    const sortValue = (car) => compareValue(car, catalog, mode, sortKey, {
      asBaseline: opposite && car.raw.carId === baseline?.raw.carId,
      estimateEnabled,
      workspaceEndpointPref,
    }).value;
    return [...selected].sort((a, b) => {
      const av = sortValue(a);
      const bv = sortValue(b);
      if (av == null && bv == null) return a.raw.car.localeCompare(b.raw.car);
      if (av == null) return 1;
      if (bv == null) return -1;
      return (sortDesc ? bv - av : av - bv) || a.raw.car.localeCompare(b.raw.car);
    });
  }

  return (
    <>
      <p className="muted" data-catalog-policy={catalogPolicy}>
        Gold-max and stock references are never used as stand-ins for missing verified current stats.
        Tracker-displayed and calculated-candidate modes are configuration evidence only — they are not
        independently verified in-game performance. Manual ranks stay preserved on calculated performance-only rows.
        Attribute cells stay blank when that side has no value.
        Active reference catalog: <strong>{CATALOG_POLICY_LABELS[catalogPolicy] || catalogPolicy}</strong>
        {' '}(same workspace preference as Collection).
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
          <select value={mode} onChange={(e) => chooseMode(e.target.value)} aria-label="Compare mode">
            {COMPARE_MODES.map((m) => <option key={m} value={m}>{COMPARE_MODE_LABELS[m]}</option>)}
          </select>
        </label>
        <div className="compare-baseline-control">
          <label>
            Baseline{' '}
            <select
              value={baseline?.raw.carId ?? ''}
              onChange={(e) => setBaselineId(e.target.value)}
              aria-label="Baseline car"
              aria-describedby={baseline ? baselineHintId : undefined}
            >
              {selected.map((c) => <option key={c.raw.carId} value={c.raw.carId}>{c.raw.car}</option>)}
            </select>
          </label>
          {baseline && <small id={baselineHintId}>Deltas vs {baseline.raw.car}</small>}
        </div>
        <label>
          Sort{' '}
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value)} aria-label="Sort metric">
            {metrics.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setSortDesc((x) => !x)}>{sortDesc ? 'Descending' : 'Ascending'}</button>
      </div>
      <div className="tabs compare-view-tabs" role="group" aria-label="Compare view">
        {COMPARE_VIEWS.map((t) => (
          <button
            key={t}
            type="button"
            className={tab === t ? 'active' : ''}
            aria-pressed={tab === t}
            disabled={t === 'Cards' && !canShowCards}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {!selected.length ? (
        <p className="empty-state">Select two or more cars to compare. Large selections use the table layout.</p>
      ) : tab === 'Speed & Nitro' || tab === 'Dynamics' ? (
        <div className="scroll compare-scroll perf-compare-panels">
          {tab === 'Speed & Nitro' ? (
            <div className="compare-basis-toggle" role="group" aria-label="Comparison basis">
              <button
                type="button"
                className={comparisonBasis === 'configured' ? 'active' : ''}
                aria-pressed={comparisonBasis === 'configured'}
                data-comparison-basis="configured"
                onClick={() => setComparisonBasis('configured')}
              >
                Configured
              </button>
              <button
                type="button"
                className={comparisonBasis === 'published_gold_max_reference' ? 'active' : ''}
                aria-pressed={comparisonBasis === 'published_gold_max_reference'}
                data-comparison-basis="published_gold_max_reference"
                onClick={() => setComparisonBasis('published_gold_max_reference')}
              >
                Published gold-max reference
              </button>
            </div>
          ) : null}
          {(() => {
            const snapOpts = {surface: 'compare', estimateEnabled, workspaceEndpointPref};
            const baselineSnap = baseline
              ? resolvePerformanceSnapshot(baseline, catalog, snapOpts)
              : null;
            return sorted().filter((c) => !baseline || c.raw.carId !== baseline.raw.carId).map((c) => {
              const subjectSnap = resolvePerformanceSnapshot(c, catalog, snapOpts);
              return (
                <article key={c.raw.carId} className="perf-compare-panel" data-car-id={c.raw.carId}>
                  <h2>{c.raw.car}</h2>
                  {tab === 'Speed & Nitro' ? (
                    <CompareSpeedNitroSection
                      subject={subjectSnap}
                      baseline={baselineSnap}
                      subjectName={c.raw.car}
                      baselineName={baseline?.raw?.car}
                      comparisonBasis={comparisonBasis}
                    />
                  ) : (
                    <CompareDynamicsSection
                      subject={subjectSnap}
                      baseline={baselineSnap}
                      subjectName={c.raw.car}
                      baselineName={baseline?.raw?.car}
                    />
                  )}
                </article>
              );
            });
          })()}
        </div>
      ) : tab === 'Cards' ? (
        <div className="cards compare-cards compare-scroll" data-vehicles={selected.length}>
          {sorted().map((c) => {
            const isBaseline = baseline && c.raw.carId === baseline.raw.carId;
            const asBaseline = isBaseline && opposite;
            const resolution = compareCardResolution(c, catalog, mode, {
              asBaseline,
              estimateEnabled,
              workspaceEndpointPref,
            });
            const mixedDisclosure = mode === 'auto_vs_auto' && !isBaseline
              ? mixedSourceDeltaDisclosure(resolution, baselineResolution)
              : null;
            const estimatedInputs = Boolean(
              resolution?.estimatedMetrics
                && Object.values(resolution.estimatedMetrics).some(Boolean),
            ) || Boolean(
              baselineResolution?.estimatedMetrics
                && Object.values(baselineResolution.estimatedMetrics).some(Boolean),
            );
            const deltaDisclosure = [
              mixedDisclosure,
              !isBaseline ? evoDeltaDisclosure(resolution, baselineResolution) : null,
              !isBaseline && estimatedInputs
                ? 'Deltas include estimated inputs — not independently exact.'
                : null,
            ].filter(Boolean).join(' ') || null;
            return (
              <article key={c.raw.carId} className="vehicle-card" data-car-id={c.raw.carId} data-baseline={isBaseline || undefined}>
                <VehicleArtwork carId={c.raw.carId} size="compare" alt={c.raw.car} registry={registry} />
                <VehicleIdentity car={c} />
                <div className="compare-card-notes">
                  {isBaseline ? <p className="gold compare-card-note">Baseline</p> : null}
                  {asBaseline ? (
                    <p className="muted compare-card-note">
                      Showing opposite evidence side for this mode (not the same source as the other cards).
                    </p>
                  ) : null}
                  <p className="muted compare-card-note">
                    Source: {resolution.label}{resolution.note ? ` · ${resolution.note}` : ''}
                  </p>
                  <p className="muted compare-card-note" data-provenance={resolution.provenanceKind}>
                    Provenance: {COMPARE_PROVENANCE_LABELS[resolution.provenanceKind] ?? COMPARE_PROVENANCE_LABELS.unavailable}
                  </p>
                  <p className="muted compare-card-note">Verification: {resolution.verification.label}</p>
                  <p className="muted compare-card-note">Configuration: {resolution.confirmation.label}</p>
                  {resolution.disclosure ? <p className="muted compare-card-note">{resolution.disclosure}</p> : null}
                  {deltaDisclosure ? <p className="vehicle-delta-warning">{deltaDisclosure}</p> : null}
                  <EvoTunedVsGoldMax comparison={resolution.evoComparison} />
                </div>
                <StatDisplay
                  resolution={resolution}
                  garageRank={resolution.garageRank || null}
                  deltaBase={isBaseline ? undefined : baselineResolution || undefined}
                  showEvoChanges={false}
                  car={c}
                  reference={catalog?.[c?.raw?.carId] || null}
                  evoGoldMaxComparison={resolution.evoComparison}
                  workspaceEndpointPref={workspaceEndpointPref}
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
          <table className="compare-table">
            <thead>
              <tr>
                <th>Car</th>
                <th>Stars</th>
                {metrics.map(([k, l]) => <th key={k}>{l}</th>)}
              </tr>
            </thead>
            <tbody>
              {sorted().map((c) => {
                const layout = compareLayoutRow(c, baseline, catalog, mode, {
                  estimateEnabled,
                  workspaceEndpointPref,
                });
                return (
                  <tr key={c.raw.carId} data-baseline={layout.isBaseline || undefined}>
                    <td>
                      <div className="compare-table-vehicle">
                        {c.raw.car}
                        {layout.isBaseline && <span className="compare-baseline-badge">Baseline</span>}
                      </div>
                      <div className="muted">Source: {layout.label}</div>
                      <div className="muted" data-provenance={layout.provenanceKind}>
                        Provenance: {COMPARE_PROVENANCE_LABELS[layout.provenanceKind] ?? COMPARE_PROVENANCE_LABELS.unavailable}
                      </div>
                      <EvoTunedVsGoldMax comparison={layout.evoComparison} compact />
                      <div className="muted">Verification: {layout.verification.label}</div>
                      <div className="muted">Configuration: {layout.confirmation.label}</div>
                      {layout.disclosure ? <div className="muted">{layout.disclosure}</div> : null}
                      {layout.warning ? <div className="vehicle-delta-warning">{layout.warning}</div> : null}
                      {layout.deltaDisclosure ? <div className="vehicle-delta-warning">{layout.deltaDisclosure}</div> : null}
                    </td>
                    <td>{c.raw.star}/{c.maxStars ?? '?'}</td>
                    {metrics.map(([k]) => {
                      const cell = layout.cells[k];
                      const heat = tab === 'Heatmap' ? cell.heat : '';
                      return (
                        <td key={k} className={heat}>
                          <b aria-label={cell.estimated ? `Estimated ${cell.display}` : undefined}>{cell.display}</b>
                          {cell.estimated ? <div className="muted" style={{fontSize: 11}}>Estimated</div> : null}
                          <div className="muted" style={{fontSize: 11}}>{layout.basis}</div>
                          {layout.note ? <div className="muted" style={{fontSize: 10}}>{layout.note}</div> : null}
                          {k === 'rank' && cell.provenance ? (
                            <div className="muted compare-rank-provenance">{cell.provenance}</div>
                          ) : null}
                          {cell.formatted && (
                            <div
                              className={deltaClass(cell.formatted.tone)}
                              role="img"
                              aria-label={
                                layout.estimatedInputs
                                  ? `${deltaAriaLabel(cell.formatted)} (includes estimated inputs)`
                                  : deltaAriaLabel(cell.formatted)
                              }
                            >
                              {cell.formatted.text}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function CompareWorkspace(props) {
  const {registry} = useOperatorArtwork(props.artworkApi, {mode: props.artworkMode === 'owner' ? 'owner' : 'dev'});
  return (
    <ComparePage
      cars={props.cars}
      selection={props.selection}
      setSelection={props.setSelection}
      filters={props.filters}
      registry={registry}
    >
      {(slot) => (
        <CompareResults
          cars={props.cars}
          catalog={props.catalog}
          catalogPolicy={props.catalogPolicy}
          filtered={props.filtered}
          selection={props.selection}
          setSelection={props.setSelection}
          toggle={props.toggle}
          baselineId={slot.baselineId}
          setBaselineId={slot.setBaselineId}
          onRemove={slot.onRemove}
          registry={registry}
          storage={props.storage}
          workspaceId={props.workspaceId}
        />
      )}
    </ComparePage>
  );
}
