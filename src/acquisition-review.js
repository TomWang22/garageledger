/**
 * Editable acquisition review and reconciliation.
 * Distinguishes observation kinds; never auto-promotes tracker/reference values to verified.
 */
import {resolveIdentity, suggestIdentities} from './identity-map.js';
import {replaceOwnershipRaw} from './blueprint-inventory.js';
import {suggestConfiguration} from './onboarding.js';
import {validate} from './model.js';
import {OBSERVATION_SCHEMA, validateEffectEvidence} from './effect-evidence.js';

export const OBSERVATION_KINDS = [
  'manual_observation',
  'game_screenshot_observation',
  'tracker_displayed_value',
  'published_reference',
  'calculated_candidate',
];

const clone = (x) => JSON.parse(JSON.stringify(x));

export function buildReviewItem({
  localId,
  carId = null,
  name = null,
  ownedStars = null,
  upgradeStars = null,
  locked = false,
  evo = false,
  overclock = false,
  noEip = null,
  stats = {},
  epic = null,
  kind = 'manual_observation',
  ambiguities = [],
  conflicts = [],
  reference = null,
} = {}) {
  if (!OBSERVATION_KINDS.includes(kind)) throw new Error('Unknown observation kind');
  const identity = resolveIdentity({canonicalId: carId, a9Slug: carId, name});
  const suggestions = identity.match ? [] : suggestIdentities(name || carId || '');
  const config = reference
    ? suggestConfiguration({raw: {carId: carId || identity.match?.canonicalId, star: ownedStars ?? 1, upgStar: upgradeStars ?? 0, evo, oc: overclock, noEip}}, reference)
    : null;
  return {
    localId: localId || (carId || name || 'row') + ':' + Math.random().toString(36).slice(2, 8),
    carId: identity.match?.canonicalId || carId,
    name: identity.match?.displayName || name,
    identityMethod: identity.method,
    identityResolved: !!identity.match,
    suggestions,
    ownedStars,
    upgradeStars,
    locked: !!locked,
    evo: !!evo,
    overclock: !!overclock,
    noEip,
    stats: {
      rank: stats.rank ?? null,
      top_speed_mph: stats.top_speed_mph ?? null,
      acceleration: stats.acceleration ?? null,
      handling: stats.handling ?? null,
      nitro: stats.nitro ?? null,
    },
    epic,
    kind,
    ambiguities: [...ambiguities],
    conflicts: [...conflicts],
    referenceSuggestion: config,
    confirmed: false,
  };
}

export function reviewFromScreenshotIntake(intake, catalog = {}) {
  return (intake?.vehicles || []).map((v, i) => buildReviewItem({
    localId: `shot:${i}`,
    carId: v.canonicalId,
    name: v.displayName,
    ownedStars: v.ownedStars,
    upgradeStars: v.upgradeStars,
    locked: v.locked,
    evo: v.evo,
    overclock: v.overclock,
    noEip: v.noEip,
    stats: v,
    epic: v.epic,
    kind: v.observationKind || (intake?.provenance?.kind) || 'game_screenshot_observation',
    ambiguities: v.ambiguities || [],
    conflicts: v.catalogWarnings || [],
    reference: catalog[v.canonicalId] || null,
  }));
}

export function detectDuplicateReviews(items) {
  const byId = new Map();
  const dups = [];
  for (const item of items) {
    if (!item.carId) continue;
    if (byId.has(item.carId)) dups.push({carId: item.carId, localIds: [byId.get(item.carId), item.localId]});
    else byId.set(item.carId, item.localId);
  }
  return dups;
}

export function correctReviewItem(item, patch = {}) {
  const next = {...item, ...patch, stats: {...item.stats, ...(patch.stats || {})}};
  if (next.ownedStars != null && (!Number.isInteger(next.ownedStars) || next.ownedStars < 1 || next.ownedStars > 6)) {
    throw new Error('Invalid owned stars');
  }
  if (next.upgradeStars != null && next.ownedStars != null && next.upgradeStars > next.ownedStars) {
    throw new Error('Upgrade stars exceed owned stars');
  }
  if (patch.carId || patch.name) {
    const identity = resolveIdentity({canonicalId: next.carId, a9Slug: next.carId, name: next.name});
    next.identityResolved = !!identity.match;
    next.identityMethod = identity.method;
    next.suggestions = identity.match ? [] : suggestIdentities(next.name || next.carId || '');
    if (identity.match) {
      next.carId = identity.match.canonicalId;
      next.name = identity.match.displayName;
    }
  }
  next.confirmed = false;
  return next;
}

/**
 * Apply confirmed review rows into workspace.
 * Verified observations are never overwritten by imports or reference values.
 */
