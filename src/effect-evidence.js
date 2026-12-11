import {attributes} from './quick-config.js';

/**
 * PRIVATE, EXPERIMENTAL before/after effect observations.
 *
 * Nothing here is consumed by production calculation (`upgrade-effects`,
 * `quick-config`, refresh). Every output carries `validated: false`,
 * `experimental: true` and `productionUse: false`. Promotion into catalog
 * `epic_effects` / stage effects is a separate, reviewed acquisition step.
 *
 * Two record shapes are accepted:
 *  - legacy EIP-only records (profile + missingBefore), unchanged;
 *  - `garageledger-effect-observation-1` records covering stage | common | rare | epic
 *    transitions with an exact installed-configuration snapshot.
 */

export const OBSERVATION_SCHEMA = 'garageledger-effect-observation-1';
export const TRANSITION_KINDS = ['stage', 'common', 'rare', 'epic'];
export const EVIDENCE_SOURCE_KINDS = ['in_game_manual', 'screenshot', 'tracker_import', 'other'];

const metricKey = (a) => (a === 'top_speed' ? 'top_speed_mph' : a);
const METRIC_KEYS = attributes.map(metricKey);
const OBSERVED_KEYS = ['rank', ...METRIC_KEYS];
const nonNegInt = (x) => Number.isInteger(x) && x >= 0;
const nonEmpty = (x) => typeof x === 'string' && x.trim() !== '';
const CANONICAL_CAR_ID = /^[a-z0-9][a-z0-9._-]*$/;

function unvalidated(extra) {
  return {...extra, validated: false, experimental: true, productionUse: false};
}

function validatedGain(b, a, attribute) {
  const statKey = metricKey(attribute);
  const gain = a[statKey] - b[statKey];
  const rank = a.rank - b.rank;
  if (gain < 0 || rank < 0) throw Error('Negative gain');
  return {stat_gain: Number(gain.toFixed(8)), rank_gain: rank};
}

function completeObservation(b, a) {
  if (!b || !a
    || !OBSERVED_KEYS.every((k) => Number.isFinite(b[k]) && Number.isFinite(a[k]) && b[k] > 0 && a[k] > 0)
    || !Number.isInteger(b.rank) || !Number.isInteger(a.rank)) {
    throw Error('Complete positive observations required');
  }
}

function agree(values) {
  return values.every((x) => x === values[0]) ? values[0] : null;
}

/** Legacy EIP-only path (profile + missingBefore). Behavior preserved. */
function validateLegacy(records) {
  const groups = new Map();
  for (const r of records) {
    if (!r.carId || !r.gameVersion || !r.evidenceId || !Number.isInteger(r.profile) || r.profile < 1 || r.profile > 6
      || !attributes.includes(r.attribute) || !Number.isInteger(r.missingBefore) || r.missingBefore < 1
      || r.missingBefore > 64 || r.standardBaselineConfirmed !== true || r.modifiersInactive !== true) {
      throw Error('Invalid evidence context');
    }
    const key = JSON.stringify([r.carId, r.gameVersion, r.profile, r.attribute, r.missingBefore]);
    if (!groups.has(key)) groups.set(key, []);
    const g = groups.get(key);
    if (g.some((x) => x.evidenceId === r.evidenceId)) throw Error('Duplicate evidence ID');
    const b = r.before;
    const a = r.after;
    completeObservation(b, a);
    if (attributes.some((k) => k !== r.attribute && b[metricKey(k)] !== a[metricKey(k)])) throw Error('Other attributes changed');
    g.push({evidenceId: r.evidenceId, ...validatedGain(b, a, r.attribute)});
  }
  return [...groups].map(([key, g]) => {
    const [carId, gameVersion, profile, attribute, missingBefore] = JSON.parse(key);
    return unvalidated({
      carId,
      gameVersion,
      profile,
      attribute,
      missingBefore,
      evidence: g,
      stat_gain: agree(g.map((x) => x.stat_gain)),
      rank_gain: agree(g.map((x) => x.rank_gain)),
      status: g.length > 1 ? 'repeated_observation' : 'single_observation',
    });
  });
}

/**
 * Exact installed-configuration snapshot taken BEFORE the change:
 * every attribute must state its installed stage and common/rare/epic part counts.
 * Unknown (null/missing) values are rejected — an inexact snapshot is not evidence.
 */
function normalizeInstalledConfiguration(c) {
  if (!c || !Number.isInteger(c.profile) || c.profile < 0 || c.profile > 6 || !c.parts) {
    throw Error('Exact installed configuration required');
  }
  const parts = {};
  for (const a of attributes) {
    const p = c.parts[a];
    if (!p || !TRANSITION_KINDS.every((k) => nonNegInt(p[k]))) throw Error('Exact installed configuration required');
    parts[a] = Object.fromEntries(TRANSITION_KINDS.map((k) => [k, p[k]]));
  }
  return {profile: c.profile, parts};
}

function normalizeChangedComponent(r) {
  const c = r.changedComponent;
  if (!c || !TRANSITION_KINDS.includes(c.kind) || !Number.isInteger(c.slot) || c.slot < 1) {
    throw Error('Invalid changed component');
  }
  if (c.attribute !== r.attribute) throw Error('Changed component attribute mismatch');
  return {kind: c.kind, attribute: c.attribute, slot: c.slot};
}

