/**
 * Stage I3d — versioned personal catalog_overlays validation and application.
 * Applies during pins-v1 hydration only. Never writes performance_catalog_payloads.
 * Never consults evo_reference_pointers.
 *
 * Precedence (expand order):
 *   1. Immutable performance release trees (pins)
 *   2. catalog_overlays (this module) — mutates provider rows before resolvers
 *   3. Provider Prefer / performance_source — chooses among conflict alternatives
 *   4. cars[].raw.manual_performance / performance_corrections — personal display overrides
 *
 * Stale base_sha256 → withhold (keep overlay entry; do not apply; do not drop).
 * Malformed / incompatible / conflicting → fail closed.
 */
import {stableStringify} from './shell-chrome.js';
import {
  applyStarMetricOverlay,
  remergeProviderPair,
} from './reference-star-metric-overlay.js';

export const CATALOG_OVERLAY_ENGINE = 'catalog-overlays-v1';
export const ALLOWED_BASE_PROVIDERS = Object.freeze(['asec', 'a9garage', 'merged']);
export const ALLOWED_SURGICAL_METRICS = Object.freeze([
  'rank',
  'nitro',
  'top_speed_mph',
  'acceleration',
  'handling',
]);

export class CatalogOverlayError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [status]
   */
  constructor(code, message, status = 409) {
    super(message);
    this.name = 'CatalogOverlayError';
    this.code = code;
    this.status = status;
  }
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function overlayError(code, message, status = 400) {
  return new CatalogOverlayError(code, message, status);
}

/** Browser-safe SHA-256 hex of stableStringify(value). */
export async function providerRowContentSha256(row) {
  const text = stableStringify(row ?? null);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle?.digest) {
    throw overlayError(
      'UNSUPPORTED_OVERLAY_CONFIGURATION',
      'crypto.subtle unavailable for overlay base_sha256 verification',
      500,
    );
  }
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  let hex = '';
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

function viewKeyForProvider(baseProvider) {
  if (baseProvider === 'a9garage') return 'a9';
  if (baseProvider === 'asec') return 'asec';
  if (baseProvider === 'merged') return 'merged';
  return null;
}

function readStarMetric(row, stars, metric) {
  if (!isPlainObject(row)) return null;
  const profiles = row.raw?.star_profiles ?? row.star_profiles;
  const profile = profiles?.[stars] ?? profiles?.[String(stars)] ?? null;
  const value = profile?.stats?.[metric];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Patch one allowlisted star metric onto a provider row (raw-preferring). */
function writeStarMetric(row, stars, metric, value) {
  const next = structuredClone(row);
  const patchProfiles = (target) => {
    if (!isPlainObject(target?.star_profiles)) return false;
    const key = String(stars);
    const existing = target.star_profiles[stars] ?? target.star_profiles[key];
    if (!isPlainObject(existing?.stats)) {
      throw overlayError(
        'OVERLAY_INCOMPATIBLE',
        `star_profiles[${stars}].stats missing; refusing partial create`,
        409,
      );
    }
    const stats = {...existing.stats, [metric]: value};
    const written = {...existing, stats};
    target.star_profiles[stars] = written;
    target.star_profiles[key] = written;
    return true;
  };
  const patchedRaw = isPlainObject(next.raw) && isPlainObject(next.raw.star_profiles)
    ? patchProfiles(next.raw)
    : false;
  if (!patchedRaw && !patchProfiles(next)) {
    throw overlayError(
      'OVERLAY_INCOMPATIBLE',
      `star_profiles[${stars}].stats missing; refusing partial create`,
      409,
    );
  }
  return next;
}

function rematchAsecA9(views, carId, nextCatalog) {
  const asecRow = views.asec?.[carId] ?? null;
  const a9Row = views.a9?.[carId] ?? null;
  const rematched = asecRow && a9Row
    ? remergeProviderPair(asecRow, a9Row, {carId})
    : (asecRow || a9Row);
  if (rematched) {
    views.merged = {...views.merged, [carId]: rematched};
    return {...nextCatalog, [carId]: rematched};
  }
  return nextCatalog;
}

/**
 * Reject unknown patch paths outside allowlisted star_profiles stats.
 * @param {object} patch
 * @param {string} carId
 */
function assertAllowlistedPatch(patch, carId) {
  if (!isPlainObject(patch)) {
    throw overlayError(
      'UNSUPPORTED_OVERLAY_CONFIGURATION',
      `catalog_overlays[${carId}].patch must be a plain object`,
    );
  }
  const walk = (node, path) => {
    if (!isPlainObject(node)) return;
    for (const [key, value] of Object.entries(node)) {
      const next = path ? `${path}.${key}` : key;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}] rejects dangerous patch path ${next}`,
        );
      }
      if (isPlainObject(value)) walk(value, next);
    }
  };
  walk(patch, '');
  // Bare patches must only touch star_profiles stats metrics (required, non-empty).
  const rawProfiles = patch.raw?.star_profiles ?? patch.star_profiles;
  if (!isPlainObject(rawProfiles) || Object.keys(rawProfiles).length === 0) {
    throw overlayError(
      'UNSUPPORTED_OVERLAY_CONFIGURATION',
      `catalog_overlays[${carId}] patch must include non-empty star_profiles`,
    );
  }
  for (const [starKey, profile] of Object.entries(rawProfiles)) {
    if (!/^\d+$/.test(String(starKey))) {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}] invalid star key ${starKey}`,
      );
    }
    if (!isPlainObject(profile?.stats) || Object.keys(profile.stats).length === 0) {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}] star_profiles[${starKey}].stats required`,
      );
    }
    for (const metric of Object.keys(profile.stats)) {
      if (!ALLOWED_SURGICAL_METRICS.includes(metric)) {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}] metric ${metric} is not allowlisted`,
        );
      }
    }
  }
  const keys = Object.keys(patch).filter((k) => k !== 'raw' && k !== 'star_profiles');
  if (keys.length) {
    throw overlayError(
      'UNSUPPORTED_OVERLAY_CONFIGURATION',
      `catalog_overlays[${carId}] patch fields not allowlisted: ${keys.join(',')}`,
    );
  }
}

