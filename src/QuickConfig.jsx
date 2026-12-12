import React, {useState} from 'react';
import {formatStat} from './asphalt-format.js';
import {attributes, preview, coverage} from './quick-config.js';
import {metrics} from './model.js';

function Editor({car, reference, onSave}) {
  const [profile, setProfile] = useState(Math.min(car.raw.star, Math.max(0, car.raw.upgStar ?? 0)));
  const [missing, setMissing] = useState({});
  const [totalEip, setTotalEip] = useState('');
  const totalEipCount = totalEip === '' ? null : Number(totalEip);
  const p = preview(car, reference, profile, missing, {
    totalEipCount: Number.isInteger(totalEipCount) ? totalEipCount : null,
  });
  const installed = Object.fromEntries(attributes.map((a) => {
    const slots = p.slots?.[a];
    if (!Number.isInteger(slots)) return [a, null];
    return [a, slots - (missing[a] ?? 0)];
  }));
  return (
    <article>
      <h2>{car.raw.car}</h2>
      <p>
        Owned stars: {car.raw.star}/{car.maxStars ?? reference?.max_stars ?? '?'}.
        Imported upgrade setting: {car.raw.upgStar ?? 'unknown'}
      </p>
      <label>
        Upgrade profile{' '}
        <select value={profile} onChange={(e) => { setProfile(Number(e.target.value)); setMissing({}); setTotalEip(''); }}>
          {Array.from({length: car.raw.star + 1}, (_, i) => (
            <option key={i} value={i}>{i === 0 ? 'Stock' : i + ' star upgrades'}</option>
          ))}
        </select>
      </label>
      {car.raw.noEip && (
        <p className="muted">Imported no-EIP flag: use the No EIPs preset if it matches the game.</p>
      )}
      <button
        disabled={!p.slots || attributes.some((a) => !Number.isInteger(p.slots[a]))}
        onClick={() => { setTotalEip(''); setMissing({...p.slots}); }}
      >
        No EIPs installed
      </button>
      <button onClick={() => { setTotalEip(''); setMissing({}); }}>All EIPs installed</button>
      <label>
        Total EIP count only (ambiguous){' '}
        <input
          type="number"
          min="0"
          value={totalEip}
          onChange={(e) => setTotalEip(e.target.value)}
          placeholder="leave blank"
        />
      </label>
      {Number.isInteger(totalEipCount) && (
        <p className="muted">
          Total-only EIP counts cannot calculate a unique configuration. Provide per-attribute missing counts.
          {p.candidates?.length ? ` Enumerated ${p.candidates.length} distribution candidates (not applied).` : ''}
        </p>
      )}
      <p className="muted">
        Assumes all regular and non-epic upgrades through this profile. Does not change your observed stats.
      </p>
      {attributes.map((a) => (
        <label className="part" key={a}>
          {a.replace('_', ' ')} missing EIPs{' '}
          {p.slots?.[a] === 0 ? (
            <span>0 slots in profile</span>
          ) : Number.isInteger(p.slots?.[a]) ? (
            <input
              type="number"
              min="0"
              max={p.slots[a]}
              value={missing[a] ?? 0}
              onChange={(e) => setMissing({...missing, [a]: Number(e.target.value)})}
            />
          ) : (
            <span>Unknown limits</span>
          )}
          {Number.isInteger(installed[a]) && (
            <span className="muted"> · installed {installed[a]}/{p.slots[a]}</span>
          )}
          {p.lockedSlots?.[a] > 0 && (
            <span className="muted"> · locked future {p.lockedSlots[a]}</span>
          )}
        </label>
      ))}
      {metrics.map(([k, l]) => (
        <div className="stat" key={k}>
          <span>{l}</span>
          <b>{formatStat(k, p.stats[k], {unit: true}) ?? '—'}</b>
          <small className="muted"> {p.fieldStatus?.[k] || 'unknown'}</small>
        </div>
      ))}
      {p.provenance?.length > 0 && (
        <p className="muted">
          Provenance: {p.provenance.map((x) => x.method + (x.endpoint ? ` (${x.endpoint})` : '')).join('; ')}
        </p>
      )}
      {p.issues.map((x) => <p key={x} className="muted">{x}</p>)}
      <button
        className="primary"
        disabled={!reference || car.raw.evo || car.raw.oc || Number.isInteger(totalEipCount) || Object.values(p.stats).every((v) => v === null)}
        onClick={() => onSave(profile, missing)}
      >
        Save reference candidate
      </button>
      <p className="muted">
        Reference candidates are separate from verified current stats. Use Bulk edit to confirm against the game.
        Manual entry remains available at all times.
      </p>
    </article>
  );
}

export function QuickConfig({
  cars,
  catalog,
  catalogPolicy = 'merged_strict',
  catalogPolicyOptions = null,
  onCatalogPolicy,
  onSave,
  onManual,
}) {
  const [id, setId] = useState('');
  const [query, setQuery] = useState('');
  const c = cars.find((x) => x.raw.carId === id);
  const report = coverage(cars, catalog);
  return (
    <>
      <div className="kpis">
        <article>
          <small>Catalog matches</small>
          <h2>{report.filter((x) => x.matched).length}/{cars.length}</h2>
        </article>
        <article>
          <small>Complete profile candidates</small>
          <h2>{report.filter((x) => x.complete).length}</h2>
        </article>
      </div>
      {onCatalogPolicy && catalogPolicyOptions && (
        <label>
          Calculation catalog{' '}
          <select
            aria-label="Quick config catalog policy"
            value={catalogPolicy}
            onChange={(e) => onCatalogPolicy(e.target.value)}
          >
            {catalogPolicyOptions.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </select>
          <span className="muted"> Default persisted catalog remains strict merged; this only changes calculation input.</span>
        </label>
      )}
      <article>
        <label>
          Find vehicle <input value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select aria-label="Vehicle" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Select vehicle</option>
          {cars
            .filter((x) => x.raw.car.toLowerCase().includes(query.toLowerCase()) || x.raw.carId === id)
            .map((x) => (
              <option key={x.raw.carId} value={x.raw.carId}>
                {x.raw.car} · {x.raw.star}★ / profile {x.raw.upgStar}
              </option>
            ))}
        </select>
        {c && <button onClick={() => onManual(c)}>Manual stats</button>}
      </article>
      {c && (
        <Editor
          key={id + ':' + c.revision}
          car={c}
          reference={catalog[id]}
          onSave={(p, m) => onSave(id, p, m)}
        />
      )}
    </>
  );
}
