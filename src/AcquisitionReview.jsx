import React, {useState} from 'react';
import {
  applyConfirmedReviews,
  correctReviewItem,
  detectDuplicateReviews,
} from './acquisition-review.js';

export function AcquisitionReview({state, items: initialItems = [], onApply, onClear}) {
  const [items, setItems] = useState(initialItems);
  const dups = detectDuplicateReviews(items);
  function update(localId, patch) {
    setItems((rows) => rows.map((r) => (r.localId === localId ? correctReviewItem(r, patch) : r)));
  }
  function toggle(localId) {
    setItems((rows) => rows.map((r) => (r.localId === localId ? {...r, confirmed: !r.confirmed} : r)));
  }
  return (
    <article>
      <h2>Acquisition review</h2>
      <p className="muted">
        Confirm identities and fields before import. Tracker-displayed and published reference values do not become verified in-game observations.
        Confirmed observations are preserved when conflicting drafts arrive. Uncertain OCR fields stay editable until you confirm.
      </p>
      {dups.length > 0 && <p className="muted">Duplicate identities detected: {dups.map((d) => d.carId).join(', ')}</p>}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Confirm</th>
              <th>Vehicle</th>
              <th>Identity</th>
              <th>Stars</th>
              <th>Profile</th>
              <th>Rank</th>
              <th>Kind</th>
              <th>Issues</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r.localId}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={'Confirm ' + (r.name || r.localId)}
                    checked={!!r.confirmed}
                    onChange={() => toggle(r.localId)}
                  />
                </td>
                <td>
                  <input
                    value={r.name || ''}
                    aria-label={'Name ' + r.localId}
                    onChange={(e) => update(r.localId, {name: e.target.value})}
                  />
                </td>
                <td>
                  {r.identityResolved ? (r.identityMethod || 'resolved') : 'unresolved'}
                  {!r.identityResolved && r.suggestions?.[0] && (
                    <button onClick={() => update(r.localId, {carId: r.suggestions[0].canonicalId, name: r.suggestions[0].displayName})}>
                      Use {r.suggestions[0].displayName}
                    </button>
                  )}
                </td>
                <td>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={r.ownedStars ?? ''}
                    onChange={(e) => update(r.localId, {ownedStars: e.target.value === '' ? null : Number(e.target.value)})}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min="0"
                    max="6"
                    value={r.upgradeStars ?? ''}
                    onChange={(e) => update(r.localId, {upgradeStars: e.target.value === '' ? null : Number(e.target.value)})}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    value={r.stats?.rank ?? ''}
                    onChange={(e) => update(r.localId, {stats: {...r.stats, rank: e.target.value === '' ? null : Number(e.target.value)}})}
                  />
                </td>
                <td>{r.kind}</td>
                <td>{[...(r.ambiguities || []), ...(r.conflicts || [])].join(', ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        className="primary"
        disabled={!items.some((x) => x.confirmed)}
        onClick={() => {
          try {
            onApply(applyConfirmedReviews(state, items));
            onClear?.();
          } catch (e) {
            alert(e.message);
          }
        }}
      >
        Apply confirmed rows
      </button>
      <button onClick={() => onClear?.()}>Clear review</button>
    </article>
  );
}
