import React, {useState} from 'react';
import {Onboarding} from './Onboarding.jsx';
import {AcquisitionReview} from './AcquisitionReview.jsx';
import {Review, Sources} from './Workspaces.jsx';
import {ingest, empty} from './model.js';
import {attachCapture} from './display-capture.js';
import {evoReviewItems} from './evo-review.js';
import {evoReconciliationStepText} from './evo-reconciliation.js';

function EvoReview({cars, catalog, onReviewEvo, onOpenEvoReconciliation}) {
  const items = evoReviewItems(cars, catalog);
  return (
    <article className="evo-review" aria-label="EVO review">
      <h2>EVO review</h2>
      <p className="muted">
        Imported EVO flags and imported ranks are historical. They are never read as equipped EVO components or an EVO Tuned rank.
        Vehicles with a usable EVO reference are listed first. Record gold-max upgrades, provider, and components in
        My Garage → Completion → EVO reconciliation, or per vehicle in Custom Build.
      </p>
      {onOpenEvoReconciliation ? (
        <div className="toolbar">
          <button type="button" onClick={onOpenEvoReconciliation}>Open EVO reconciliation</button>
        </div>
      ) : null}
      {items.length ? (
        <div className="scroll">
          <table>
            <thead><tr><th>Car</th><th>Needs review</th><th>Next step</th><th>Action</th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.carId} data-car-id={item.carId}>
                  <td>{item.name}</td>
                  <td>
                    <ul className="evo-review-issues">
                      {item.issues.map((issue) => <li key={issue.kind} data-issue={issue.kind}>{issue.text}</li>)}
                    </ul>
                    {item.importedRankNote ? <small className="muted">{item.importedRankNote}</small> : null}
                  </td>
                  <td data-next-step={item.reconciliation.next ?? ''}>
                    {item.reconciliation.next ? evoReconciliationStepText(item.reconciliation.next) : '—'}
                  </td>
                  <td>
                    {item.mapped && onReviewEvo ? (
                      <button type="button" onClick={() => onReviewEvo(item.car)}>Review EVO in Custom Build</button>
                    ) : (
                      <span className="muted">No EVO reference loaded — nothing to map yet.</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-state">No unresolved EVO flags or catalog capability conflicts.</p>
      )}
    </article>
  );
}

export function ImportReview({
  state,
  cars,
  commit,
  setEdits,
  setNotice,
  setPending,
  pending,
  download,
  nav,
  setCls,
  setSearch,
  setTab,
  reviewItems,
  setReviewItems,
  catalog = state.catalog,
  onReviewEvo = null,
  onOpenEvoReconciliation = null,
}) {
  const [section, setSection] = useState('Acquire');
  const sections = ['Acquire', 'Review queue', 'EVO review', 'File import', 'Sources', 'History'];

  return (
    <article className="import-review">
      <p className="muted">
        A9Garage accounts are optional. JSON import, local OCR, catalog build and review share one workspace.
        Keep these separate: <strong>Import configuration</strong> (roster flags), <strong>Import performance</strong> (historical snapshot),
        and <strong>Catalog reference</strong> (ASEC/A9Garage endpoints — not personal live performance).
        A9Garage roster export does not include installed regular upgrades, individual EIP counts, or selected EVO components — those are never fabricated.
        Apply only after review; nothing here refreshes personal data on its own.
      </p>
      <div className="tabs" role="tablist">
        {sections.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={section === s}
            className={section === s ? 'active' : ''}
            onClick={() => setSection(s)}
          >
            {s}
          </button>
        ))}
      </div>

      {section === 'Acquire' && (
        <>
          <Onboarding
            state={state}
            catalog={state.catalog}
            onApply={(next) => { if (commit(next)) setEdits({}); }}
            onOpenReview={(items) => {
              setReviewItems(items);
              setSection('Review queue');
              setNotice('Review rows ready');
            }}
          />
          {reviewItems && (
            <AcquisitionReview
              state={state}
              items={reviewItems}
              onApply={(next) => {
                if (commit(next)) {
                  setEdits({});
                  setNotice('Confirmed acquisition rows applied');
                }
              }}
              onClear={() => setReviewItems(null)}
            />
          )}
        </>
      )}

      {section === 'Review queue' && (
        <Review
          cars={cars}
          onEdit={(c) => {
            nav('My Garage');
            setCls(c.class ?? 'Unknown');
            setSearch(c.raw.car);
            setTab('Bulk edit');
          }}
        />
      )}

      {section === 'EVO review' && (
        <EvoReview cars={cars} catalog={catalog} onReviewEvo={onReviewEvo} onOpenEvoReconciliation={onOpenEvoReconciliation} />
      )}

      {section === 'File import' && (
        <article>
          <h2>Import garage file</h2>
          <p className="muted">
            Import configuration from an A9Garage roster export (stars, locked, EVO/OC flags, imported rank).
            Import performance from a display capture or retained tracker snapshot (historical — refresh via Acquire / Review queue).
            Catalog reference data is built separately under Sources and is never treated as personal installed parts.
          </p>
          <p className="muted">A9Garage export, display capture, V2 snapshot or GarageLedger backup.</p>
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              try {
                const d = JSON.parse(await e.target.files[0].text());
                const capture = d.schema === 'garageledger-display-capture-1' ? attachCapture(state, d) : null;
                const next = capture ? capture.state : ingest(state, d);
                setPending(next);
                setNotice(
                  capture
                    ? `Preview: ${capture.accepted} parsed candidates, ${capture.rejected} rejected. No verified stats changed.`
                    : `Preview: ${next.cars.filter((c) => c.active).length} active cars. Review before applying.`,
                );
              } catch (err) {
                setPending(null);
                setNotice(err.message);
              }
            }}
          />
          {pending && (
            <button
              type="button"
              className="primary"
              onClick={() => {
                if (commit(pending)) {
                  setPending(null);
                  setEdits({});
                }
              }}
            >
              Apply import
            </button>
          )}
          <hr />
          <button type="button" onClick={() => download(state, 'garageledger-backup.json')}>Download complete backup</button>
          <button
            type="button"
            onClick={() => download({
              a9garage_export: 1,
              exported_at: new Date().toISOString(),
              cars: state.cars.filter((c) => c.active || c.raw.locked).map((c) => c.raw),
            }, 'a9garage-compatible.json')}
          >
            Download original-format fields
          </button>
        </article>
      )}

      {section === 'Sources' && <Sources catalog={state.catalog} cars={cars} />}

      {section === 'History' && (
        <article>
          <h2>Configuration history</h2>
          {cars.filter((c) => c.history.length).map((c) => (
            <details key={c.raw.carId}>
              <summary>{c.raw.car} · {c.history.length} observations</summary>
              {c.history.map((h, i) => <pre key={i}>{JSON.stringify(h, null, 2)}</pre>)}
            </details>
          ))}
          {!cars.some((c) => c.history.length) && (
            <p className="empty-state">No historical observations yet.</p>
          )}
        </article>
      )}
    </article>
  );
}
