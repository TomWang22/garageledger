import React, {useMemo, useState} from 'react';
import {
  investment,
  investmentCoverage,
  referenceSchedule,
  referenceStockToMax,
  referenceProfileToMax,
  coverage,
} from './analytics.js';
import {formatCredits} from './asphalt-format.js';
import {CATALOG_POLICIES, CATALOG_POLICY_LABELS} from './catalog-policy.js';
import {CLASS_ORDER, classBadgeProps} from './class-colors.js';
import {candidateFields} from './display-capture.js';
import {evoInvestmentCoverage} from './evo-investment.js';
import {readStandardEndpointPreference} from './standard-endpoint-preference.js';

const number = (v) => (v == null ? '—' : v.toLocaleString());

function CreditAmount({value}) {
  if (value == null) return '—';
  const formatted = formatCredits(value, {style: 'compact'});
  if (!formatted) return '—';
  return <span className="credit-amount" title={formatted.title} aria-label={formatted.title}>{formatted.text}</span>;
}

function unknownOrPartial(inv) {
  if (inv.installed != null) return {installed: number(inv.installed), remaining: number(inv.remaining), basis: 'exact_with_installed_parts'};
  if (inv.known === 0) return {installed: '—', remaining: '—', basis: 'installed_parts_unknown'};
  return {
    installed: `≈ ${number(inv.knownInstalled)}*`,
    remaining: `≈ ${number(inv.knownRemaining)}*`,
    basis: 'partial_installed_counts',
  };
}

function basisLabel(basis) {
  switch (basis) {
    case 'exact_with_installed_parts':
      return 'Exact';
    case 'partial_installed_counts':
      return 'Partial · lower bound';
    case 'installed_parts_unknown':
      return 'Installed parts unknown';
    default: {
      const unknown = basis;
      throw new Error('Unknown investment basis: ' + unknown);
    }
  }
}

function classBasis(cars, priced, exact) {
  if (!cars) return '—';
  if (exact === cars) return 'Exact';
  if (exact > 0) return 'Partly exact';
  return priced > 0 ? 'Reference only' : 'Not priced';
}

function InvestStat({label, value, known, total, coverageNote, note}) {
  return (
    <article className="invest-stat">
      <small>{label}</small>
      <strong className={value == null ? 'unknown' : undefined}><CreditAmount value={value}/></strong>
      <div className="track" role="img" aria-label={`${known} of ${total} ${coverageNote}`}><i style={{width: `${(100 * known) / Math.max(1, total)}%`}}/></div>
      <p>{known}/{total} {coverageNote}{note ? ` · ${note}` : ''}</p>
    </article>
  );
}

const EVO_CURRENCY_LABELS = [['credits', 'Credits'], ['ticket', 'Tickets'], ['eip', 'EVO EIPs']];

function EvoCurrencyList({totals}) {
  return (
    <dl className="invest-tally">
      {EVO_CURRENCY_LABELS.map(([key, label]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>{key === 'credits' ? <CreditAmount value={totals[key]}/> : number(totals[key])}</dd>
        </div>
      ))}
    </dl>
  );
}

/** EVO component acquisition — kept apart from standard upgrade credit totals. */
function EvoAcquisition({coverage}) {
  if (!coverage.applicable) return null;
  return (
    <article className="invest-review invest-evo" aria-label="EVO component acquisition">
      <h2>EVO component acquisition</h2>
      <p className="muted">
        Separate from standard upgrades. Counts only equipped EVO components you marked unowned; owned and stock components cost nothing here,
        and other available EVO parts are never charged. Currencies are not combined.
      </p>
      {coverage.withheld ? (
        <p className="muted" role="status">{coverage.withheld} EVO Tuned car(s): acquisition cost is not enabled on Investment yet.</p>
      ) : null}
      {coverage.complete ? (
        <>
          <h3>Known cost · {coverage.complete} car(s) fully priced</h3>
          <EvoCurrencyList totals={coverage.totals}/>
        </>
      ) : null}
      {coverage.incomplete ? (
        <>
          <h3>Incomplete · {coverage.incomplete} car(s)</h3>
          <p className="muted" role="status">
            Unknown ownership, missing selections, or unpriced components — known amounts below are a lower bound, not a total.
          </p>
          <EvoCurrencyList totals={coverage.lowerBound}/>
        </>
      ) : null}
    </article>
  );
}

function ClassCell({cls}) {
  const badge = classBadgeProps(cls);
  return <span className={badge.className}>{badge.letter}</span>;
}

