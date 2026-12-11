import React from 'react';
import {BrandMark, Wordmark} from './BrandMark.jsx';

const GAUGE = {cx: 260, cy: 260, r: 196, start: 135, sweep: 270};
const NEEDLE_AT = 0.74;

function gaugePoint(fraction, radius) {
  const a = ((GAUGE.start + GAUGE.sweep * fraction) * Math.PI) / 180;
  return [GAUGE.cx + radius * Math.cos(a), GAUGE.cy + radius * Math.sin(a)];
}

function gaugeArc(from, to, radius) {
  const [x1, y1] = gaugePoint(from, radius);
  const [x2, y2] = gaugePoint(to, radius);
  const large = GAUGE.sweep * (to - from) > 180 ? 1 : 0;
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}A${radius} ${radius} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

const TICKS = Array.from({length: 81}, (_, i) => {
  const f = i / 80;
  const major = i % 10 === 0;
  const [x1, y1] = gaugePoint(f, GAUGE.r - (major ? 26 : 14));
  const [x2, y2] = gaugePoint(f, GAUGE.r - 4);
  const [lx, ly] = gaugePoint(f, GAUGE.r - 48);
  return {i, major, x1, y1, x2, y2, lx, ly, label: i / 10};
});

/** Original abstract tachometer — no third-party vehicle imagery. */
function HeroArtwork() {
  const [nx, ny] = gaugePoint(NEEDLE_AT, GAUGE.r - 34);
  return (
    <svg className="hero-art" viewBox="0 0 520 520" role="img" aria-label="Stylised gold tachometer">
      <defs>
        <radialGradient id="gl-hero-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#e8bb58" stopOpacity=".22"/>
          <stop offset=".6" stopColor="#e8bb58" stopOpacity=".04"/>
          <stop offset="1" stopColor="#e8bb58" stopOpacity="0"/>
        </radialGradient>
        <linearGradient id="gl-hero-sweep" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#8a6a2a"/>
          <stop offset="1" stopColor="#ffda87"/>
        </linearGradient>
      </defs>
      <circle cx={GAUGE.cx} cy={GAUGE.cy} r="250" fill="url(#gl-hero-glow)"/>
      <circle cx={GAUGE.cx} cy={GAUGE.cy} r={GAUGE.r + 18} fill="#0e1522" stroke="#2c3749"/>
      <circle cx={GAUGE.cx} cy={GAUGE.cy} r={GAUGE.r - 70} fill="none" stroke="#1d293b" strokeWidth="1"/>
      <path d={gaugeArc(0, 1, GAUGE.r)} fill="none" stroke="#223047" strokeWidth="6" strokeLinecap="round"/>
      <path d={gaugeArc(0, NEEDLE_AT, GAUGE.r)} fill="none" stroke="url(#gl-hero-sweep)" strokeWidth="6" strokeLinecap="round"/>
      <path d={gaugeArc(0.86, 1, GAUGE.r - 10)} fill="none" stroke="#ff8585" strokeOpacity=".55" strokeWidth="10"/>
      {TICKS.map((t) => (
        <line key={t.i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke={t.i / 80 <= NEEDLE_AT ? '#e8bb58' : '#56647a'} strokeWidth={t.major ? 3 : 1.2} strokeOpacity={t.major ? 1 : 0.7}/>
      ))}
      {TICKS.filter((t) => t.major).map((t) => (
        <text key={t.i} x={t.lx} y={t.ly} className="hero-art-label" textAnchor="middle" dominantBaseline="central">{t.label}</text>
      ))}
      <line x1={GAUGE.cx} y1={GAUGE.cy} x2={nx} y2={ny} stroke="#ffda87" strokeWidth="4" strokeLinecap="round"/>
      <circle cx={GAUGE.cx} cy={GAUGE.cy} r="16" fill="#151e2d" stroke="#e8bb58" strokeWidth="3"/>
      <text x={GAUGE.cx} y={GAUGE.cy + 78} className="hero-art-readout" textAnchor="middle">★★★★☆</text>
      <text x={GAUGE.cx} y={GAUGE.cy + 104} className="hero-art-caption" textAnchor="middle">GARAGE · LEDGER</text>
    </svg>
  );
}

const SAMPLE_TILES = [['d', 2], ['c', 3], ['b', 4], ['a', 3], ['s', 5], ['b', 1]];
const SAMPLE_STATS = [['Top speed', 82, 74], ['Acceleration', 68, 77], ['Handling', 71, 63], ['Nitro', 59, 66]];
const SAMPLE_PARTS = [['Stage', 100, 'Exact'], ['Common', 80, 'Exact'], ['Rare', 55, 'Estimate'], ['Epic', 30, 'Unknown']];

function CollectionPreview() {
  return (
    <div className="preview-collection" aria-hidden="true">
      {SAMPLE_TILES.map(([cls, stars], i) => (
        <span key={i} className="preview-tile">
          <span className={`class-badge class-${cls}`}>{cls.toUpperCase()}</span>
          <i/>
          <span className="star-indicator">{'★'.repeat(stars)}<span className="muted">{'★'.repeat(6 - stars)}</span></span>
        </span>
      ))}
    </div>
  );
}

function ComparePreview() {
  return (
    <div className="preview-compare" aria-hidden="true">
      {SAMPLE_STATS.map(([label, a, b]) => (
        <div key={label}>
          <span>{label}</span>
          <span className="preview-bars"><i style={{width: `${a}%`}}/><i style={{width: `${b}%`}}/></span>
          <b className={a >= b ? 'positive' : 'negative'}>{a >= b ? '+' : '−'}{Math.abs(a - b)}</b>
        </div>
      ))}
    </div>
  );
}

function InvestmentPreview() {
  return (
    <div className="preview-investment" aria-hidden="true">
      {SAMPLE_PARTS.map(([label, pct, evidence]) => (
        <div key={label}>
          <span>{label}</span>
          <span className="track"><i style={{width: `${pct}%`}}/></span>
          <span className="vehicle-source" data-evidence={evidence === 'Exact' ? 'exact' : evidence === 'Estimate' ? 'estimate' : 'blocked'}>{evidence}</span>
        </div>
      ))}
    </div>
  );
}

const FEATURES = [
  {name: 'Collection', title: 'Every car, every star, on one grid.', body: 'Class, stars, and the evidence behind each stat — verified, tracker, or estimate — at a glance.', Preview: CollectionPreview},
  {name: 'Compare', title: 'Side by side, down to the decimal.', body: 'Current, stock, and gold-max profiles with exact deltas. Unknowns stay unknown.', Preview: ComparePreview},
  {name: 'Investment', title: 'Know the cost before you spend.', body: 'Reference upgrade schedules and remaining requirements, shown only where coverage is exact.', Preview: InvestmentPreview},
];

function Landing({actions}) {
  return (
    <>
      <section className="landing-hero">
        <div className="landing-copy">
          <p className="eyebrow">Independent Asphalt Legends companion</p>
          <h1 className="landing-title">Garage<span>Ledger</span></h1>
          <p className="landing-tagline">Your garage, <em>without the guesswork.</em></p>
          <p className="landing-lede">A private ledger for every car, star, and upgrade — verified stats, honest estimates, and nothing invented.</p>
          <div className="landing-actions">
            {actions.map((a) => (
              <button key={a.label} type="button" className={a.primary ? 'primary' : 'ghost'} onClick={a.onClick}>{a.label}</button>
            ))}
          </div>
        </div>
        <HeroArtwork/>
      </section>
      <section className="landing-features" aria-labelledby="landing-features-title">
        <h2 id="landing-features-title" className="eyebrow">Inside the ledger</h2>
        <div className="feature-grid">
          {FEATURES.map(({name, title, body, Preview}) => (
            <div key={name} className="feature">
              <Preview/>
              <small>{name}</small>
              <h3>{title}</h3>
              <p>{body}</p>
            </div>
          ))}
        </div>
        <p className="muted feature-caption">Previews are illustrative — your garage appears only after you sign in.</p>
      </section>
    </>
  );
}

function AuthStage({setup, children}) {
  return (
    <section className="auth-stage">
      <div className="auth-intro">
        <BrandMark size={44}/>
        {setup
          ? <h1>Open the <em>ledger.</em></h1>
          : <h1>Welcome back to the <em>ledger.</em></h1>}
        <p className="muted">
          {setup
            ? 'First run on this install: create the single owner account. Setup closes as soon as it exists.'
            : 'Sign in to open your garage. It stays private to your account, and passwords are never stored in the browser.'}
        </p>
      </div>
      {children}
    </section>
  );
}

/** Public chrome: landing (`/`), sign in (`/login`), and first-run setup (`/setup`). */
export function PublicSite({page, onHome, headerAction, actions = [], children}) {
  let body;
  switch (page) {
    case 'Landing':
      body = <Landing actions={actions}/>;
      break;
    case 'Sign in':
    case 'Setup':
      body = <AuthStage setup={page === 'Setup'}>{children}</AuthStage>;
      break;
    default: {
      const unknown = page;
      throw new Error('Unknown public page: ' + unknown);
    }
  }
  return (
    <div className="public">
      <header className="public-header">
        <button type="button" className="brand" aria-label="GarageLedger home" onClick={onHome}><Wordmark/></button>
        {headerAction && page === 'Landing' && <button type="button" className="ghost" onClick={headerAction.onClick}>{headerAction.label}</button>}
      </header>
      {body}
      <footer>Independent fan project. Not affiliated with Gameloft or A9Garage.</footer>
    </div>
  );
}

export function Splash({children}) {
  return <div className="splash" role="status"><BrandMark size={40}/><span>{children}</span></div>;
}
