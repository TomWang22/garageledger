import React, {useCallback, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {CATALOG_POLICY_LABELS} from './catalog-policy.js';
import {refreshPlanStamp} from './collection-page.js';
import {applyCandidateRefresh, eligibleRefreshIds, planCandidateRefresh, summarizeRefreshPlan} from './refresh-candidates.js';
import {confirmCandidateApply} from './shell-chrome.js';
import {isPersonalWorkspaceId} from './workspace-slot.js';

/**
 * Preview, then an explicit apply. Nothing here runs from an effect,
 * and personal-garage is not written unless confirm returns true.
 */
export function RefreshCandidatesDialog({
  cars = [],
  state,
  catalog,
  catalogPolicy,
  catalogPolicyOptions,
  onCatalogPolicy,
  workspaceId,
  onCommit,
  onClose,
}) {
  const dialogRef = useRef(null);
  const [plan, setPlan] = useState(null);
  const [stamp, setStamp] = useState('');
  const attach = useCallback((node) => {
    dialogRef.current = node;
    if (node && !node.open) node.showModal();
  }, []);
  const currentStamp = refreshPlanStamp(cars, catalog, catalogPolicy);
  const fresh = !!(plan && stamp === currentStamp);
  const summary = fresh ? summarizeRefreshPlan(plan) : null;
  const policyLabel = CATALOG_POLICY_LABELS[catalogPolicy] || catalogPolicy || 'selected catalog';

  function preview() {
    const next = planCandidateRefresh(cars, catalog || {});
    setPlan(next);
    setStamp(refreshPlanStamp(cars, catalog, catalogPolicy));
  }

  function apply() {
    if (!fresh || !plan || !state) return;
    const ids = eligibleRefreshIds(plan);
    if (!ids.length) return;
    const allowed = confirmCandidateApply({workspaceId, count: ids.length, policyLabel});
    if (!allowed) return;
    const next = applyCandidateRefresh(state, {catalog: catalog || {}, ids});
    if (onCommit?.(next)) {
      setPlan(null);
      setStamp('');
    }
  }

  function close() {
    dialogRef.current?.close();
  }

  return createPortal(
    <dialog
      ref={attach}
      className="modal refresh-dialog"
      aria-labelledby="refresh-candidates-title"
      onClose={() => onClose?.()}
    >
      <div className="refresh-dialog-head">
        <h2 id="refresh-candidates-title">Refresh calculated candidates</h2>
        <button type="button" onClick={close}>Close</button>
      </div>
      <div className="toolbar refresh-toolbar">
        {catalogPolicyOptions?.length ? (
          <label>
            Catalog{' '}
            <select
              aria-label="Collection catalog policy"
              value={catalogPolicy}
              onChange={(event) => onCatalogPolicy?.(event.target.value)}
            >
              {catalogPolicyOptions.map((option) => (
                <option key={option.value} value={option.value} disabled={!!option.disabled}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="muted">{policyLabel}</span>
        )}
        <button type="button" onClick={preview}>Preview refresh</button>
        <button type="button" className="primary" onClick={apply} disabled={!fresh || !summary?.eligible}>
          Apply eligible
        </button>
      </div>
      {summary ? (
        <div className="refresh-summary" role="status">
          <span>Eligible {summary.eligible}</span>
          <span>Blocked {summary.blocked}</span>
          <span>Unchanged {summary.unchanged}</span>
          {summary.reasons.length ? (
            <details>
              <summary>Blocked reasons</summary>
              <ul>
                {summary.reasons.map((item) => (
                  <li key={item.reason}>{item.reason}: {item.count}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : (
        <p className="muted">Preview shows eligible, blocked, and unchanged cars. Apply stays off until then.</p>
      )}
      <details className="refresh-help">
        <summary>How refresh works</summary>
        <p className="muted refresh-note">
          Preview uses {policyLabel} for every active car, including cars hidden by the class or search filter.
          The catalog policy is not switched on its own. Nothing is written until you apply.
          {isPersonalWorkspaceId(workspaceId) ? ' Personal garages are never refreshed automatically.' : ''}
        </p>
      </details>
    </dialog>,
    document.body,
  );
}