export function Investment({
  cars,
  catalog,
  catalogViews = null,
  catalogPolicy = 'merged_strict',
  onCatalogPolicy,
  workspaceId = null,
  storage = null,
}) {
  const prefStorage = storage || (typeof localStorage === 'undefined' ? null : localStorage);
  const workspaceEndpointPref = readStandardEndpointPreference(workspaceId, prefStorage);
  const [tab, setTab] = useState('Overview');
  const activeCatalog = catalog;
  const cov = useMemo(
    () => investmentCoverage(cars, activeCatalog, {workspaceEndpointPref}),
    [cars, activeCatalog, workspaceEndpointPref],
  );
  const evoCov = useMemo(() => evoInvestmentCoverage(cars), [cars]);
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
  const acceptancePrepared = cov.acceptance_tooling_configuration_confirmed;
  const policyControl = onCatalogPolicy && (
    <label>
      Price catalog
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
  const tally = [
    ['Reference schedule coverage', `${cov.reference_schedule_complete}/${cov.cars}`],
    ['Exact remaining coverage', `${cov.exact_installed_remaining_complete}/${cov.cars}`],
    ['Stock config recorded', `${cov.stock_configuration_confirmed}/${cov.cars}`],
    ['Gold-max config recorded', `${cov.gold_max_configuration_confirmed}/${cov.cars}`],
    ['No-EIP config recorded', `${cov.no_eip_configuration_confirmed}/${cov.cars}`],
    ['Selected-profile recorded', `${cov.selected_profile_configuration_confirmed}/${cov.cars}`],
    ['Manual config recorded', `${cov.manual_configuration_confirmed}/${cov.cars}`],
    ['Acceptance-prepared (tooling)', `${acceptancePrepared}/${cov.cars}`],
    ['Operator-confirmed', `${cov.operator_configuration_confirmed}/${cov.cars}`],
    ['Cost conflicts withholding schedules', cov.upgrade_cost_conflicts],
    ['Published endpoint ranks recovered', `${cov.published_endpoints?.recoveredRank ?? 0}/${cov.cars}`],
    ['Published metrics withheld', cov.published_endpoints?.metricsWithheld ?? 0],
    ['Provider selection required', cov.published_endpoints?.selectionRequired ?? 0],
    ['Stock → selected profile · projection', `${number(cov.stock_to_selected_profile.sum)} (${cov.stock_to_selected_profile.known}/${cov.cars})`],
    ['Remaining credits · configuration-confirmed', `${number(cov.configuration_confirmed_remaining_credits.sum)} (${cov.configuration_confirmed_remaining_credits.known} cars)`],
  ];
  const classes = CLASS_ORDER.filter((k) => k !== 'Unknown' || rows.some((r) => !r.c.class));

  return (
    <section className="investment">
      <p className="invest-lead muted">
        Standard reference prices for standard upgrades — not what you actually spent. EVO component acquisition is listed separately and never added to these totals; unverified EIP effects are excluded.
        Reference schedule totals do not require installed parts; exact remaining cost needs a complete schedule and every installed slot count.
        Unknown is never counted as zero.
      </p>
      <div className="invest-toolbar">
        <div className="tabs">
          {['Overview', 'By class', 'By car'].map((t) => (
            <button key={t} type="button" className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        {policyControl}
      </div>
      {tab === 'Overview' ? (
        <>
          <div className="invest-headline">
            <InvestStat label="Stock → max · reference" value={cov.stock_to_max.sum} known={cov.stock_to_max.known} total={cov.cars} coverageNote="cars priced"/>
            <InvestStat label="Selected profile → max · projection" value={cov.selected_profile_to_max.sum} known={cov.selected_profile_to_max.known} total={cov.cars} coverageNote="cars priced" note="from imported profile"/>
            <InvestStat label="Exact remaining · reference" value={known.length ? left : null} known={known.length} total={cov.cars} coverageNote="cars with all slots known"/>
            <InvestStat label="Installed · reference value" value={known.length ? spent : null} known={known.length} total={cov.cars} coverageNote="cars with all slots known"/>
          </div>
          <p className="invest-cohort-caption muted">
            Installed and exact remaining compare the same {known.length}-car exact-cost cohort; coverage bars use all {cov.cars} owned cars as the denominator.
          </p>
          <EvoAcquisition coverage={evoCov}/>
          <article className="invest-review">
            <h2>Configuration review</h2>
            <dl>
              <div><dt>Operator-confirmed</dt><dd>{cov.operator_configuration_confirmed}/{cov.cars}</dd></div>
              <div><dt>Acceptance-prepared (tooling)</dt><dd>{acceptancePrepared}/{cov.cars}</dd></div>
              <div><dt>Priced schedules</dt><dd>{cov.reference_schedule_complete}/{cov.cars}</dd></div>
            </dl>
            <p className="invest-review-note">Acceptance-prepared records were generated by tooling and are not operator confirmation.</p>
          </article>
          {partial.length > 0 && (
            <article className="empty-state">
              <strong>Partial installed counts ({partial.length} cars)</strong>
              <p>
                Known partial installed ≈ <CreditAmount value={knownPartialInstalled}/>; known partial remaining ≈ <CreditAmount value={knownPartialRemaining}/>.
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
          <details className="invest-details">
            <summary>Technical tallies</summary>
            <div className="invest-details-body">
              <h3>Exact credit amounts</h3>
              <dl className="invest-tally">
                <div><dt>Stock → max · reference</dt><dd>{number(cov.stock_to_max.sum)}</dd></div>
                <div><dt>Selected profile → max · projection</dt><dd>{number(cov.selected_profile_to_max.sum)}</dd></div>
                <div><dt>Installed · exact-cost cohort</dt><dd>{known.length ? number(spent) : '—'}</dd></div>
                <div><dt>Remaining · exact-cost cohort</dt><dd>{known.length ? number(left) : '—'}</dd></div>
              </dl>
              <dl className="invest-tally">
                {tally.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
              <p className="muted">
                Profile → max is a theoretical endpoint split using imported <code>upgStar</code> — not confirmed remaining cost.
                Exact remaining uses confirmed installed stage/common/rare/epic counts against the selected reference schedule
                (credits only; trade-coin not applicable in acquired schedules). Not independently verified spending.
              </p>
            </div>
          </details>
        </>
      ) : (
        <div className="scroll">
          <table className="invest-table">
            <thead>
              <tr>
                <th>{tab === 'By class' ? 'Class' : 'Car'}</th>
                <th className="num">Stock → max</th>
                <th className="num">Profile → max</th>
                <th className="num">Installed</th>
                <th className="num">Remaining</th>
                <th>{tab === 'By class' ? 'Coverage' : 'Slots known'}</th>
                <th>Basis</th>
              </tr>
            </thead>
            <tbody>
              {tab === 'By class' ? classes.map((k) => {
                const all = rows.filter((r) => (r.c.class ?? 'Unknown') === k);
                const complete = all.filter((r) => r.installed !== null);
                const sched = all.filter((r) => r.scheduleComplete);
                const [s, l] = totals(complete);
                const stock = sched.reduce((sum, r) => sum + (r.stockToMax || 0), 0);
                return (
                  <tr key={k}>
                    <td><ClassCell cls={k}/><small>{all.length} cars</small></td>
                    <td className="num"><CreditAmount value={sched.length ? stock : null}/></td>
                    <td className="num"><CreditAmount value={sched.length ? sched.reduce((sum, r) => sum + (r.profileToMax || 0), 0) : null}/></td>
                    <td className="num"><CreditAmount value={complete.length ? s : null}/></td>
                    <td className="num"><CreditAmount value={complete.length ? l : null}/></td>
                    <td>{sched.length}/{all.length} priced · {complete.length}/{all.length} exact</td>
                    <td className="invest-basis">{classBasis(all.length, sched.length, complete.length)}</td>
                  </tr>
                );
              }) : rows.map((r) => (
                <tr key={r.c.raw.carId}>
                  <td><ClassCell cls={r.c.class}/>{r.c.raw.car}</td>
                  <td className="num"><CreditAmount value={r.stockToMax}/></td>
                  <td className="num"><CreditAmount value={r.profileToMax}/></td>
                  <td className="num">
                    {r.installed != null ? <CreditAmount value={r.installed}/> : r.known > 0 ? <>≈ <CreditAmount value={r.knownInstalled}/>*</> : '—'}
                  </td>
                  <td className="num">
                    {r.remaining != null ? <CreditAmount value={r.remaining}/> : r.known > 0 ? <>≈ <CreditAmount value={r.knownRemaining}/>*</> : '—'}
                  </td>
                  <td>{r.known}/{r.total}</td>
                  <td className="invest-basis">{basisLabel(r.display.basis)}{r.scheduleComplete ? '' : ' · schedule incomplete'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
export function Quality({cars}){const q=coverage(cars);return <article><h2>Data coverage</h2>{[['Verified current stats',q.verified],['Parsed current candidates',q.captured],['Class known',q.classified],['Maximum stars known',q.starKnown]].map(([label,n])=><div className="barrow" key={label}><span>{label}</span><div className="track"><i style={{width:`${100*n/Math.max(1,q.total)}%`}}/></div><b>{n}/{q.total}</b></div>)}</article>}
export function Review({cars,onEdit}){const [filter,setFilter]=useState('Needs review');const rows=cars.filter(c=>filter==='All'||filter==='Needs review'&&c.status!=='verified'||filter==='Rejected'&&c.displayCapture?.error||filter==='Candidates'&&candidateFields(c));return <><Quality cars={cars}/><div className="tabs">{['Needs review','Candidates','Rejected','All'].map(t=><button key={t} className={filter===t?'active':''} onClick={()=>setFilter(t)}>{t}</button>)}</div><p className="muted">Website values are candidates only. Open a class editor to confirm against the game.</p><div className="scroll"><table><thead><tr><th>Car</th><th>Class</th><th>Stars</th><th>Current status</th><th>Capture</th><th>Action</th></tr></thead><tbody>{rows.map(c=><tr key={c.raw.carId}><td>{c.raw.car}</td><td>{c.class??'—'}</td><td>{c.raw.star}/{c.maxStars??'?'}</td><td>{c.status}</td><td>{candidateFields(c)?'Candidate':c.displayCapture?.error?'Rejected':c.displayCapture?'Stale / incomplete':'Missing'}</td><td><button onClick={()=>onEdit(c)}>Review in editor</button></td></tr>)}</tbody></table></div></>}
export function Sources({catalog={},cars=[]}){const [only,setOnly]=useState(false);const rows=cars.map(c=>({c,r:catalog[c.raw.carId]}));return <><article><h2>Data sources and boundaries</h2><p>Speed display preference: <strong>mph</strong>. Canonical storage is <code>top_speed_mph</code>. Provider km/h values convert once; acceleration, handling, and nitro are never speed-converted.</p><p><a href="https://a9garage.pages.dev/" target="_blank" rel="noreferrer">A9Garage</a> — external ownership export and reference research. Website values are not in-game observations.</p><p><a href="https://a9garage.pages.dev/evo" target="_blank" rel="noreferrer">EVO Lab</a> — external simulator. GarageLedger does not replicate it.</p><p>Global reference data requires reuse authorization and a versioned import. No third-party catalog is bundled. Independent fan project; not affiliated with Gameloft or A9Garage.</p><p><a href="https://asec.tools/" target="_blank" rel="noreferrer">ASEC Tools</a> — star profiles, requirements and prices.</p></article><article><h2>Catalog coverage</h2><p>{rows.filter(x=>x.r).length}/{rows.length} owned cars matched. Conflicting fields are withheld from automatic calculation.</p><label><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/> Conflicts only</label><div className="scroll"><table><thead><tr><th>Car</th><th>Star profiles</th><th>Costs</th><th>Validated EIP effects</th><th>Sources / conflicts</th></tr></thead><tbody>{rows.filter(({r})=>!only||r?.raw?.conflicts?.length).map(({c,r})=><tr key={c.raw.carId}><td>{c.raw.car}</td><td>{Object.values(r?.raw?.star_profiles??{}).filter(p=>p?.stats&&["rank","top_speed_mph","acceleration","handling","nitro"].every(k=>Number.isFinite(p.stats[k]))).length}/{r?.max_stars??"?"}</td><td>{r?.raw?.upgrade_costs_complete===true?"Complete":"Unknown / incomplete"}</td><td>{r?.raw?.star_profiles?.[r?.max_stars]?.epic&&Object.values(r.raw.star_profiles[r.max_stars].epic).length===4&&Object.values(r.raw.star_profiles[r.max_stars].epic).every(n=>n===0)?"N/A":Object.values(r?.raw?.epic_effects??{}).filter(e=>e?.rank_validated===true&&e?.stat_validated===true).length+"/4 attributes"}</td><td>{r?<details><summary>{r.raw?.source_releases?.length??1} source(s); {r.raw?.conflicts?.length??0} conflicts</summary><pre>{JSON.stringify({sources:r.raw?.source_releases,conflicts:r.raw?.conflicts},null,2)}</pre></details>:"Missing"}</td></tr>)}</tbody></table></div></article></>}
