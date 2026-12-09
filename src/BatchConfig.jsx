import React, {useState} from 'react';
import {planBatch} from './batch-config.js';

export function BatchConfig({
  cars,
  catalog,
  catalogPolicy = 'merged_strict',
  catalogPolicyOptions = null,
  onCatalogPolicy,
  onApply,
}) {
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState([]);
  const rows = planBatch(cars, catalog);
  const ready = rows.filter((r) => !r.reason);
  const visible = rows.filter((r) => r.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <article>
      <h2>Batch reference candidates</h2>
      <p>
        {ready.length} of {rows.length} ready for review under <code>{catalogPolicy}</code>. Imported profiles are hints; applying candidates never verifies actual stats.
        Manual-rank vehicles may receive performance-only candidates — calculated rank is never substituted for the imported rank.
        Missing reference fields and unresolved identities remain visible. Default persisted catalog remains strict merged.
      </p>
      {onCatalogPolicy && catalogPolicyOptions && (
        <label>
          Calculation catalog{' '}
          <select
            aria-label="Batch catalog policy"
            value={catalogPolicy}
            onChange={(e) => onCatalogPolicy(e.target.value)}
          >
            {catalogPolicyOptions.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <input aria-label="Filter batch vehicles" placeholder="Search vehicles" value={query} onChange={(e) => setQuery(e.target.value)} />
      <button onClick={() => setSelection(visible.filter((r) => !r.reason).map((r) => r.id))}>Select eligible shown</button>
      <button onClick={() => setSelection([])}>Clear</button>
      <button className="primary" disabled={!selection.length} onClick={() => onApply(selection)}>Save selected candidates</button>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Select</th>
              <th>Vehicle</th>
              <th>Profile</th>
              <th>Rank candidate</th>
              <th>Field status</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={'Select ' + r.name}
                    disabled={!!r.reason}
                    checked={!r.reason && selection.includes(r.id)}
                    onChange={(e) => setSelection((s) => (e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id)))}
                  />
                </td>
                <td>{r.name}</td>
                <td>{r.profile === 0 ? 'Stock' : r.profile + '★'}</td>
                <td>
                  {r.result.rankReview
                    ? `manual ${r.result.rankReview.manualRank} · calc ${r.result.rankReview.calculatedRank ?? '—'} (not applied)`
                    : (r.result.stats.rank ?? '—')}
                </td>
                <td>{r.result.fieldStatus ? Object.entries(r.result.fieldStatus).filter(([, v]) => v === 'unknown' || v === 'manual_rank_preserved').map(([k, v]) => `${k}:${v}`).join(', ') || 'resolved' : '—'}</td>
                <td>{r.reason ?? (r.performanceOnly ? 'Ready · performance only' : 'Ready for review')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