/**
 * Validate catalog_overlays map. Fail closed on malformed / unsupported engines.
 * @param {unknown} overlays
 * @returns {object|null}
 */
export function validateCatalogOverlays(overlays) {
  if (overlays == null) return null;
  if (!isPlainObject(overlays)) {
    throw overlayError(
      'UNSUPPORTED_OVERLAY_CONFIGURATION',
      'catalog_overlays must be a plain object when present',
    );
  }
  for (const [carId, entry] of Object.entries(overlays)) {
    if (typeof carId !== 'string' || !carId) {
      throw overlayError('UNSUPPORTED_OVERLAY_CONFIGURATION', 'overlay carId required');
    }
    if (!isPlainObject(entry)) {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}] must be a plain object`,
      );
    }
    if (entry.apply === true || entry.applied === true) {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}] must not set apply/applied flags; application is deterministic during pins expand`,
      );
    }
    if (entry.engine != null
      && entry.engine !== CATALOG_OVERLAY_ENGINE
      && entry.engine !== 'deferred-i3d') {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}].engine ${JSON.stringify(entry.engine)} is unsupported`,
      );
    }
    if (!ALLOWED_BASE_PROVIDERS.includes(entry.base_provider)) {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}].base_provider must be asec|a9garage|merged`,
      );
    }
    if (typeof entry.base_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.base_sha256)) {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}].base_sha256 required (64-hex)`,
      );
    }
    if (!isPlainObject(entry.provenance)) {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}].provenance required`,
      );
    }
    const surgical = entry.provenance.surgical;
    if (surgical != null) {
      if (!isPlainObject(surgical)) {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}].provenance.surgical must be an object`,
        );
      }
      // Surgical corrections bind to a provider identity; merged is derived via rematch.
      if (entry.base_provider === 'merged') {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}] surgical overlays require base_provider asec|a9garage (merged is derived)`,
        );
      }
      if (!Number.isInteger(surgical.stars) || surgical.stars < 1) {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}] surgical.stars required`,
        );
      }
      if (!ALLOWED_SURGICAL_METRICS.includes(surgical.metric)) {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}] surgical.metric not allowlisted`,
        );
      }
      if (typeof surgical.oldValue !== 'number' || typeof surgical.newValue !== 'number') {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}] surgical oldValue/newValue required`,
        );
      }
      if (surgical.oldValue === surgical.newValue) {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}] surgical oldValue and newValue must differ`,
        );
      }
    } else if (entry.patch) {
      assertAllowlistedPatch(entry.patch, carId);
    } else {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}] requires provenance.surgical or allowlisted patch`,
      );
    }
    // Companion patch (if any) must stay allowlisted even when surgical is present.
    if (isPlainObject(entry.patch)) {
      assertAllowlistedPatch(entry.patch, carId);
    }
    // Conflicting: surgical + patch that targets a different metric value
    if (surgical && isPlainObject(entry.patch)) {
      const patchStats = entry.patch.raw?.star_profiles?.[surgical.stars]?.stats
        ?? entry.patch.raw?.star_profiles?.[String(surgical.stars)]?.stats
        ?? entry.patch.star_profiles?.[surgical.stars]?.stats
        ?? entry.patch.star_profiles?.[String(surgical.stars)]?.stats;
      if (isPlainObject(patchStats) && Object.prototype.hasOwnProperty.call(patchStats, surgical.metric)) {
        if (patchStats[surgical.metric] !== surgical.newValue) {
          throw overlayError(
            'OVERLAY_CONFLICT',
            `catalog_overlays[${carId}] surgical and patch disagree on ${surgical.metric}`,
            409,
          );
        }
      }
    }
  }
  return overlays;
}

/**
 * Apply validated overlays to catalogViews. Stale → withhold (listed in result).
 * @param {object} catalogViews
 * @param {object|null|undefined} overlays
 * @param {object} [catalog]
 * @returns {Promise<{catalogViews: object, catalog: object|undefined, applied: string[], stale: string[], already_incorporated: string[]}>}
 */
export async function applyCatalogOverlays(catalogViews, overlays, catalog = null) {
  const validated = validateCatalogOverlays(overlays);
  if (validated == null) {
    return {
      catalogViews,
      catalog: catalog ?? undefined,
      applied: [],
      stale: [],
      already_incorporated: [],
    };
  }
  if (!isPlainObject(catalogViews)) {
    throw overlayError('UNSUPPORTED_OVERLAY_CONFIGURATION', 'catalogViews required to apply overlays', 409);
  }

  let views = {
    asec: {...(catalogViews.asec || {})},
    a9: {...(catalogViews.a9 || {})},
    merged: {...(catalogViews.merged || {})},
    ...(isPlainObject(catalogViews.a9garage) ? {a9garage: {...catalogViews.a9garage}} : {}),
  };
  let nextCatalog = isPlainObject(catalog) ? {...catalog} : (isPlainObject(catalogViews.merged) ? {...catalogViews.merged} : {});
  const applied = [];
  const stale = [];
  const already_incorporated = [];

  for (const [carId, entry] of Object.entries(validated)) {
    const viewKey = viewKeyForProvider(entry.base_provider);
    const targetMap = views[viewKey];
    const row = targetMap?.[carId];
    if (!isPlainObject(row)) {
      throw overlayError(
        'OVERLAY_INCOMPATIBLE',
        `catalog_overlays[${carId}] target ${entry.base_provider} row missing`,
        409,
      );
    }
    if (row.car_id != null && row.car_id !== carId) {
      throw overlayError(
        'OVERLAY_INCOMPATIBLE',
        `catalog_overlays[${carId}] vehicle identity mismatch (row.car_id=${row.car_id})`,
        409,
      );
    }

    const actualSha = await providerRowContentSha256(row);
    if (actualSha !== entry.base_sha256) {
      // Newer release already differs — withhold without dropping the overlay entry.
      stale.push(carId);
      continue;
    }

    const surgical = entry.provenance?.surgical;
    if (surgical) {
      const current = readStarMetric(row, surgical.stars, surgical.metric);
      if (current === surgical.newValue) {
        already_incorporated.push(carId);
        continue;
      }
      if (current !== surgical.oldValue) {
        throw overlayError(
          'OVERLAY_INCOMPATIBLE',
          `catalog_overlays[${carId}] ${surgical.metric} is ${current}, expected oldValue ${surgical.oldValue}`,
          409,
        );
      }
      if (viewKey === 'a9') {
        // A9 path uses the shared surgical helper (provenance + rematch).
        const {state} = applyStarMetricOverlay({
          catalog: nextCatalog,
          catalogViews: views,
        }, {
          carId,
          stars: surgical.stars,
          metric: surgical.metric,
          oldValue: surgical.oldValue,
          newValue: surgical.newValue,
          providerView: 'a9',
          provenance: {
            kind: entry.provenance.kind,
            at: entry.provenance.at,
            note: entry.provenance.note,
          },
        });
        views = state.catalogViews;
        nextCatalog = state.catalog;
      } else if (viewKey === 'asec') {
        // Patch ASEC, then rematch against unchanged A9 (not ASEC-vs-ASEC).
        let patched = writeStarMetric(row, surgical.stars, surgical.metric, surgical.newValue);
        if (isPlainObject(entry.provenance)) {
          patched = {
            ...patched,
            raw: {
              ...(patched.raw || {}),
              surgical_overlays: [
                ...((patched.raw?.surgical_overlays) || []),
                {
                  car_id: carId,
                  stars: surgical.stars,
                  metric: surgical.metric,
                  old_value: current,
                  new_value: surgical.newValue,
                  provider: 'asec',
                  kind: entry.provenance.kind,
                  at: entry.provenance.at,
                  note: entry.provenance.note,
                },
              ],
            },
          };
        }
        views.asec = {...views.asec, [carId]: patched};
        nextCatalog = rematchAsecA9(views, carId, nextCatalog);
      } else {
        throw overlayError(
          'UNSUPPORTED_OVERLAY_CONFIGURATION',
          `catalog_overlays[${carId}] surgical overlays require base_provider asec|a9garage`,
        );
      }
      applied.push(carId);
      continue;
    }

    // Generic allowlisted patch: deep-merge star_profiles stats only, then rematch.
    const patchProfiles = entry.patch?.raw?.star_profiles ?? entry.patch?.star_profiles;
    if (!isPlainObject(patchProfiles)) {
      throw overlayError(
        'UNSUPPORTED_OVERLAY_CONFIGURATION',
        `catalog_overlays[${carId}] patch must include star_profiles stats`,
      );
    }
    let patched = structuredClone(row);
    const writeInto = isPlainObject(patched.raw?.star_profiles) ? patched.raw : patched;
    for (const [starKey, profile] of Object.entries(patchProfiles)) {
      const existing = writeInto.star_profiles[starKey] ?? writeInto.star_profiles[Number(starKey)];
      if (!isPlainObject(existing?.stats)) {
        throw overlayError(
          'OVERLAY_INCOMPATIBLE',
          `catalog_overlays[${carId}] cannot patch missing star_profiles[${starKey}].stats`,
          409,
        );
      }
      const stats = {...existing.stats, ...profile.stats};
      const written = {...existing, stats};
      writeInto.star_profiles[starKey] = written;
      if (/^\d+$/.test(starKey)) writeInto.star_profiles[Number(starKey)] = written;
    }
    views[viewKey] = {...views[viewKey], [carId]: patched};
    if (viewKey === 'a9' && isPlainObject(views.a9garage)) {
      views.a9garage = {...views.a9garage, [carId]: patched};
    }
    if (viewKey === 'a9' || viewKey === 'asec') {
      const asecRow = views.asec?.[carId] ?? null;
      const a9Row = views.a9?.[carId] ?? null;
      const rematched = asecRow && a9Row
        ? remergeProviderPair(asecRow, a9Row, {carId})
        : patched;
      if (rematched) {
        views.merged = {...views.merged, [carId]: rematched};
        nextCatalog = {...nextCatalog, [carId]: rematched};
      }
    } else if (viewKey === 'merged') {
      views.merged = {...views.merged, [carId]: patched};
      nextCatalog = {...nextCatalog, [carId]: patched};
    }
    applied.push(carId);
  }

  return {
    catalogViews: views,
    catalog: nextCatalog,
    applied,
    stale,
    already_incorporated,
  };
}