function normalizeSource(s) {
  if (!s || !EVIDENCE_SOURCE_KINDS.includes(s.kind) || !nonEmpty(s.reference)) throw Error('Evidence source required');
  return {kind: s.kind, reference: s.reference.trim()};
}

function normalizeTimestamps(r) {
  const before = Date.parse(r.capturedBefore);
  const after = Date.parse(r.capturedAfter);
  if (!nonEmpty(r.capturedBefore) || !nonEmpty(r.capturedAfter) || Number.isNaN(before) || Number.isNaN(after)) {
    throw Error('Capture timestamps required');
  }
  if (after < before) throw Error('Capture timestamps out of order');
  return {capturedBefore: r.capturedBefore, capturedAfter: r.capturedAfter};
}

/**
 * Non-stage transitions (common/rare/epic) may only change the target attribute.
 * Stage transitions may change additional metrics ONLY when the record explicitly
 * declares them in `affectedAttributes`.
 */
function affectedAttributes(r, changed) {
  if (changed.kind !== 'stage') {
    if (r.affectedAttributes !== undefined) throw Error('affectedAttributes only valid for stage transitions');
    return [r.attribute];
  }
  const declared = r.affectedAttributes ?? [r.attribute];
  if (!Array.isArray(declared) || !declared.includes(r.attribute) || declared.some((a) => !attributes.includes(a))) {
    throw Error('Invalid affectedAttributes');
  }
  return attributes.filter((a) => declared.includes(a));
}

function validateObservation(r) {
  if (r.validated === true) throw Error('Experimental observations cannot be self-validated');
  if (!nonEmpty(r.evidenceId) || !nonEmpty(r.gameVersion) || !nonEmpty(r.carId) || !CANONICAL_CAR_ID.test(r.carId)
    || !attributes.includes(r.attribute) || r.standardBaselineConfirmed !== true || r.modifiersInactive !== true) {
    throw Error('Invalid evidence context');
  }
  const installed = normalizeInstalledConfiguration(r.installedConfigurationBefore);
  const changed = normalizeChangedComponent(r);
  if (changed.slot !== installed.parts[changed.attribute][changed.kind] + 1) {
    throw Error('Changed component is not the next step from the installed configuration');
  }
  const source = normalizeSource(r.evidenceSource);
  const stamps = normalizeTimestamps(r);
  const b = r.before;
  const a = r.after;
  completeObservation(b, a);
  const affected = affectedAttributes(r, changed);
  if (attributes.some((k) => !affected.includes(k) && b[metricKey(k)] !== a[metricKey(k)])) throw Error('Other attributes changed');
  const gains = validatedGain(b, a, r.attribute);
  const statChanges = {};
  for (const k of affected) {
    const d = Number((a[metricKey(k)] - b[metricKey(k)]).toFixed(8));
    if (d < 0) throw Error('Negative gain');
    statChanges[k] = d;
  }
  return {
    carId: r.carId,
    gameVersion: r.gameVersion,
    attribute: r.attribute,
    transitionKind: changed.kind,
    changedComponent: changed,
    installedConfigurationBefore: installed,
    entry: {
      evidenceId: r.evidenceId,
      ...gains,
      stat_changes: statChanges,
      rank: {before: b.rank, after: a.rank},
      before: {...b},
      after: {...a},
      evidenceSource: source,
      ...stamps,
    },
  };
}

function validateObservations(records) {
  const groups = new Map();
  const seen = new Set();
  for (const r of records) {
    const n = validateObservation(r);
    if (seen.has(`${n.carId}\u0000${r.evidenceId}`)) throw Error('Duplicate evidence ID');
    seen.add(`${n.carId}\u0000${r.evidenceId}`);
    const key = JSON.stringify([n.carId, n.gameVersion, n.attribute, n.changedComponent, n.installedConfigurationBefore]);
    if (!groups.has(key)) groups.set(key, {n, entries: []});
    groups.get(key).entries.push(n.entry);
  }
  return [...groups.values()].map(({n, entries}) => unvalidated({
    schema: OBSERVATION_SCHEMA,
    carId: n.carId,
    gameVersion: n.gameVersion,
    attribute: n.attribute,
    transitionKind: n.transitionKind,
    changedComponent: n.changedComponent,
    installedConfigurationBefore: n.installedConfigurationBefore,
    evidence: entries,
    stat_gain: agree(entries.map((x) => x.stat_gain)),
    rank_gain: agree(entries.map((x) => x.rank_gain)),
    status: entries.length > 1 ? 'repeated_observation' : 'single_observation',
  }));
}

/**
 * Validate private observations. Evidence is scoped to a particular car, game version
 * and (for v1 observations) exact installed configuration + changed component; it is
 * never promoted to a global uniform-effect assertion and `validated` is always false.
 */
export function validateEffectEvidence(records) {
  const isObs = (r) => r?.schema === OBSERVATION_SCHEMA;
  if (records.some(isObs) && !records.every(isObs)) throw Error('Cannot mix observation schemas');
  return records.length && isObs(records[0]) ? validateObservations(records) : validateLegacy(records);
}
