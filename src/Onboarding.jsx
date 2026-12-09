import React, {useMemo, useState} from 'react';
import {
  CLASSES,
  PRESETS,
  applyCatalogSelections,
  catalogSelectionDraft,
  previewJsonImport,
  searchCatalog,
  suggestConfiguration,
} from './onboarding.js';
import {
  SCREENSHOT_CATEGORIES,
  applyManualVehicleFields,
  createScreenshotIntake,
  summarizeIntake,
} from './screenshot-intake.js';
import {extractFromScreenshot} from './screenshot-extract.js';
import {createOcrAdapter} from './ocr-adapter.js';
import {reviewFromScreenshotIntake} from './acquisition-review.js';

function JsonPath({state, onPreview, onApply, notice}) {
  const [preview, setPreview] = useState(null);
  return (
    <article>
      <h3>A. Import A9Garage JSON (optional)</h3>
      <p className="muted">
        Optional path. Core GarageLedger use does not require an A9Garage account.
        Reimports reconcile ownership without erasing confirmed observations.
      </p>
      <input
        type="file"
        accept=".json,application/json"
        aria-label="A9Garage JSON export"
        onChange={async (e) => {
          try {
            const doc = JSON.parse(await e.target.files[0].text());
            const p = previewJsonImport(state, doc);
            setPreview(p);
            onPreview?.(p);
          } catch (err) {
            setPreview(null);
            onPreview?.({error: err.message});
          }
        }}
      />
      {preview && !preview.error && (
        <>
          <p>
            Preview: {preview.active} active cars · verified observations intact: {String(preview.verifiedIntact)}
          </p>
          <button className="primary" onClick={() => onApply(preview.state)}>Apply JSON import</button>
        </>
      )}
      {preview?.error && <p className="muted">{preview.error}</p>}
      {notice && <p className="muted">{notice}</p>}
    </article>
  );
}

