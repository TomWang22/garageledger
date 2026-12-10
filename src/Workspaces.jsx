import React, {useMemo, useState} from 'react';
import {
  investment,
  investmentCoverage,
  referenceSchedule,
  referenceStockToMax,
  referenceProfileToMax,
  coverage,
} from './analytics.js';
import {CATALOG_POLICIES, CATALOG_POLICY_LABELS} from './catalog-policy.js';
import {candidateFields} from './display-capture.js';

const number = (v) => (v == null ? '—' : v.toLocaleString());

function unknownOrPartial(inv) {
  if (inv.installed != null) return {installed: number(inv.installed), remaining: number(inv.remaining), basis: 'exact_with_installed_parts'};
  if (inv.known === 0) return {installed: '—', remaining: '—', basis: 'installed_parts_unknown'};
  return {
    installed: `≈ ${number(inv.knownInstalled)}*`,
    remaining: `≈ ${number(inv.knownRemaining)}*`,
    basis: 'partial_installed_counts',
  };
}

export function Investment({cars, catalog, catalogViews = null, catalogPolicy = 'merged_strict', onCatalogPolicy}) {
  const [tab, setTab] = useState('Overview');
  const activeCatalog = catalog;
  const cov = useMemo(() => investmentCoverage(cars, activeCatalog), [cars, activeCatalog]);
  const rows = cars.map((c) => {
    const ref = activeCatalog[c.raw.carId];
    const inv = investment(c, ref);
    const sched = referenceSchedule(ref);
    const profile = Number.isInteger(c.raw.upgStar) ? c.raw.upgStar : 0;
    return {
      c,
      ...inv,
      scheduleComplete: sched.complete,
      stockToMax: referenceStockToMax(ref),
      profileToMax: referenceProfileToMax(ref, profile),
      display: unknownOrPartial(inv),
    };
  });
  const known = rows.filter((r) => r.installed !== null);
  const partial = rows.filter((r) => r.installed === null && r.known > 0);
  const scheduleKnown = rows.filter((r) => r.scheduleComplete);
  const totals = (list) => [
    list.reduce((s, x) => s + x.installed, 0),
    list.reduce((s, x) => s + x.remaining, 0),
  ];
  const [spent, left] = totals(known);
  const knownPartialInstalled = partial.reduce((s, x) => s + (x.knownInstalled || 0), 0);
  const knownPartialRemaining = partial.reduce((s, x) => s + (x.knownRemaining || 0), 0);
  const policyControl = onCatalogPolicy && (
    <label>
      Cost / calculation catalog{' '}
      <select
        aria-label="Investment catalog policy"
        value={catalogPolicy}
        onChange={(e) => onCatalogPolicy(e.target.value)}
      >
        {CATALOG_POLICIES.map((p) => (
          <option key={p} value={p} disabled={p !== 'merged_strict' && !catalogViews?.[p === 'asec_only' ? 'asec' : 'a9']}>
            {CATALOG_POLICY_LABELS[p]}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <p className="muted">
        Standard reference prices, not actual expenditure. Standard upgrades only; EVO costs and unverified EIP effects excluded.
        Reference schedule totals do not require installed parts. Exact remaining cost requires a complete schedule and known installed
        slot counts — missing costs are never treated as zero, and gold-max stats are never substituted for missing current performance.
      </p>
      {policyControl}
      <div className="tabs">
        {['Overview', 'By class', 'By car'].map((t) => (
          <button key={t} type="button" className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      {tab === 'Overview' ? (
        <>
          <div className="kpis">
            <article>
              <small>Reference schedule coverage</small>
              <h2>{cov.reference_schedule_complete}/{cov.cars}</h2>
            </article>
            <article>
              <small>Stock → max · reference</small>
              <h2>{number(cov.stock_to_max.sum)}</h2>
            </article>
            <article>
              <small>Selected profile → max · projection</small>
              <h2>{number(cov.selected_profile_to_max.sum)}</h2>
            </article>
            <article>
              <small>Exact remaining coverage</small>
              <h2>{cov.exact_installed_remaining_complete}/{cov.cars}</h2>
            </article>
            <article>
              <small>Stock config confirmed</small>
              <h2>{cov.stock_configuration_confirmed}/{cov.cars}</h2>
            </article>
            <article>
              <small>Gold-max config confirmed</small>
              <h2>{cov.gold_max_configuration_confirmed}/{cov.cars}</h2>
            </article>
            <article>
              <small>No-EIP config confirmed</small>
              <h2>{cov.no_eip_configuration_confirmed}/{cov.cars}</h2>
            </article>
            <article>
              <small>Selected-profile confirmed</small>
              <h2>{cov.selected_profile_configuration_confirmed}/{cov.cars}</h2>
            </article>
            <article>
              <small>Manual config confirmed</small>
              <h2>{cov.manual_configuration_confirmed}/{cov.cars}</h2>
            </article>
            <article>
              <small>Acceptance tooling (not personal)</small>
              <h2>{cov.acceptance_tooling_configuration_confirmed}/{cov.cars}</h2>
            </article>
            <article>
              <small>Operator-confirmed</small>
              <h2>{cov.operator_configuration_confirmed}/{cov.cars}</h2>
            </article>
            <article>
              <small>Installed · exact records</small>
              <h2>{known.length ? number(spent) : '—'}</h2>
            </article>
            <article>
              <small>Remaining · config-confirmed</small>
              <h2>{known.length ? number(left) : '—'}</h2>
            </article>
          </div>
          <article>
            <p>
              Upgrade-cost provider conflicts withholding schedules: {cov.upgrade_cost_conflicts}.
              Stock→profile projection known for {cov.stock_to_selected_profile.known}/{cov.cars} cars
              ({number(cov.stock_to_selected_profile.sum)} credits).
              Configuration-confirmed remaining credits: {number(cov.configuration_confirmed_remaining_credits.sum)}
              ({cov.configuration_confirmed_remaining_credits.known} cars).
            </p>
            <p className="muted">
              Profile→max is a theoretical endpoint split using imported <code>upgStar</code> — not confirmed remaining cost.
              Exact remaining uses confirmed installed stage/common/rare/epic counts against the selected reference schedule
              (credits only; trade-coin not applicable in acquired schedules). Not independently verified spending.
            </p>
          </article>
          {partial.length > 0 && (
            <article className="empty-state">
              <strong>Partial installed counts ({partial.length} cars)</strong>
              <p>
                Known partial installed ≈ {number(knownPartialInstalled)}; known partial remaining ≈ {number(knownPartialRemaining)}.
                Lower bounds from priced slots with known counts only — not exact totals.
              </p>
            </article>
          )}
          {scheduleKnown.length > 0 && known.length === 0 && (
            <article className="empty-state">
              <strong>Reference schedules present ({scheduleKnown.length} cars)</strong>
              <p>
                Installed parts are unknown for every car, so exact installed/remaining stay blank (not ≈ 0).
                Enter Parts counts to unlock exact remaining.
              </p>
            </article>
          )}
        </>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{tab === 'By class' ? 'Class' : 'Car'}</th>
                <th>Stock→max</th>
                <th>Profile→max</th>
                <th>Installed</th>
                <th>Remaining</th>
                <th>Slots known</th>
                <th>Basis</th>
              </tr>
            </thead>
            <tbody>
              {tab === 'By class' ? ['D', 'C', 'B', 'A', 'S', 'Unknown'].map((k) => {
                const all = rows.filter((r) => (r.c.class ?? 'Unknown') === k);
                const complete = all.filter((r) => r.installed !== null);
                const sched = all.filter((r) => r.scheduleComplete);
                const [s, l] = totals(complete);
                const stock = sched.reduce((sum, r) => sum + (r.stockToMax || 0), 0);
                return (
                  <tr key={k}>
                    <td><span className="class-pill">{k}</span></td>
                    <td>{sched.length ? number(stock) : '—'}</td>
                    <td>{sched.length ? number(sched.reduce((sum, r) => sum + (r.profileToMax || 0), 0)) : '—'}</td>
                    <td>{complete.length ? number(s) : '—'}</td>
                    <td>{complete.length ? number(l) : '—'}</td>
                    <td>{sched.length}/{all.length} schedules · {complete.length}/{all.length} exact</td>
                    <td>{complete.length === all.length && all.length ? 'exact' : 'reference and/or parts incomplete'}</td>
                  </tr>
                );
              }) : rows.map((r) => (
                <tr key={r.c.raw.carId}>
                  <td>{r.c.raw.car}</td>
                  <td>{number(r.stockToMax)}</td>
                  <td>{number(r.profileToMax)}</td>
                  <td>{r.display.installed}</td>
                  <td>{r.display.remaining}</td>
                  <td>{r.known}/{r.total}</td>
                  <td>{r.display.basis}{r.scheduleComplete ? '' : ' · schedule incomplete'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
export function Quality({cars}){const q=coverage(cars);return <article><h2>Data coverage</h2>{[['Verified current stats',q.verified],['Parsed current candidates',q.captured],['Class known',q.classified],['Maximum stars known',q.starKnown]].map(([label,n])=><div className="barrow" key={label}><span>{label}</span><div className="track"><i style={{width:`${100*n/Math.max(1,q.total)}%`}}/></div><b>{n}/{q.total}</b></div>)}</article>}
export function Review({cars,onEdit}){const [filter,setFilter]=useState('Needs review');const rows=cars.filter(c=>filter==='All'||filter==='Needs review'&&c.status!=='verified'||filter==='Rejected'&&c.displayCapture?.error||filter==='Candidates'&&candidateFields(c));return <><Quality cars={cars}/><div className="tabs">{['Needs review','Candidates','Rejected','All'].map(t=><button key={t} className={filter===t?'active':''} onClick={()=>setFilter(t)}>{t}</button>)}</div><p className="muted">Website values are candidates only. Open a class editor to confirm against the game.</p><div className="scroll"><table><thead><tr><th>Car</th><th>Class</th><th>Stars</th><th>Current status</th><th>Capture</th><th>Action</th></tr></thead><tbody>{rows.map(c=><tr key={c.raw.carId}><td>{c.raw.car}</td><td>{c.class??'—'}</td><td>{c.raw.star}/{c.maxStars??'?'}</td><td>{c.status}</td><td>{candidateFields(c)?'Candidate':c.displayCapture?.error?'Rejected':c.displayCapture?'Stale / incomplete':'Missing'}</td><td><button onClick={()=>onEdit(c)}>Review in editor</button></td></tr>)}</tbody></table></div></>}
export function Sources({catalog={},cars=[]}){const [only,setOnly]=useState(false);const rows=cars.map(c=>({c,r:catalog[c.raw.carId]}));return <><article><h2>Data sources and boundaries</h2><p>Speed display preference: <strong>mph</strong>. Canonical storage is <code>top_speed_mph</code>. Provider km/h values convert once; acceleration, handling, and nitro are never speed-converted.</p><p><a href="https://a9garage.pages.dev/" target="_blank" rel="noreferrer">A9Garage</a> — external ownership export and reference research. Website values are not in-game observations.</p><p><a href="https://a9garage.pages.dev/evo" target="_blank" rel="noreferrer">EVO Lab</a> — external simulator. GarageLedger does not replicate it.</p><p>Global reference data requires reuse authorization and a versioned import. No third-party catalog is bundled. Independent fan project; not affiliated with Gameloft or A9Garage.</p><p><a href="https://asec.tools/" target="_blank" rel="noreferrer">ASEC Tools</a> — star profiles, requirements and prices.</p></article><article><h2>Catalog coverage</h2><p>{rows.filter(x=>x.r).length}/{rows.length} owned cars matched. Conflicting fields are withheld from automatic calculation.</p><label><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/> Conflicts only</label><div className="scroll"><table><thead><tr><th>Car</th><th>Star profiles</th><th>Costs</th><th>Validated EIP effects</th><th>Sources / conflicts</th></tr></thead><tbody>{rows.filter(({r})=>!only||r?.raw?.conflicts?.length).map(({c,r})=><tr key={c.raw.carId}><td>{c.raw.car}</td><td>{Object.values(r?.raw?.star_profiles??{}).filter(p=>p?.stats&&["rank","top_speed_mph","acceleration","handling","nitro"].every(k=>Number.isFinite(p.stats[k]))).length}/{r?.max_stars??"?"}</td><td>{r?.raw?.upgrade_costs_complete===true?"Complete":"Unknown / incomplete"}</td><td>{r?.raw?.star_profiles?.[r?.max_stars]?.epic&&Object.values(r.raw.star_profiles[r.max_stars].epic).length===4&&Object.values(r.raw.star_profiles[r.max_stars].epic).every(n=>n===0)?"N/A":Object.values(r?.raw?.epic_effects??{}).filter(e=>e?.rank_validated===true&&e?.stat_validated===true).length+"/4 attributes"}</td><td>{r?<details><summary>{r.raw?.source_releases?.length??1} source(s); {r.raw?.conflicts?.length??0} conflicts</summary><pre>{JSON.stringify({sources:r.raw?.source_releases,conflicts:r.raw?.conflicts},null,2)}</pre></details>:"Missing"}</td></tr>)}</tbody></table></div></article></>}