export function applyConfirmedReviews(state, items, {asVerified = false} = {}) {
  const next = clone(state);
  const dups = detectDuplicateReviews(items.filter((x) => x.confirmed));
  if (dups.length) throw new Error('Duplicate identities in confirmation set');
  for (const item of items) {
    if (!item.confirmed) continue;
    if (!item.carId || !item.name) throw new Error('Resolved identity required');
    if (!Number.isInteger(item.ownedStars) || item.ownedStars < 1) throw new Error('Owned stars required');
    const raw = {
      carId: item.carId,
      car: item.name,
      locked: !!item.locked,
      star: item.ownedStars,
      upgStar: item.upgradeStars ?? 0,
      evo: !!item.evo,
      oc: !!item.overclock,
      noEip: item.noEip === true,
    };
    let c = next.cars.find((x) => x.raw.carId === item.carId);
    if (!c) {
      c = {
        raw,
        revision: 0,
        current: null,
        status: 'missing',
        history: [],
        class: null,
        maxStars: null,
        build: 'Unknown',
        parts: {},
        evoParts: {},
        active: !raw.locked,
      };
      next.cars.push(c);
    } else {
      const sig = JSON.stringify([c.raw.star, c.raw.upgStar, c.raw.evo, c.raw.oc, c.raw.noEip, c.raw.locked]);
      const nsig = JSON.stringify([raw.star, raw.upgStar, raw.evo, raw.oc, raw.noEip, raw.locked]);
      if (sig !== nsig) {
        c.revision++;
        if (c.status === 'verified' && c.current) c.status = 'stale';
      }
      replaceOwnershipRaw(c, {...c.raw, ...raw});
      c.active = !raw.locked;
    }
    c.acquisition = {
      kind: item.kind,
      localId: item.localId,
      recorded_at: new Date().toISOString(),
      // Tracker/reference kinds stay non-verified unless user explicitly verifies later.
      auto_verified: false,
    };
    const hasStats = ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro'].some((k) => item.stats?.[k] != null);
    if (hasStats) {
      const draft = validate(item.stats, false);
      if (c.status === 'verified' && c.current) {
        // Preserve confirmed observations — store incoming as candidate only.
        c.importCandidate = {
          stats: draft,
          kind: item.kind,
          recorded: new Date().toISOString(),
          revision: c.revision,
        };
      } else if (asVerified && item.kind === 'manual_observation') {
        c.current = {
          ...validate(item.stats, true),
          recorded: new Date().toISOString(),
          source: 'manual in-game observation',
          mode: raw.evo ? 'EVO' : raw.oc ? 'Overclock' : 'Normal',
        };
        c.status = 'verified';
      } else {
        c.current = {
          ...draft,
          recorded: new Date().toISOString(),
          source: item.kind,
          mode: raw.evo ? 'EVO' : raw.oc ? 'Overclock' : 'Normal',
        };
        c.status = 'draft';
      }
    }
  }
  next.imports.push({
    at: new Date().toISOString(),
    source: {
      schema: 'garageledger-acquisition-review-1',
      confirmed: items.filter((x) => x.confirmed).map((x) => x.carId),
    },
  });
  return next;
}

/**
 * Optional effect-evidence bridge — never auto-publishes to shared catalog and is never
 * read by production calculation. Pass `observation` (stage/common/rare/epic record, see
 * effect-evidence.js) to have it schema-validated into a private, unvalidated payload.
 */
export function buildPrivateEffectEvidenceProposal({
  before,
  after,
  carId,
  gameVersion,
  attribute,
  profile,
  missingBefore,
  observation,
  shareConsent = false,
} = {}) {
  if (!shareConsent) {
    return {
      status: 'private_only',
      publishable: false,
      note: 'Sharing evidence requires separate user consent',
      payload: null,
    };
  }
  if (observation) {
    let payload;
    try {
      [payload] = validateEffectEvidence([{...observation, schema: OBSERVATION_SCHEMA}]);
    } catch (err) {
      return {
        status: 'invalid_observation',
        publishable: false,
        note: err.message,
        payload: null,
      };
    }
    return {
      status: 'consent_granted_not_published',
      publishable: false,
      note: 'Consent recorded locally; shared catalog publish remains a separate reviewed step',
      payload: {...payload, private: true},
    };
  }
  return {
    status: 'consent_granted_not_published',
    publishable: false,
    note: 'Consent recorded locally; shared catalog publish remains a separate reviewed step',
    payload: {
      carId,
      gameVersion,
      attribute,
      profile,
      missingBefore,
      before,
      after,
      standardBaselineConfirmed: false,
      modifiersInactive: false,
      private: true,
    },
  };
}