function ScreenshotPath({catalog, onReview}) {
  const [intake, setIntake] = useState(null);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [category, setCategory] = useState('a9garage_vehicle_card');
  const [speedUnit, setSpeedUnit] = useState('mph');
  const [progress, setProgress] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [vehicleIndex, setVehicleIndex] = useState(0);
  const [abortCtrl, setAbortCtrl] = useState(null);
  const summary = intake ? summarizeIntake(intake) : null;

  async function runExtract(selectedFile) {
    const f = selectedFile || file;
    if (!f) return;
    const ctrl = new AbortController();
    setAbortCtrl(ctrl);
    setBusy(true);
    setError('');
    setProgress({status: 'starting', progress: 0});
    try {
      const result = await extractFromScreenshot({
        image: f,
        fileMeta: {name: f.name, type: f.type, size: f.size},
        category,
        speedUnit,
        catalog,
        adapter: createOcrAdapter(),
        signal: ctrl.signal,
        onProgress: setProgress,
      });
      const next = {...result.intake, imagePreviewUrl: previewUrl};
      setIntake(next);
      setVehicleIndex(0);
      if (!result.ok) setError(result.error || 'Extraction incomplete — correct fields manually');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setAbortCtrl(null);
      setProgress(null);
    }
  }

  return (
    <article>
      <h3>B. Screenshot extraction</h3>
      <p className="muted">
        Local Tesseract OCR runs in this browser — images are not uploaded to external services.
        Supported automatic layout: A9Garage vehicle cards. Unsupported layouts fall back to manual correction.
        Tracker-displayed values never auto-verify as in-game observations. Owned stars are not inferred from unreliable OCR alone.
      </p>
      <label>
        Category{' '}
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Screenshot category">
          {SCREENSHOT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label>
        Speed unit{' '}
        <select value={speedUnit} onChange={(e) => setSpeedUnit(e.target.value)} aria-label="Screenshot OCR speed unit (source label)">
          <option value="mph">mph (preferred display)</option>
          <option value="km/h">km/h (source label only)</option>
        </select>
      </label>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Screenshot file"
        onChange={(e) => {
          const f = e.target.files[0];
          if (!f) return;
          try {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            const url = URL.createObjectURL(f);
            setFile(f);
            setPreviewUrl(url);
            setIntake(createScreenshotIntake({
              category,
              fileMeta: {name: f.name, type: f.type, size: f.size},
              speedUnit,
            }));
            setError('');
          } catch (err) {
            setIntake(null);
            setError(err.message);
          }
        }}
      />
      {previewUrl && (
        <p>
          <img src={previewUrl} alt="Screenshot preview" style={{maxWidth: '100%', maxHeight: 280, border: '1px solid #444'}} />
        </p>
      )}
      <div className="toolbar">
        <button className="primary" disabled={!file || busy} onClick={() => runExtract()}>
          {busy ? 'Extracting…' : 'Run local OCR'}
        </button>
        {busy && abortCtrl && <button onClick={() => abortCtrl.abort()}>Cancel</button>}
        <button
          disabled={!file}
          onClick={() => {
            setIntake(createScreenshotIntake({
              category,
              fileMeta: file ? {name: file.name, type: file.type, size: file.size} : {name: 'manual.png', type: 'image/png', size: 1},
              speedUnit,
            }));
            setError('Manual intake — enter fields below');
          }}
        >
          Manual only
        </button>
      </div>
      {progress && <p className="muted">OCR {progress.status}: {Math.round((progress.progress || 0) * 100)}%</p>}
      {error && <p className="muted">{error}</p>}
      {intake && (
        <>
          <p className="muted">
            File {intake.file.name} · status {intake.extraction.status} · engine {intake.extraction.ocr_engine || 'none'}
            · layout {intake.extraction.layout || 'n/a'} · uploaded {String(intake.extraction.uploaded === true)}
            {intake.extraction.elapsed_ms != null && <> · {intake.extraction.elapsed_ms} ms</>}
          </p>
          {intake.vehicles.length > 1 && (
            <label>
              Vehicle{' '}
              <select value={vehicleIndex} onChange={(e) => setVehicleIndex(Number(e.target.value))} aria-label="Extracted vehicle">
                {intake.vehicles.map((v, i) => (
                  <option key={i} value={i}>{v.displayName || ('Vehicle ' + (i + 1))}</option>
                ))}
              </select>
            </label>
          )}
          <ManualVehicleEditor intake={intake} index={vehicleIndex} onChange={setIntake} />
          {summary && (
            <p>
              Vehicles {summary.vehicleCount} · corrected {summary.corrected} · ambiguous {summary.ambiguous} · unknown fields {summary.unknownFields}
            </p>
          )}
          {intake.ocr?.text && (
            <details>
              <summary>Raw OCR text</summary>
              <pre className="muted" style={{whiteSpace: 'pre-wrap'}}>{intake.ocr.text}</pre>
            </details>
          )}
          <button
            className="primary"
            disabled={!intake.vehicles.length}
            onClick={() => onReview(reviewFromScreenshotIntake(intake, catalog))}
          >
            Send to review
          </button>
        </>
      )}
    </article>
  );
}

function ManualVehicleEditor({intake, index = 0, onChange}) {
  const v = intake.vehicles[index] || {};
  const uncertain = new Set(v.ambiguities || []);
  function patch(fields) {
    const base = intake.vehicles[index] ? intake : applyManualVehicleFields(intake, index, {});
    onChange(applyManualVehicleFields(base, index, fields));
  }
  function mark(label, key) {
    return uncertain.has(key) || uncertain.has(label) ? ' (uncertain)' : '';
  }
  return (
    <div>
      <h4>Editable candidate fields</h4>
      {v.observationKind && <p className="muted">Source kind: {v.observationKind}</p>}
      {v.catalogWarnings?.length > 0 && <p className="muted">Catalog warnings: {v.catalogWarnings.join('; ')}</p>}
      <label>Canonical ID{mark('identity', 'identity')} <input value={v.canonicalId || ''} onChange={(e) => patch({canonicalId: e.target.value || null, displayName: v.displayName || e.target.value})} /></label>
      <label>Display name{mark('displayName', 'displayName')} <input value={v.displayName || ''} onChange={(e) => patch({displayName: e.target.value || null})} /></label>
      <label>Owned stars{mark('ownedStars', 'ownedStars')} <input type="number" min="1" max="6" value={v.ownedStars ?? ''} onChange={(e) => patch({ownedStars: e.target.value === '' ? null : Number(e.target.value)})} /></label>
      <label>Upgrade profile <input type="number" min="0" max="6" value={v.upgradeStars ?? ''} onChange={(e) => patch({upgradeStars: e.target.value === '' ? null : Number(e.target.value)})} /></label>
      <label>Rank{mark('rank', 'rank')} <input type="number" value={v.rank ?? ''} onChange={(e) => patch({rank: e.target.value === '' ? null : Number(e.target.value)})} /></label>
      <label>Top speed mph{mark('top_speed', 'top_speed')} <input type="number" step="0.1" value={v.top_speed_mph ?? ''} onChange={(e) => patch({top_speed_mph: e.target.value === '' ? null : Number(e.target.value)})} /></label>
      <label>Acceleration{mark('acceleration', 'acceleration')} <input type="number" step="0.01" value={v.acceleration ?? ''} onChange={(e) => patch({acceleration: e.target.value === '' ? null : Number(e.target.value)})} /></label>
      <label>Handling{mark('handling', 'handling')} <input type="number" step="0.01" value={v.handling ?? ''} onChange={(e) => patch({handling: e.target.value === '' ? null : Number(e.target.value)})} /></label>
      <label>Nitro{mark('nitro', 'nitro')} <input type="number" step="0.01" value={v.nitro ?? ''} onChange={(e) => patch({nitro: e.target.value === '' ? null : Number(e.target.value)})} /></label>
      <label><input type="checkbox" checked={!!v.noEip} onChange={(e) => patch({noEip: e.target.checked})} /> No EIP flag</label>
      <label><input type="checkbox" checked={!!v.evo} onChange={(e) => patch({evo: e.target.checked})} /> EVO</label>
      <label><input type="checkbox" checked={!!v.overclock} onChange={(e) => patch({overclock: e.target.checked})} /> Overclock</label>
    </div>
  );
}

function CatalogPath({state, catalog, onApply}) {
  const [query, setQuery] = useState('');
  const [carClass, setCarClass] = useState('All');
  const [selected, setSelected] = useState({});
  const rows = useMemo(() => searchCatalog(catalog, {query, carClass}), [catalog, query, carClass]);
  function toggle(id) {
    setSelected((s) => {
      const next = {...s};
      if (next[id]) delete next[id];
      else {
        const ref = catalog[id];
        next[id] = {
          ownedStars: 1,
          upgradeProfile: 0,
          locked: false,
          preset: 'stock',
          evo: false,
          overclock: false,
          noEip: false,
          name: ref?.name,
        };
      }
      return next;
    });
  }
  function apply() {
    const drafts = Object.entries(selected).map(([id, cfg]) => catalogSelectionDraft(catalog[id], cfg));
    onApply(applyCatalogSelections(state, drafts));
  }
  return (
    <article>
      <h3>C. Build garage from reference catalog</h3>
      <p className="muted">
        Create and manage an entire garage without A9Garage. Owned stars are independent of upgrade profile.
        Calculated candidates never become verified observations automatically.
      </p>
      <label>Search <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Catalog search" /></label>
      <label>
        Class{' '}
        <select value={carClass} onChange={(e) => setCarClass(e.target.value)} aria-label="Class filter">
          <option value="All">All</option>
          {CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <div className="scroll">
        <table>
          <thead>
            <tr><th>Select</th><th>Vehicle</th><th>Class</th><th>Max ★</th><th>Owned ★</th><th>Preset</th><th>Locked</th></tr>
          </thead>
          <tbody>
            {rows.slice(0, 80).map((r) => {
              const cfg = selected[r.car_id];
              return (
                <tr key={r.car_id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={'Select ' + r.name}
                      checked={!!cfg}
                      onChange={() => toggle(r.car_id)}
                    />
                  </td>
                  <td>{r.name}</td>
                  <td>{r.class || r.raw?.class || '—'}</td>
                  <td>{r.max_stars ?? '—'}</td>
                  <td>
                    {cfg ? (
                      <input
                        type="number"
                        min="1"
                        max={r.max_stars || 6}
                        value={cfg.ownedStars}
                        onChange={(e) => setSelected((s) => ({...s, [r.car_id]: {...s[r.car_id], ownedStars: Number(e.target.value)}}))}
                      />
                    ) : '—'}
                  </td>
                  <td>
                    {cfg ? (
                      <select
                        value={cfg.preset}
                        onChange={(e) => setSelected((s) => ({...s, [r.car_id]: {...s[r.car_id], preset: e.target.value}}))}
                      >
                        {PRESETS.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    ) : '—'}
                  </td>
                  <td>
                    {cfg ? (
                      <input
                        type="checkbox"
                        checked={cfg.locked}
                        onChange={(e) => setSelected((s) => ({...s, [r.car_id]: {...s[r.car_id], locked: e.target.checked}}))}
                      />
                    ) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>{Object.keys(selected).length} selected · showing {Math.min(80, rows.length)} of {rows.length}</p>
      <button className="primary" disabled={!Object.keys(selected).length} onClick={apply}>Add selected to garage</button>
      {Object.keys(selected).slice(0, 3).map((id) => {
        const draft = catalogSelectionDraft(catalog[id], selected[id]);
        const tip = suggestConfiguration({raw: draft}, catalog[id]);
        return (
          <p key={id} className="muted">
            {draft.car}: profile {draft.upgStar} · calc available {String(tip.available)} · issues {(tip.issues || []).join('; ') || 'none'}
          </p>
        );
      })}
    </article>
  );
}

export function Onboarding({state, catalog, onApply, onOpenReview}) {
  const [tab, setTab] = useState('catalog');
  const [notice, setNotice] = useState('');
  return (
    <>
      <article>
        <h2>Independent garage onboarding</h2>
        <p>
          GarageLedger works without an A9Garage account. Choose JSON import, screenshot intake with manual correction,
          or build directly from the published reference catalog. Optional browser capture remains available via the MV3 extension.
        </p>
        <div className="toolbar">
          <button className={tab === 'json' ? 'primary' : ''} onClick={() => setTab('json')}>JSON import</button>
          <button className={tab === 'shots' ? 'primary' : ''} onClick={() => setTab('shots')}>Screenshots</button>
          <button className={tab === 'catalog' ? 'primary' : ''} onClick={() => setTab('catalog')}>Catalog build</button>
        </div>
      </article>
      {tab === 'json' && (
        <JsonPath
          state={state}
          notice={notice}
          onPreview={(p) => setNotice(p.error || `Preview ready (${p.active} active)`)}
          onApply={(s) => { onApply(s); setNotice('JSON import applied'); }}
        />
      )}
      {tab === 'shots' && (
        <ScreenshotPath
          catalog={catalog}
          onReview={(items) => { onOpenReview?.(items); setNotice('Screenshot rows sent to acquisition review'); }}
        />
      )}
      {tab === 'catalog' && (
        <CatalogPath
          state={state}
          catalog={catalog}
          onApply={(s) => { onApply(s); setNotice('Catalog selections added'); }}
        />
      )}
      {notice && <p className="muted">{notice}</p>}
    </>
  );
}
