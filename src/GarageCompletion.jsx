import React, {useMemo, useState} from 'react';
import {
  REVIEW_CATEGORIES,
  planGarageCompletion,
  candidateFromCompletionRow,
  planStockConfigurationConfirmations,
  planGoldMaxConfigurationConfirmations,
} from './garage-completion.js';
import {applyAcquisitionCandidates} from './acquisition-reconcile.js';
import {buildPrivateEffectEvidenceProposal} from './acquisition-review.js';
import {confirmStockConfigurations} from './stock-config.js';
import {confirmGoldMaxConfigurations} from './gold-max-config.js';
import {metrics} from './model.js';

const LABELS = {
  stock_profile_confirmation: '1. Stock-profile confirmation',
  gold_max_configuration_confirmation: '2. Gold-max installed-configuration confirmation',
  standard_upgrade_confirmation: '3. Standard upgrade-profile confirmation',
  eip_configuration_review: '4. EIP configuration review',
  missing_performance_fields: '5. Missing performance fields',
  screenshot_or_manual_needed: '6. Screenshot / manual observation needed',
  evo_configuration_review: '7. EVO / overclock review',
  identity_resolution: '8. Identity resolution',
  reference_conflicts: '9. Reference conflicts',
  already_complete: '10. Already complete',
};

