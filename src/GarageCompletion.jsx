import React, {useEffect, useMemo, useState} from 'react';
import {
  REVIEW_CATEGORIES,
  planGarageCompletion,
  candidateFromCompletionRow,
  planStockConfigurationConfirmations,
  planGoldMaxConfigurationConfirmations,
  planNoEipConfigurationConfirmations,
  planSelectedProfileConfirmations,
  planManualConfigurationAssistances,
  planOperatorReconfirmations,
} from './garage-completion.js';
import {applyAcquisitionCandidates} from './acquisition-reconcile.js';
import {buildPrivateEffectEvidenceProposal} from './acquisition-review.js';
import {confirmStockConfigurations} from './stock-config.js';
import {confirmGoldMaxConfigurations} from './gold-max-config.js';
import {confirmNoEipConfigurations} from './no-eip-config.js';
import {confirmSelectedProfiles} from './selected-profile-config.js';
import {confirmManualConfigurations} from './manual-config.js';
import {promoteAcceptanceToOperatorConfirmation, provenanceLabel} from './confirmation-provenance.js';
import {formatStat} from './asphalt-format.js';
import {metrics} from './model.js';
import {EvoReconciliationPanel} from './EvoReconciliationPanel.jsx';

const EIP_METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

const LABELS = {
  stock_profile_confirmation: '1. Stock-profile confirmation',
  gold_max_configuration_confirmation: '2. Gold-max installed-configuration confirmation',
  no_eip_configuration_confirmation: '3. No-EIP installed-configuration confirmation',
  selected_profile_configuration_confirmation: '4. Selected upgrade-profile confirmation',
  manual_configuration_assistance: '5. Manual configuration assistance',
  operator_reconfirmation: '6. Operator reconfirmation (acceptance tooling)',
  standard_upgrade_confirmation: '7. Standard upgrade-profile confirmation',
  eip_configuration_review: '8. EIP configuration review',
  missing_performance_fields: '9. Missing performance fields',
  screenshot_or_manual_needed: '10. Screenshot / manual observation needed',
  evo_configuration_review: '11. EVO / overclock review',
  identity_resolution: '12. Identity resolution',
  reference_conflicts: '13. Reference conflicts',
  already_complete: '14. Already complete',
};

