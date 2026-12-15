import React, {useMemo} from 'react';
import {CATALOG_POLICIES, CATALOG_POLICY_LABELS} from './catalog-policy.js';
import {
  catalogPolicyPrefUnset,
  garageHasAsecAlignedCandidates,
  shouldOfferAsecRecovery,
} from './catalog-policy-pref.js';
import {
  buildHomeCards,
  buildHomeSummary,
  buildHomeTallies,
} from './authenticated-home-cards.js';
import {estimatePreferenceEnabled} from './custom-build-estimate-pref.js';
import {readStandardEndpointPreference} from './standard-endpoint-preference.js';

function HomeArt({kind}) {
  if (kind === 'garage') {
    return (
      <svg viewBox="0 0 260 120" aria-hidden="true">
        <path className="art-road" d="M12 101H248" />
        <g className="art-car"><path d="M18 86l12-30h42l18 30v13H14z" /><path d="M34 59h35l10 19H26z" /><circle cx="34" cy="99" r="7" /><circle cx="73" cy="99" r="7" /></g>
        <g className="art-car art-car-main"><path d="M88 84l14-39h55l24 39v15H83z" /><path d="M108 49h45l15 27H98z" /><circle cx="108" cy="99" r="7" /><circle cx="158" cy="99" r="7" /></g>
        <g className="art-car"><path d="M176 86l12-30h42l18 30v13h-76z" /><path d="M193 59h34l12 19h-54z" /><circle cx="194" cy="99" r="7" /><circle cx="233" cy="99" r="7" /></g>
      </svg>
    );
  }
  if (kind === 'compare') {
    return (
      <svg viewBox="0 0 260 120" aria-hidden="true">
        <path className="art-guide" d="M130 12v96" />
        <g className="art-bars art-bars-left"><path d="M18 24h90" /><path d="M18 52h74" /><path d="M18 80h58" /><path d="M18 108h42" /></g>
        <g className="art-bars art-bars-right"><path d="M150 24h54" /><path d="M150 52h70" /><path d="M150 80h84" /><path d="M150 108h96" /></g>
      </svg>
    );
  }
  if (kind === 'investment') {
    return (
      <svg viewBox="0 0 260 120" aria-hidden="true">
        <g className="art-columns"><rect x="20" y="88" width="30" height="20" rx="4" /><rect x="65" y="72" width="30" height="36" rx="4" /><rect x="110" y="54" width="30" height="54" rx="4" /><rect x="155" y="37" width="30" height="71" rx="4" /><rect x="200" y="20" width="30" height="88" rx="4" /></g>
        <path className="art-trend" d="M19 75l46-14 45 4 46-39 76-17" />
      </svg>
    );
  }
  if (kind === 'configuration') {
    return (
      <svg viewBox="0 0 260 120" aria-hidden="true">
        <g className="art-sliders"><path d="M38 12v96" /><path d="M98 12v96" /><path d="M158 12v96" /><path d="M218 12v96" /></g>
        <g className="art-knobs"><rect x="25" y="28" width="26" height="20" rx="5" /><rect x="85" y="58" width="26" height="20" rx="5" /><rect x="145" y="78" width="26" height="20" rx="5" /><rect x="205" y="28" width="26" height="20" rx="5" /></g>
      </svg>
    );
  }
  if (kind === 'analytics') {
    return (
      <svg viewBox="0 0 260 120" aria-hidden="true">
        <path className="art-axis" d="M16 108h228" />
        <g className="art-chart"><rect x="28" y="54" width="32" height="54" rx="4" /><rect x="72" y="34" width="32" height="74" rx="4" /><rect x="116" y="14" width="32" height="94" rx="4" /><rect x="160" y="30" width="32" height="78" rx="4" /><rect x="204" y="50" width="32" height="58" rx="4" /></g>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 260 120" aria-hidden="true">
      <path className="art-arrow" d="M12 60h48m-15-16 16 16-16 16M248 60h-46" />
      <g className="art-database"><ellipse cx="130" cy="27" rx="56" ry="18" /><path d="M74 27v25c0 10 25 18 56 18s56-8 56-18V27M74 52v26c0 10 25 18 56 18s56-8 56-18V52M74 78v15c0 10 25 18 56 18s56-8 56-18V78" /></g>
    </svg>
  );
}

function HomePreview({preview}) {
  if (preview.kind === 'label') return <p className="home-card-label">{preview.label}</p>;
  if (preview.kind === 'placeholder') {
    return (
      <div className="home-card-metrics home-card-metrics-placeholder" aria-hidden="true">
        {preview.metrics.map((metric) => (
          <span key={metric.label}>
            <strong className="home-metric-skeleton">—</strong>
            <small>{metric.label}</small>
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="home-card-metrics">
      {preview.metrics.map((metric) => (
        <span key={metric.label}>
          <strong>{metric.value}</strong>
          <small>{metric.label}</small>
        </span>
      ))}
    </div>
  );
}

function summaryText(garageStatus, summary) {
  switch (garageStatus) {
    case 'loading':
      return 'Loading your garage…';
    case 'empty':
      return 'No vehicles in this garage yet · Import & Review to get started';
    case 'error':
      return 'Garage could not be loaded';
    case 'ready':
    default:
      return `${summary.unlocked} unlocked vehicles · ${summary.locked} locked · ${summary.pending} configurations awaiting review`;
  }
}

function cardsForStatus(garageStatus, cards) {
  if (garageStatus !== 'loading' && garageStatus !== 'error') return cards;
  return cards.map((card) => {
    if (card.preview?.kind !== 'metrics') return card;
    return {
      ...card,
      preview: {
        kind: 'placeholder',
        metrics: card.preview.metrics.map((metric) => ({...metric, value: '—'})),
      },
    };
  });
}

export function AuthenticatedHome({
  username,
  cars = [],
  catalog = {},
  catalogPolicy = 'merged_strict',
  catalogPolicyOptions,
  onCatalogPolicy,
  onOpen,
  workspaceId,
  storage,
  policyRecoveryDismissed = false,
  onPolicyRecoveryDismissed,
  garageStatus = 'ready',
  garageError = null,
  onRetryHydrate = null,
  hydrateMeta = null,
}) {
  const prefStorage = storage || (typeof localStorage === 'undefined' ? null : localStorage);
  const estimateEnabled = estimatePreferenceEnabled(workspaceId, prefStorage);
  const workspaceEndpointPref = readStandardEndpointPreference(workspaceId, prefStorage);
  const talliesSlice = useMemo(
    () => buildHomeTallies({cars, catalog, estimateEnabled, workspaceEndpointPref}),
    [cars, catalog, estimateEnabled, workspaceEndpointPref],
  );
  const summary = useMemo(() => buildHomeSummary({cars, talliesSlice}), [cars, talliesSlice]);
  const cards = useMemo(() => buildHomeCards({cars, talliesSlice}), [cars, talliesSlice]);
  const displayCards = useMemo(() => cardsForStatus(garageStatus, cards), [garageStatus, cards]);
  const policyOptions = catalogPolicyOptions?.length
    ? catalogPolicyOptions
    : CATALOG_POLICIES.map((value) => ({value, label: CATALOG_POLICY_LABELS[value]}));
  const offerRecovery = garageStatus === 'ready' && !policyRecoveryDismissed && shouldOfferAsecRecovery({
    workspaceId,
    policyUnset: catalogPolicyPrefUnset(workspaceId, prefStorage),
    hasAsecAlignedCandidates: garageHasAsecAlignedCandidates(cars),
  });

  return (
    <section className="authenticated-home" data-garage-status={garageStatus}>
      <header className="home-intro">
        <div>
          <p className="eyebrow">GarageLedger / Home</p>
          {username ? <p className="home-welcome">Welcome back, {username}</p> : null}
          <h1>Your garage. Your next move.</h1>
          <p className="home-summary" data-hydrate={garageStatus}>
            {summaryText(garageStatus, summary)}
          </p>
          {garageStatus === 'error' ? (
            <div className="notice home-hydrate-error" role="alert">
              <p>{garageError || 'Workspace load failed.'} Failed retrieval is not an empty garage.</p>
              {onRetryHydrate ? (
                <button type="button" className="primary" onClick={() => onRetryHydrate()}>
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}
          {hydrateMeta?.ms != null && garageStatus === 'ready' ? (
            <p className="muted home-hydrate-meta" hidden>
              hydrate {hydrateMeta.ms}ms · {hydrateMeta.bytes ?? '—'} B · cars {hydrateMeta.cars ?? cars.length}
              {hydrateMeta.quotaCached === false ? ' · memory (quota)' : ''}
            </p>
          ) : null}
        </div>
      </header>

      <div className="home-feature-grid">
        {displayCards.map((card) => (
          <button
            type="button"
            className="home-feature-card"
            data-accent={card.accent}
            key={card.id}
            onClick={() => onOpen?.(card.hrefPage, card.hrefTab)}
            aria-label={`Open ${card.title}`}
            disabled={garageStatus === 'loading' || garageStatus === 'error'}
          >
            <span className="home-card-art"><HomeArt kind={card.art} /></span>
            <span className="home-card-copy">
              <span className="home-card-title">{card.title}</span>
              <span className="home-card-description">{card.description}</span>
              <HomePreview preview={card.preview} />
              <span className="home-card-action">Open <span aria-hidden="true">→</span></span>
            </span>
          </button>
        ))}
      </div>

      <section className="home-policy" aria-labelledby="home-policy-title">
        <div>
          <h2 id="home-policy-title">Catalog policy</h2>
          <p>Shared reference view for calculations. Changing it does not rewrite garage data.</p>
        </div>
        <label>
          <span className="muted">Reference catalog</span>
          <select
            aria-label="Home reference catalog policy"
            value={catalogPolicy}
            onChange={(event) => onCatalogPolicy?.(event.target.value)}
            disabled={garageStatus === 'loading' || garageStatus === 'error'}
          >
            {policyOptions.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </section>

      {offerRecovery ? (
        <div className="notice policy-recovery home-policy-recovery" role="status" data-policy-recovery="asec">
          <p>
            This account has ASEC-stamped calculated candidates and no saved reference policy.
            Choose the reference view explicitly; neither option rewrites garage data.
          </p>
          <div className="toolbar">
            <button type="button" className="primary" onClick={() => {
              onCatalogPolicy?.('asec_only');
              onPolicyRecoveryDismissed?.();
            }}>
              Use ASEC-only profiles
            </button>
            <button type="button" onClick={() => {
              onCatalogPolicy?.('merged_strict');
              onPolicyRecoveryDismissed?.();
            }}>
              Keep Strict merged
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