export function GarageCompletion({state, cars, catalog, onApply, onManual, onOnboarding}) {
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [skipped, setSkipped] = useState(() => new Set());
  const [stockClass, setStockClass] = useState('All');
  const [stockSelection, setStockSelection] = useState(() => new Set());
  const [goldClass, setGoldClass] = useState('All');
  const [goldSelection, setGoldSelection] = useState(() => new Set());
  const plan = useMemo(() => planGarageCompletion(cars, catalog), [cars, catalog]);
  const stockPlan = useMemo(() => planStockConfigurationConfirmations(cars, catalog), [cars, catalog]);
  const goldPlan = useMemo(() => planGoldMaxConfigurationConfirmations(cars, catalog), [cars, catalog]);
  const visible = plan.rows.filter((r) => {
    if (skipped.has(r.id)) return false;
    if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
    if (query && !(`${r.name} ${r.id}`.toLowerCase().includes(query.toLowerCase()))) return false;
    if (r.category === 'already_complete' && categoryFilter === 'all') return false;
    return true;
  });
  const current = visible[Math.min(cursor, Math.max(0, visible.length - 1))] || null;

  const stockVisible = stockPlan.rows.filter((r) => {
    if (stockClass !== 'All' && (r.class || 'Unknown') !== stockClass) return false;
    if (query && !(`${r.name} ${r.id}`.toLowerCase().includes(query.toLowerCase()))) return false;
    return r.eligible || r.alreadyConfirmed;
  });
  const stockEligibleVisible = stockVisible.filter((r) => r.eligible);

  const goldVisible = goldPlan.rows.filter((r) => {
    if (goldClass !== 'All' && (r.class || 'Unknown') !== goldClass) return false;
    if (query && !(`${r.name} ${r.id}`.toLowerCase().includes(query.toLowerCase()))) return false;
    return r.eligible || r.alreadyConfirmed;
  });
  const goldEligibleVisible = goldVisible.filter((r) => r.eligible);

  function confirmRow(row) {
    if (!row?.stats || !Object.values(row.stats).some((v) => v != null)) {
      alert('No calculable candidate for this row — use manual entry or screenshots');
      return;
    }
    const cand = candidateFromCompletionRow(row, catalog);
    const result = applyAcquisitionCandidates(state, [cand]);
    onApply(result.state);
    setCursor((i) => Math.min(i, Math.max(0, visible.length - 2)));
  }

  function confirmReadyBatch() {
    const ready = visible.filter((r) => r.ready || r.category === 'stock_profile_confirmation' || r.category === 'standard_upgrade_confirmation')
      .filter((r) => r.stats && Object.values(r.stats).some((v) => v != null));
    if (!ready.length) {
      alert('No ready calculable rows in the current queue');
      return;
    }
    if (!confirm(`Save ${ready.length} calculated candidates? Verified observations stay untouched. Installed parts are not written.`)) return;
    const cands = ready.map((r) => candidateFromCompletionRow(r, catalog));
    const result = applyAcquisitionCandidates(state, cands);
    onApply(result.state);
    setCursor(0);
  }

  function toggleStock(id) {
    setStockSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectEligibleStock() {
    setStockSelection(new Set(stockEligibleVisible.map((r) => r.id)));
  }

  function confirmStockBatch() {
    const ids = [...stockSelection].filter((id) => stockEligibleVisible.some((r) => r.id === id));
    if (!ids.length) {
      alert('Select one or more eligible stock vehicles first');
      return;
    }
    const preview = ids.slice(0, 12).map((id) => stockPlan.rows.find((r) => r.id === id)?.name || id).join(', ');
    const more = ids.length > 12 ? ` … (+${ids.length - 12} more)` : '';
    if (!confirm(
      `Confirm stock installed configuration for ${ids.length} vehicle(s)?\n\n`
      + 'This writes confirmed-zero installed stages/parts (16 fields), bumps configuration revision, '
      + 'and marks incompatible current observations stale. It does NOT verify in-game performance.\n\n'
      + preview + more,
    )) return;
    const result = confirmStockConfigurations(state, ids, catalog);
    onApply(result.state);
    setStockSelection(new Set());
    const msg = [
      `Confirmed ${result.confirmed.length}`,
      result.idempotent.length ? `idempotent ${result.idempotent.length}` : null,
      result.rejected.length ? `rejected ${result.rejected.length}` : null,
    ].filter(Boolean).join(' · ');
    alert(msg + '. Remaining costs become configuration-confirmed reference projections where schedules are complete.');
  }

  function toggleGold(id) {
    setGoldSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectEligibleGold() {
    setGoldSelection(new Set(goldEligibleVisible.map((r) => r.id)));
  }

  function confirmGoldBatch() {
    const ids = [...goldSelection].filter((id) => goldEligibleVisible.some((r) => r.id === id));
    if (!ids.length) {
      alert('Select one or more eligible gold-max vehicles first');
      return;
    }
    const preview = ids.slice(0, 12).map((id) => goldPlan.rows.find((r) => r.id === id)?.name || id).join(', ');
    const more = ids.length > 12 ? ` … (+${ids.length - 12} more)` : '';
    if (!confirm(
      `Confirm gold-max / standard-max installed configuration for ${ids.length} vehicle(s)?\n\n`
      + 'You are confirming that ALL applicable standard upgrade stages and import parts are installed. '
      + 'MAXED labels and owned=upg=max stars do not authorize this by themselves. '
      + 'Does NOT invent EIP effects or verify current performance.\n\n'
      + preview + more,
    )) return;
    const result = confirmGoldMaxConfigurations(state, ids, catalog);
    onApply(result.state);
    setGoldSelection(new Set());
    const msg = [
      `Confirmed ${result.confirmed.length}`,
      result.idempotent.length ? `idempotent ${result.idempotent.length}` : null,
      result.rejected.length ? `rejected ${result.rejected.length}` : null,
    ].filter(Boolean).join(' · ');
    alert(msg + '. Remaining standard costs become configuration-confirmed where schedules are complete.');
  }

  function skipCurrent() {
    if (!current) return;
    setSkipped((s) => new Set([...s, current.id]));
  }

  function onKeyNav(e) {
    if (e.key === 'ArrowRight' || e.key === 'j') {
      e.preventDefault();
      setCursor((i) => Math.min(visible.length - 1, i + 1));
    } else if (e.key === 'ArrowLeft' || e.key === 'k') {
      e.preventDefault();
      setCursor((i) => Math.max(0, i - 1));
    } else if (e.key === 's') {
      e.preventDefault();
      skipCurrent();
    }
  }

  return (
    <article tabIndex={0} onKeyDown={onKeyNav}>
      <h2>Garage completion</h2>
      <p className="muted">
        Prioritized review by actionable category. Catalog identity matches are not treated as usable current-stat coverage.
        Confirmed observations are never overwritten by calculated candidates. Stock installed-part confirmation is a separate explicit action.
      </p>
      <div className="kpis">
        <article><small>Unlocked</small><h2>{plan.summary.unlocked}</h2></article>
        <article><small>Complete current</small><h2>{plan.summary.completeCurrentPerformance}</h2></article>
        <article><small>Partial current</small><h2>{plan.summary.partialCurrentPerformance}</h2></article>
        <article><small>Needing review</small><h2>{plan.summary.needingReview}</h2></article>
        <article><small>Stock parts eligible</small><h2>{stockPlan.eligible.length}</h2></article>
        <article><small>Stock parts confirmed</small><h2>{stockPlan.alreadyConfirmed}</h2></article>
        <article><small>Gold-max eligible</small><h2>{goldPlan.eligible.length}</h2></article>
        <article><small>Gold-max confirmed</small><h2>{goldPlan.alreadyConfirmed}</h2></article>
      </div>
      <div className="scroll">
        <table>
          <thead><tr><th>Category</th><th>Count</th></tr></thead>
          <tbody>
            {REVIEW_CATEGORIES.map((c) => (
              <tr key={c}>
                <td><button type="button" onClick={() => { setCategoryFilter(c); setCursor(0); }}>{LABELS[c]}</button></td>
                <td>{plan.counts[c]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="toolbar">
        <input aria-label="Search completion" placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); setCursor(0); }} />
        <select aria-label="Completion category" value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value); setCursor(0); }}>
          <option value="all">Actionable (hide complete)</option>
          {REVIEW_CATEGORIES.map((c) => <option key={c} value={c}>{LABELS[c]}</option>)}
        </select>
        <button type="button" onClick={() => onOnboarding?.()}>Open onboarding / OCR</button>
        <button type="button" onClick={confirmReadyBatch}>Batch save ready candidates</button>
      </div>

      {categoryFilter === 'stock_profile_confirmation' && (
        <section>
          <h3>Stock installed-configuration confirmation</h3>
          <p className="muted">
            Explicitly confirm stock (all standard stages/parts = 0). Tracker [Stock Upg] labels may appear in the queue hint
            but do not authorize confirmation. Does not promote performance to verified current.
            Correction: edit Parts manually or re-confirm after clearing conflicting counts.
          </p>
          <div className="toolbar">
            <div className="tabs">
              {['All', 'D', 'C', 'B', 'A', 'S', 'Unknown'].map((c) => (
                <button key={c} type="button" className={stockClass === c ? 'active' : ''} onClick={() => setStockClass(c)}>{c}</button>
              ))}
            </div>
            <button type="button" onClick={selectEligibleStock}>Select eligible shown ({stockEligibleVisible.length})</button>
            <button type="button" onClick={() => setStockSelection(new Set())}>Clear selection</button>
            <button type="button" className="primary" disabled={!stockSelection.size} onClick={confirmStockBatch}>
              Confirm stock parts ({[...stockSelection].filter((id) => stockEligibleVisible.some((r) => r.id === id)).length})
            </button>
          </div>
          <p className="muted">
            Preview selection: {[...stockSelection].filter((id) => stockEligibleVisible.some((r) => r.id === id)).slice(0, 8)
              .map((id) => stockPlan.rows.find((r) => r.id === id)?.name || id).join(', ') || 'none'}
            {[...stockSelection].length > 8 ? ' …' : ''}
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Vehicle</th>
                  <th>Class</th>
                  <th>Owned</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {stockVisible.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select stock ${r.name}`}
                        disabled={!r.eligible}
                        checked={stockSelection.has(r.id)}
                        onChange={() => toggleStock(r.id)}
                      />
                    </td>
                    <td>{r.name}</td>
                    <td>{r.class || '—'}</td>
                    <td>{r.ownedStars}★</td>
                    <td>{r.alreadyConfirmed ? 'already confirmed' : r.eligible ? 'eligible' : (r.reasons || []).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {categoryFilter === 'gold_max_configuration_confirmation' && (
        <section>
          <h3>Gold-max installed-configuration confirmation</h3>
          <p className="muted">
            Explicitly confirm that all applicable standard stages and import parts are installed at gold-max / standard-max.
            Reference compatibility, MAXED labels, and equal owned/upgrade/maximum stars do not authorize confirmation.
            CLK GTR remains deferred from bulk until evidence review. Does not promote performance to verified current.
          </p>
          <div className="toolbar">
            <div className="tabs">
              {['All', 'D', 'C', 'B', 'A', 'S', 'Unknown'].map((c) => (
                <button key={c} type="button" className={goldClass === c ? 'active' : ''} onClick={() => setGoldClass(c)}>{c}</button>
              ))}
            </div>
            <button type="button" onClick={selectEligibleGold}>Select eligible shown ({goldEligibleVisible.length})</button>
            <button type="button" onClick={() => setGoldSelection(new Set())}>Clear selection</button>
            <button type="button" className="primary" disabled={!goldSelection.size} onClick={confirmGoldBatch}>
              Confirm gold-max parts ({[...goldSelection].filter((id) => goldEligibleVisible.some((r) => r.id === id)).length})
            </button>
          </div>
          <p className="muted">
            Preview selection: {[...goldSelection].filter((id) => goldEligibleVisible.some((r) => r.id === id)).slice(0, 8)
              .map((id) => goldPlan.rows.find((r) => r.id === id)?.name || id).join(', ') || 'none'}
            {[...goldSelection].length > 8 ? ' …' : ''}
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Vehicle</th>
                  <th>Class</th>
                  <th>Owned / max</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {goldVisible.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select gold-max ${r.name}`}
                        disabled={!r.eligible}
                        checked={goldSelection.has(r.id)}
                        onChange={() => toggleGold(r.id)}
                      />
                    </td>
                    <td>{r.name}</td>
                    <td>{r.class || '—'}</td>
                    <td>{r.ownedStars}★ / {r.maxStars ?? '?'}</td>
                    <td>{r.alreadyConfirmed ? 'already confirmed' : r.eligible ? 'eligible' : (r.reasons || []).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="muted">{visible.length} queued · position {visible.length ? cursor + 1 : 0}</p>
      {current ? (
        <section>
          <h3>{current.name}</h3>
          <p>
            Category: {LABELS[current.category]} · owned {current.ownedStars}★ · profile {current.profile}
            · status {current.status} · revision {current.revision}
          </p>
          <p className="muted">Blockers: {(current.blockers || []).join('; ') || 'none'}</p>
          <div className="kpis">
            {metrics.map(([k, l, d]) => (
              <article key={k}>
                <small>{l}</small>
                <h2>{current.stats?.[k] == null ? '—' : Number(current.stats[k]).toFixed(d)}</h2>
                <small className="muted">{current.fieldStatus?.[k] || 'unknown'}</small>
              </article>
            ))}
          </div>
          <div className="toolbar">
            <button
              type="button"
              className="primary"
              disabled={!current.stats || Object.values(current.stats).every((v) => v == null)}
              onClick={() => confirmRow(current)}
            >
              Save candidate &amp; next
            </button>
            <button type="button" onClick={skipCurrent}>Skip</button>
            <button type="button" onClick={() => { onManual?.(current); }}>Manual stats</button>
            <button type="button" disabled={cursor <= 0} onClick={() => setCursor((i) => Math.max(0, i - 1))}>Previous</button>
            <button type="button" disabled={cursor >= visible.length - 1} onClick={() => setCursor((i) => Math.min(visible.length - 1, i + 1))}>Next</button>
          </div>
          {current.category === 'eip_configuration_review' && (
            <details>
              <summary>Optional EIP evidence (private)</summary>
              <p className="muted">
                Before/after single-slot observations stay private unless separately authorized.
                Derived averages are never auto-validated.
              </p>
              <pre className="muted">{JSON.stringify(buildPrivateEffectEvidenceProposal({
                shareConsent: false,
                carId: current.id,
                gameVersion: 'unknown',
                attribute: 'nitro',
                profile: current.profile,
                missingBefore: 1,
              }), null, 2)}</pre>
            </details>
          )}
        </section>
      ) : (
        <p className="muted">No vehicles in this queue. Clear filters or open already-complete.</p>
      )}
    </article>
  );
}
