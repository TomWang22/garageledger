/**
 * Account-independent garage onboarding.
 * Separates shared reference catalog use from private player ownership.
 * A9Garage JSON remains optional Path A — never required for core use.
 */
import {empty, ingest, metrics, removeOmittedRosterCars, replaceRosterOwnership, validate} from './model.js';
import {resolveIdentity, suggestIdentities} from './identity-map.js';
import {epicCapBlockReason, knownEpicCapsAt} from './owned-star-slot-limits.js';
import {preview} from './quick-config.js';

export const ONBOARDING_PATHS = ['a9garage_json', 'screenshot_intake', 'catalog_build'];
export const CLASSES = ['D', 'C', 'B', 'A', 'S'];
export const PRESETS = ['stock', 'intermediate', 'fully_upgraded', 'no_eip', 'custom'];

const clone = (x) => JSON.parse(JSON.stringify(x));
const int = (x) => Number.isInteger(x) && x >= 0;

export function searchCatalog(catalog, {query = '', carClass = 'All'} = {}) {
  const q = String(query || '').trim().toLowerCase();
  return Object.values(catalog || {})
    .filter((r) => r && r.car_id && r.name)
    .filter((r) => carClass === 'All' || r.class === carClass || r.raw?.class === carClass)
    .filter((r) => !q || r.car_id.includes(q) || String(r.name).toLowerCase().includes(q))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/**
 * Build a player ownership draft from a reference catalog car.
 * Owned stars are independent of upgrade profile.
 */
export function catalogSelectionDraft(reference, {
  ownedStars = 1,
  upgradeProfile = 0,
  locked = false,
  preset = 'stock',
  evo = false,
  overclock = false,
  noEip = false,
  current = null,
  source = 'catalog_onboarding',
} = {}) {
  if (!reference?.car_id || !reference?.name) throw new Error('Catalog vehicle required');
  const maxStars = reference.max_stars ?? reference.raw?.max_stars ?? null;
  if (!int(ownedStars) || ownedStars < 1 || ownedStars > 6) throw new Error('Invalid owned stars');
  if (maxStars != null && ownedStars > maxStars) throw new Error('Owned stars exceed catalog maximum');
  if (!int(upgradeProfile) || upgradeProfile > ownedStars) throw new Error('Upgrade profile exceeds owned stars');
  if (!PRESETS.includes(preset)) throw new Error('Unknown preset');

  let profile = upgradeProfile;
  let flagNoEip = !!noEip;
  if (preset === 'stock') profile = 0;
  if (preset === 'fully_upgraded') profile = ownedStars;
  if (preset === 'intermediate') {
    if (ownedStars < 2) throw new Error('Intermediate preset requires at least 2 owned stars');
    profile = Math.max(1, Math.min(ownedStars - 1, upgradeProfile || Math.floor(ownedStars / 2)));
  }
  if (preset === 'no_eip') {
    // Fully upgraded through owned stars with EIP slots treated as missing/absent.
    profile = ownedStars;
    flagNoEip = true;
  }

  // Null when a cap at this profile is unknown or in conflict; never an empty "no slots" map.
  const epic = profile > 0 ? knownEpicCapsAt(reference, profile) : null;

  return {
    carId: reference.car_id,
    car: reference.name,
    locked: !!locked,
    star: ownedStars,
    upgStar: profile,
    evo: !!evo,
    oc: !!overclock,
    noEip: flagNoEip,
    class: reference.class ?? reference.raw?.class ?? null,
    maxStars,
    epicRequirements: epic,
    epicRequirementsBlock: profile > 0 && !epic ? epicCapBlockReason(reference, profile) : null,
    preset,
    source,
    current: current ? validate(current, false) : null,
    provenance: {
      path: 'catalog_build',
      reference_release: reference.release_id ?? null,
      reference_provider: reference.provider ?? reference.raw?.provider ?? null,
      recorded_at: new Date().toISOString(),
    },
  };
}

export function applyCatalogSelections(state, drafts, {replaceRoster = false} = {}) {
  if (!Array.isArray(drafts) || !drafts.length) throw new Error('Select at least one vehicle');
  const next = clone(state || empty());
  const seen = new Set();
  for (const d of drafts) {
    if (!d?.carId || seen.has(d.carId)) throw new Error('Duplicate or invalid selection: ' + (d?.carId || '?'));
    seen.add(d.carId);
    const raw = {
      carId: d.carId,
      car: d.car,
      locked: !!d.locked,
      star: d.star,
      upgStar: d.upgStar,
      evo: !!d.evo,
      oc: !!d.oc,
      noEip: !!d.noEip,
    };
    let c = next.cars.find((x) => x.raw.carId === d.carId);
    if (!c) {
      c = {
        raw,
        revision: 0,
        current: null,
        status: 'missing',
        history: [],
        class: d.class ?? null,
        maxStars: d.maxStars ?? null,
        build: 'Unknown',
        parts: {},
        evoParts: {},
        active: !d.locked,
        onboarding: d.provenance || {path: 'catalog_build'},
      };
      next.cars.push(c);
    } else {
      // Never destroy confirmed observations on catalog re-add.
      const sigChanged = JSON.stringify([c.raw.star, c.raw.upgStar, c.raw.evo, c.raw.oc, c.raw.noEip, c.raw.locked])
        !== JSON.stringify([raw.star, raw.upgStar, raw.evo, raw.oc, raw.noEip, raw.locked]);
      if (sigChanged) {
        c.revision++;
        if (c.current && c.status === 'verified') c.status = 'stale';
      }
      replaceRosterOwnership(c, {...c.raw, ...raw});
      if (d.class && !c.class) c.class = d.class;
      if (d.maxStars != null && (c.maxStars == null || d.maxStars >= c.raw.star)) c.maxStars = d.maxStars;
      c.onboarding = d.provenance || c.onboarding;
    }
    if (d.current && !c.current) {
      c.current = {
        ...d.current,
        recorded: new Date().toISOString(),
        source: 'onboarding_manual_draft',
        mode: raw.evo ? 'EVO' : raw.oc ? 'Overclock' : 'Normal',
      };
      c.status = 'draft';
    }
  }
  if (replaceRoster) removeOmittedRosterCars(next.cars, seen);
  next.imports.push({
    at: new Date().toISOString(),
    source: {
      schema: 'garageledger-onboarding-catalog-1',
      path: 'catalog_build',
      car_ids: [...seen],
      ...(replaceRoster && {replaceRoster: true}),
    },
  });
  return next;
}

/** Preview JSON import without applying. */
export function previewJsonImport(state, doc) {
  const next = ingest(clone(state || empty()), doc);
  const active = next.cars.filter((c) => c.active);
  const preserved = active.filter((c) => {
    const prev = (state?.cars || []).find((x) => x.raw.carId === c.raw.carId);
    return prev?.status === 'verified' && prev.current && c.current
      && metrics.every(([k]) => prev.current[k] === c.current[k]);
  }).length;
  const verifiedIntact = (state?.cars || [])
    .filter((c) => c.status === 'verified' && c.current)
    .every((prev) => {
      const cur = next.cars.find((x) => x.raw.carId === prev.raw.carId);
      if (!cur || !cur.current) return false;
      return metrics.every(([k]) => prev.current[k] === cur.current[k]);
    });
  return {
    state: next,
    active: active.length,
    preservedObservations: preserved,
    verifiedIntact,
    path: doc.schema === 'garageledger-1' ? 'backup' : 'a9garage_json',
  };
}

export function suggestConfiguration(car, reference) {
  if (!reference) return {available: false, reason: 'Reference missing'};
  const owned = car.raw?.star ?? car.star;
  const profile = car.raw?.upgStar ?? 0;
  let missing = {};
  if (car.raw?.noEip && profile > 0) {
    const caps = knownEpicCapsAt(reference, profile);
    if (!caps) {
      const reason = epicCapBlockReason(reference, profile);
      return {available: false, reason, ownedStars: owned, upgradeProfile: profile, stats: null, issues: [reason]};
    }
    missing = {...caps};
  }
  const result = preview(
    {raw: {carId: car.raw?.carId || car.carId, star: owned, upgStar: profile, evo: car.raw?.evo, oc: car.raw?.oc}},
    reference,
    profile,
    missing,
  );
  return {
    available: Object.values(result.stats).some((v) => typeof v === 'number'),
    ownedStars: owned,
    upgradeProfile: profile,
    stats: result.stats,
    fieldStatus: result.fieldStatus,
    issues: result.issues,
    lockedSlots: result.lockedSlots,
    slots: result.slots,
    provenance: result.provenance,
  };
}

export function resolveOnboardingIdentity({carId, name, asecId} = {}) {
  const resolved = resolveIdentity({canonicalId: carId, a9Slug: carId, name, asecId});
  return {
    resolved: !!resolved.match,
    method: resolved.method,
    match: resolved.match,
    suggestions: resolved.match ? [] : suggestIdentities(name || carId || ''),
  };
}
