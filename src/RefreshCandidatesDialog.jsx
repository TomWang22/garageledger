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
  const [includeEstimates, setIncludeEstimates] = useState(false);
  const attach = useCallback((node) => {
    dialogRef.current = node;
    if (node && !node.open) node.showModal();
  }, []);
  const currentStamp = refreshPlanStamp(cars, catalog, catalogPolicy);
  const fresh = !!(plan && stamp === currentStamp);
  const summary = fresh ? summarizeRefreshPlan(plan) : null;
  const policyLabel = CATALOG_POLICY_LABELS[catalogPolicy] || catalogPolicy || 'selected catalog';

  function preview() {
    const next = planCandidateRefresh(cars, catalog || {}, {includeProfileEstimates: includeEstimates});
    setPlan(next);
    setStamp(refreshPlanStamp(cars, catalog, catalogPolicy));
  }

  function apply() {
    if (!fresh || !plan || !state) return;
    const ids = eligibleRefreshIds(plan);
    if (!ids.length) return;
    const allowed = confirmCandidateApply({workspaceId, count: ids.length, policyLabel});
    if (!allowed) return;
    const next = applyCandidateRefresh(state, {
      catalog: catalog || {},
      ids,
      includeProfileEstimates: includeEstimates,
    });
    if (onCommit?.(next)) {
      setPlan(null);
      setStamp('');
    }
  }

  function toggleEstimates(event) {
    // The preview describes one mode; changing the mode invalidates it so apply cannot mix modes.
    setIncludeEstimates(event.target.checked);
    setPlan(null);
    setStamp('');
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
        <label className="refresh-estimates">
          <input
            type="checkbox"
            checked={includeEstimates}
            onChange={toggleEstimates}
          />{' '}
          Also include Reference-Profile Estimates for unknown installs
        </label>
        <button type="button" onClick={preview}>Preview refresh</button>
        <button type="button" className="primary" onClick={apply} disabled={!fresh || !summary?.eligible}>
          Apply eligible
        </button>
      </div>
      {summary ? (
        <div className="refresh-summary" role="status">
          <span>Eligible {summary.eligible}</span>
          {includeEstimates ? <span>Profile estimates {summary.estimates}</span> : null}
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
        <p className="muted">
          Default refresh uses the installed-configuration path only: exact reference endpoints and supported
          installed calculations. Cars with an unknown installed configuration stay blocked. Preview shows eligible,
          blocked, and unchanged cars. Apply stays off until then.
        </p>
      )}
      <details className="refresh-help">
        <summary>How refresh works</summary>
        <p className="muted refresh-note">
          Preview uses {policyLabel} for every active car, including cars hidden by the class or search filter.
          The catalog policy is not switched on its own. Nothing is written until you apply.
          Default refresh writes only installed-path candidates (Exact Reference Endpoint or Installed-Configuration
          Calculation). Cars with unknown or empty parts stay blocked. Ticking the estimate option also writes
          Reference-Profile Estimates from each car&rsquo;s selected profile for those unknown installs; an estimate does
          not claim your installed parts. Every written candidate is stamped with its evidence class and stays
          Unverified; parts, captures, confirmations, and manual rank are never changed.
          {isPersonalWorkspaceId(workspaceId) ? ' Personal garages are never refreshed automatically.' : ''}
        </p>
      </details>
    </dialog>,
    document.body,
  );
}