export function GarageCompletion({
  state,
  cars,
  catalog,
  onApply,
  onManual,
  onOnboarding,
  onReviewEvo = null,
  initialCategory = 'all',
  onInitialCategoryConsumed = null,
}) {
  const [categoryFilter, setCategoryFilter] = useState(() => (REVIEW_CATEGORIES.includes(initialCategory) ? initialCategory : 'all'));
  useEffect(() => {
    if (initialCategory !== 'all') onInitialCategoryConsumed?.();
  }, [initialCategory, onInitialCategoryConsumed]);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [skipped, setSkipped] = useState(() => new Set());
  const [stockClass, setStockClass] = useState('All');
  const [stockSelection, setStockSelection] = useState(() => new Set());
  const [goldClass, setGoldClass] = useState('All');
  const [goldSelection, setGoldSelection] = useState(() => new Set());
  const [noEipClass, setNoEipClass] = useState('All');
  const [noEipSelection, setNoEipSelection] = useState(() => new Set());
  const [profileClass, setProfileClass] = useState('All');
  const [profileSelection, setProfileSelection] = useState(() => new Set());
  const [profileEipDefault, setProfileEipDefault] = useState('suggested');
  const [manualClass, setManualClass] = useState('All');
  const [manualFocusId, setManualFocusId] = useState('');
  const [manualEipDraft, setManualEipDraft] = useState(() => Object.fromEntries(EIP_METRICS.map((m) => [m, ''])));
  const [zeroEipSelection, setZeroEipSelection] = useState(() => new Set());
  const [reconfirmSelection, setReconfirmSelection] = useState(() => new Set());
  const plan = useMemo(() => planGarageCompletion(cars, catalog), [cars, catalog]);
  const stockPlan = useMemo(() => planStockConfigurationConfirmations(cars, catalog), [cars, catalog]);
  const goldPlan = useMemo(() => planGoldMaxConfigurationConfirmations(cars, catalog), [cars, catalog]);
  const noEipPlan = useMemo(() => planNoEipConfigurationConfirmations(cars, catalog), [cars, catalog]);
  const profilePlan = useMemo(() => planSelectedProfileConfirmations(cars, catalog), [cars, catalog]);
  const manualPlan = useMemo(() => planManualConfigurationAssistances(cars, catalog), [cars, catalog]);
  const reconfirmPlan = useMemo(() => planOperatorReconfirmations(cars), [cars]);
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

  const noEipVisible = noEipPlan.rows.filter((r) => {
    if (noEipClass !== 'All' && (r.class || 'Unknown') !== noEipClass) return false;
    if (query && !(`${r.name} ${r.id}`.toLowerCase().includes(query.toLowerCase()))) return false;
    return r.eligible || r.alreadyConfirmed;
  });
  const noEipEligibleVisible = noEipVisible.filter((r) => r.eligible);
  const profileVisible = profilePlan.rows.filter((r) => {
    if (profileClass !== 'All' && (r.class || 'Unknown') !== profileClass) return false;
    if (query && !(`${r.name} ${r.id}`.toLowerCase().includes(query.toLowerCase()))) return false;
    return r.eligible || r.alreadyConfirmed;
  });
  const profileEligibleVisible = profileVisible.filter((r) => r.eligible);
  const manualVisible = manualPlan.rows.filter((r) => {
    if (manualClass !== 'All' && (r.class || 'Unknown') !== manualClass) return false;
    if (query && !(`${r.name} ${r.id}`.toLowerCase().includes(query.toLowerCase()))) return false;
    return r.eligible || r.alreadyConfirmed || r.deferredStandard;
  });
  const zeroEipEligibleVisible = manualVisible.filter((r) => r.eligible && !r.eipRequired);
  const manualFocus = manualPlan.rows.find((r) => r.id === manualFocusId) || null;
  const reconfirmVisible = reconfirmPlan.rows.filter((r) => {
    if (query && !(`${r.name} ${r.id}`.toLowerCase().includes(query.toLowerCase()))) return false;
    return true;
  });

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

  function toggleNoEip(id) {
    setNoEipSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectEligibleNoEip() {
    setNoEipSelection(new Set(noEipEligibleVisible.map((r) => r.id)));
  }

  function confirmNoEipBatch() {
    const ids = [...noEipSelection].filter((id) => noEipEligibleVisible.some((r) => r.id === id));
    if (!ids.length) {
      alert('Select one or more eligible No-EIP vehicles first');
      return;
    }
    const preview = ids.slice(0, 12).map((id) => noEipPlan.rows.find((r) => r.id === id)?.name || id).join(', ');
    const more = ids.length > 12 ? ` … (+${ids.length - 12} more)` : '';
    if (!confirm(
      `Confirm No-EIP installed configuration for ${ids.length} vehicle(s)?\n\n`
      + 'You confirm: all applicable regular stages are installed; all required common and rare parts are installed; '
      + 'no applicable epic import parts are installed. The No-EIP flag alone does not authorize this.\n\n'
      + preview + more,
    )) return;
    const result = confirmNoEipConfigurations(state, ids, catalog);
    onApply(result.state);
    setNoEipSelection(new Set());
    const msg = [
      `Confirmed ${result.confirmed.length}`,
      result.idempotent.length ? `idempotent ${result.idempotent.length}` : null,
      result.rejected.length ? `rejected ${result.rejected.length}` : null,
    ].filter(Boolean).join(' · ');
    alert(msg + '. Remaining EIP costs stay nonzero when applicable epic slots exist.');
  }

  function toggleProfile(id) {
    setProfileSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectEligibleProfile() {
    setProfileSelection(new Set(profileEligibleVisible.map((r) => r.id)));
  }

  function resolveEipState(row) {
    if (profileEipDefault === 'suggested') return row.suggestedEipState || 'unknown';
    return profileEipDefault;
  }

  function confirmProfileBatch() {
    const rows = profileEligibleVisible.filter((r) => profileSelection.has(r.id));
    if (!rows.length) {
      alert('Select one or more eligible selected-profile vehicles first');
      return;
    }
    const preview = rows.slice(0, 10).map((r) => `${r.name} (profile ${r.profile}, EIP ${resolveEipState(r)})`).join(', ');
    const more = rows.length > 10 ? ` … (+${rows.length - 10} more)` : '';
    if (!confirm(
      `Confirm selected upgrade-profile configuration for ${rows.length} vehicle(s)?\n\n`
      + 'You confirm installed stages/common/rare through the selected profile and the chosen EIP state. '
      + 'Owned stars alone do not authorize this. Unknown EIP does not grant complete remaining-cost coverage.\n\n'
      + preview + more,
    )) return;
    const selections = rows.map((r) => ({id: r.id, eipState: resolveEipState(r), profile: r.profile}));
    const result = confirmSelectedProfiles(state, selections, catalog);
    onApply(result.state);
    setProfileSelection(new Set());
    alert([
      `Confirmed ${result.confirmed.length}`,
      result.idempotent.length ? `idempotent ${result.idempotent.length}` : null,
      result.rejected.length ? `rejected ${result.rejected.length}` : null,
    ].filter(Boolean).join(' · '));
  }

  function selectManualFocus(id) {
    setManualFocusId(id);
    const row = manualPlan.rows.find((r) => r.id === id);
    const next = {};
    for (const m of EIP_METRICS) {
      const applicable = row?.applicableEipByMetric?.[m] || 0;
      next[m] = applicable === 0 ? '0' : '';
    }
    setManualEipDraft(next);
  }

  function confirmManualFocus() {
    if (!manualFocus?.eligible) {
      alert('Select an eligible manual-configuration vehicle first');
      return;
    }
    const eipCounts = {};
    if (manualFocus.eipRequired) {
      for (const m of EIP_METRICS) {
        const applicable = manualFocus.applicableEipByMetric?.[m] || 0;
        if (applicable === 0) {
          eipCounts[m] = 0;
          continue;
        }
        const raw = manualEipDraft[m];
        if (raw === '' || raw == null) eipCounts[m] = null;
        else {
          const n = Number(raw);
          if (!Number.isInteger(n) || n < 0 || n > applicable) {
            alert(`${m}: enter an integer 0..${applicable}, or leave blank for unknown`);
            return;
          }
          eipCounts[m] = n;
        }
      }
    }
    if (!confirm(
      `Confirm manual installed configuration for ${manualFocus.name}?\n\n`
      + `Imported manual rank ${manualFocus.manualRank ?? '—'} is preserved unchanged. `
      + 'Rank residuals are diagnostic only and do not invent EIP effects. '
      + 'Regular stages/common/rare use the selected profile unless you edit Parts for custom stages.\n\n'
      + (manualFocus.deferredStandard
        ? 'Deferred standard: installed parts may be confirmed without resolving performance-reference conflicts.\n\n'
        : ''),
    )) return;
    const selection = {id: manualFocus.id, profile: manualFocus.profile};
    if (manualFocus.eipRequired) selection.eipCounts = eipCounts;
    const result = confirmManualConfigurations(state, [selection], catalog);
    onApply(result.state);
    alert([
      `Confirmed ${result.confirmed.length}`,
      result.idempotent.length ? `idempotent ${result.idempotent.length}` : null,
      result.rejected.length ? `rejected ${result.rejected.length}: ${(result.rejected[0]?.reasons || []).join(',')}` : null,
    ].filter(Boolean).join(' · '));
  }

  function confirmZeroEipManualBatch() {
    const ids = [...zeroEipSelection].filter((id) => zeroEipEligibleVisible.some((r) => r.id === id));
    if (!ids.length) {
      alert('Select one or more zero-EIP manual-rank vehicles first');
      return;
    }
    if (!confirm(
      `Confirm profile stages/common/rare for ${ids.length} zero-EIP-slot manual-rank vehicle(s)?\n\n`
      + 'Epic slots are not applicable. Rank residuals stay diagnostic only.',
    )) return;
    const result = confirmManualConfigurations(
      state,
      ids.map((id) => ({id, profile: manualPlan.rows.find((r) => r.id === id)?.profile})),
      catalog,
    );
    onApply(result.state);
    setZeroEipSelection(new Set());
    alert(`Confirmed ${result.confirmed.length}` + (result.rejected.length ? ` · rejected ${result.rejected.length}` : ''));
  }

  function toggleReconfirm(id) {
    setReconfirmSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllReconfirm() {
    setReconfirmSelection(new Set(reconfirmVisible.map((r) => r.id)));
  }

  function promoteReconfirmBatch() {
    const ids = [...reconfirmSelection].filter((id) => reconfirmVisible.some((r) => r.id === id));
    if (!ids.length) {
      alert('Select acceptance-tooling configurations to reconfirm');
      return;
    }
    if (!confirm(
      `Promote ${ids.length} acceptance-tooling confirmation(s) to operator confirmation?\n\n`
      + 'Installed parts stay unchanged. This does not re-verify in-game performance and is not a silent relabel.',
    )) return;
    const result = promoteAcceptanceToOperatorConfirmation(state, ids);
    onApply(result.state);
    setReconfirmSelection(new Set());
    alert(`Promoted ${result.promoted.length}` + (result.rejected.length ? ` · rejected ${result.rejected.length}` : ''));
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
        <article><small>No-EIP eligible</small><h2>{noEipPlan.eligible.length}</h2></article>
        <article><small>Selected-profile eligible</small><h2>{profilePlan.eligible.length}</h2></article>
        <article><small>Manual config eligible</small><h2>{manualPlan.eligible.length}</h2></article>
        <article><small>Awaiting operator reconfirm</small><h2>{reconfirmPlan.eligible.length}</h2></article>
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
            Provenance labels distinguish acceptance tooling from operator confirmation — do not authorize confirmation from tooling alone.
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

      {categoryFilter === 'no_eip_configuration_confirmation' && (
        <section>
          <h3>No-EIP installed-configuration confirmation</h3>
          <p className="muted">
            Explicitly confirm max applicable stages plus common/rare parts, with epic installed at zero.
            Applicable EIP slots may still exist — zero installed is not the same as zero applicable.
            The No-EIP flag and tracker endpoints do not authorize confirmation. C7.R is deferred from bulk.
          </p>
          <div className="toolbar">
            <div className="tabs">
              {['All', 'D', 'C', 'B', 'A', 'S', 'Unknown'].map((c) => (
                <button key={c} type="button" className={noEipClass === c ? 'active' : ''} onClick={() => setNoEipClass(c)}>{c}</button>
              ))}
            </div>
            <button type="button" onClick={selectEligibleNoEip}>Select eligible shown ({noEipEligibleVisible.length})</button>
            <button type="button" onClick={() => setNoEipSelection(new Set())}>Clear selection</button>
            <button type="button" className="primary" disabled={!noEipSelection.size} onClick={confirmNoEipBatch}>
              Confirm No-EIP parts ({[...noEipSelection].filter((id) => noEipEligibleVisible.some((r) => r.id === id)).length})
            </button>
          </div>
          <p className="muted">
            Preview selection: {[...noEipSelection].filter((id) => noEipEligibleVisible.some((r) => r.id === id)).slice(0, 8)
              .map((id) => noEipPlan.rows.find((r) => r.id === id)?.name || id).join(', ') || 'none'}
            {[...noEipSelection].length > 8 ? ' …' : ''}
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
                {noEipVisible.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select No-EIP ${r.name}`}
                        disabled={!r.eligible}
                        checked={noEipSelection.has(r.id)}
                        onChange={() => toggleNoEip(r.id)}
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

      {categoryFilter === 'selected_profile_configuration_confirmation' && (
        <section>
          <h3>Selected upgrade-profile confirmation</h3>
          <p className="muted">
            Confirm installed stages and common/rare parts through the imported upgrade profile.
            Owned stars alone do not authorize confirmation. Choose EIP state: all installed, none installed, or unknown.
            Unknown EIP does not authorize complete remaining-cost coverage.
            Distinguishes owned stars, selected profile, max stars, and within-profile vs future-to-max costs.
          </p>
          <div className="toolbar">
            <div className="tabs">
              {['All', 'D', 'C', 'B', 'A', 'S', 'Unknown'].map((c) => (
                <button key={c} type="button" className={profileClass === c ? 'active' : ''} onClick={() => setProfileClass(c)}>{c}</button>
              ))}
            </div>
            <label>
              EIP default
              <select aria-label="Selected profile EIP default" value={profileEipDefault} onChange={(e) => setProfileEipDefault(e.target.value)}>
                <option value="suggested">Suggested (none if zero applicable)</option>
                <option value="none_installed">None installed</option>
                <option value="all_installed">All installed</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>
            <button type="button" onClick={selectEligibleProfile}>Select eligible shown ({profileEligibleVisible.length})</button>
            <button type="button" onClick={() => setProfileSelection(new Set())}>Clear selection</button>
            <button type="button" className="primary" disabled={!profileSelection.size} onClick={confirmProfileBatch}>
              Confirm selected profiles ({[...profileSelection].filter((id) => profileEligibleVisible.some((r) => r.id === id)).length})
            </button>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Vehicle</th>
                  <th>Class</th>
                  <th>Owned / profile / max</th>
                  <th>Applicable EIP</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {profileVisible.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select profile ${r.name}`}
                        disabled={!r.eligible}
                        checked={profileSelection.has(r.id)}
                        onChange={() => toggleProfile(r.id)}
                      />
                    </td>
                    <td>{r.name}</td>
                    <td>{r.class || '—'}</td>
                    <td>{r.ownedStars}★ / {r.profile} / {r.maxStars ?? '?'}</td>
                    <td>{r.applicableEipSlots ?? '—'}</td>
                    <td>{r.alreadyConfirmed ? 'already confirmed' : r.eligible ? `eligible · EIP ${resolveEipState(r)}` : (r.reasons || []).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {categoryFilter === 'manual_configuration_assistance' && (
        <section>
          <h3>Manual configuration assistance</h3>
          <p className="muted">
            For manual-rank vehicles and deferred CLK GTR / C7.R: confirm regular stages and common/rare through the selected
            profile, then enter per-attribute EIP counts when applicable. Rank residuals are diagnostic only — do not derive
            EIP counts from them. Unknown EIP blocks complete remaining-cost. Custom stage layouts use the Parts editor
            (`custom_parts`). Performance conflicts are not marked resolved by completing installed parts.
          </p>
          <div className="toolbar">
            <div className="tabs">
              {['All', 'D', 'C', 'B', 'A', 'S', 'Unknown'].map((c) => (
                <button key={c} type="button" className={manualClass === c ? 'active' : ''} onClick={() => setManualClass(c)}>{c}</button>
              ))}
            </div>
            <button type="button" onClick={() => setZeroEipSelection(new Set(zeroEipEligibleVisible.map((r) => r.id)))}>
              Select zero-EIP eligible ({zeroEipEligibleVisible.length})
            </button>
            <button type="button" onClick={() => setZeroEipSelection(new Set())}>Clear zero-EIP selection</button>
            <button type="button" className="primary" disabled={!zeroEipSelection.size} onClick={confirmZeroEipManualBatch}>
              Confirm zero-EIP manual configs ({[...zeroEipSelection].filter((id) => zeroEipEligibleVisible.some((r) => r.id === id)).length})
            </button>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Focus</th>
                  <th>Zero-EIP</th>
                  <th>Vehicle</th>
                  <th>Manual rank</th>
                  <th>Owned / profile / max</th>
                  <th>EIP slots</th>
                  <th>Residual (profile)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {manualVisible.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button type="button" aria-label={`Focus manual ${r.name}`} onClick={() => selectManualFocus(r.id)}>
                        {manualFocusId === r.id ? 'Focused' : 'Focus'}
                      </button>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select zero-EIP ${r.name}`}
                        disabled={!r.eligible || r.eipRequired}
                        checked={zeroEipSelection.has(r.id)}
                        onChange={() => setZeroEipSelection((prev) => {
                          const next = new Set(prev);
                          if (next.has(r.id)) next.delete(r.id);
                          else next.add(r.id);
                          return next;
                        })}
                      />
                    </td>
                    <td>{r.name}{r.deferredStandard ? ' (deferred)' : ''}</td>
                    <td>{r.manualRank ?? '—'}</td>
                    <td>{r.ownedStars}★ / {r.profile} / {r.maxStars ?? '?'}</td>
                    <td>{r.applicableEipSlots ?? '—'}</td>
                    <td>{r.residuals?.profile_upg ?? '—'}</td>
                    <td>{r.alreadyConfirmed ? 'already confirmed' : r.eligible ? 'eligible' : (r.reasons || []).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {manualFocus && (
            <article>
              <h4>{manualFocus.name}</h4>
              <p className="muted">
                Source profile {manualFocus.profile}. Applicable EIP by attribute:{' '}
                {EIP_METRICS.map((m) => `${m}=${manualFocus.applicableEipByMetric?.[m] ?? 0}`).join(', ')}.
                Residuals (diagnostic): stock {manualFocus.residuals?.stock ?? '—'}, profile {manualFocus.residuals?.profile_upg ?? '—'},
                owned {manualFocus.residuals?.owned_star_endpoint ?? '—'}, no-EIP {manualFocus.residuals?.no_eip ?? '—'},
                gold-max {manualFocus.residuals?.gold_max ?? '—'}.
              </p>
              {manualFocus.eipRequired ? (
                <div className="toolbar">
                  {EIP_METRICS.map((m) => {
                    const max = manualFocus.applicableEipByMetric?.[m] || 0;
                    return (
                      <label key={m}>
                        {m} EIP (0..{max}; blank=unknown)
                        <input
                          aria-label={`${m} installed EIP count`}
                          type="number"
                          min="0"
                          max={max}
                          step="1"
                          disabled={max === 0}
                          value={manualEipDraft[m]}
                          onChange={(e) => setManualEipDraft((prev) => ({...prev, [m]: e.target.value}))}
                        />
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="muted">No applicable EIP slots at this profile — epic entry is not required.</p>
              )}
              <button type="button" className="primary" disabled={!manualFocus.eligible} onClick={confirmManualFocus}>
                Confirm manual configuration
              </button>
              <button type="button" onClick={() => onManual?.(manualFocus)}>Open Parts editor for custom stages</button>
            </article>
          )}
        </section>
      )}

      {categoryFilter === 'evo_configuration_review' && (
        <EvoReconciliationPanel state={state} cars={cars} catalog={catalog} onApply={onApply} onReviewEvo={onReviewEvo} />
      )}

      {categoryFilter === 'operator_reconfirmation' && (
        <section>
          <h3>Operator reconfirmation</h3>
          <p className="muted">
            Acceptance-tooling confirmations are not personal operator approval.
            Explicitly promote selected rows to operator provenance without re-entering installed parts.
            Do not silently relabel.
          </p>
          <div className="toolbar">
            <button type="button" onClick={selectAllReconfirm}>Select shown ({reconfirmVisible.length})</button>
            <button type="button" onClick={() => setReconfirmSelection(new Set())}>Clear selection</button>
            <button type="button" className="primary" disabled={!reconfirmSelection.size} onClick={promoteReconfirmBatch}>
              Promote to operator confirmation ({[...reconfirmSelection].filter((id) => reconfirmVisible.some((r) => r.id === id)).length})
            </button>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Vehicle</th>
                  <th>Class</th>
                  <th>Current provenance</th>
                </tr>
              </thead>
              <tbody>
                {reconfirmVisible.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select reconfirm ${r.name}`}
                        checked={reconfirmSelection.has(r.id)}
                        onChange={() => toggleReconfirm(r.id)}
                      />
                    </td>
                    <td>{r.name}</td>
                    <td>{r.class || '—'}</td>
                    <td>{provenanceLabel(r.provenanceKind)}</td>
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
            {metrics.map(([k, l]) => (
              <article key={k}>
                <small>{l}</small>
                <h2>{formatStat(k, current.stats?.[k], {unit: true}) ?? '—'}</h2>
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
