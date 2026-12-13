/**
 * Stage E: versioned EVO reference catalog releases.
 *
 * The normalized Stage A document is split into one release per source provider
 * (`asec-evo`, `a9garage-evo`). Each release is published as catalog rows
 * (car_versions.raw for vehicle-level data, evo_parts for components) and can be
 * reassembled losslessly per car. ASEC and A9Garage bundles are never merged;
 * cross-source compatibility is recomputed for whichever pair of releases is
 * loaded. Pure module — hashing and SQL live in server/evo-catalog-store.mjs.
 */
import {
  A9_ONLY_REFERENCE_POLICIES,
  CROSS_SOURCE_SPLIT_NOTES,
  EVO_CATEGORY_TO_DB,
  EVO_REFERENCE_SCHEMA_VERSION,
  EVO_SOURCE_CATEGORIES,
  compareSourceBundles,
  parseEvoReferenceDocument,
} from './evo-reference.js';

export const EVO_RELEASE_SCHEMA_VERSION = 'garageledger-evo-release-1';
export const EVO_RELEASE_KIND = 'evo_reference';

export const EVO_RELEASE_PROVIDERS = Object.freeze({
  asec: 'asec-evo',
  a9garage: 'a9garage-evo',
});
export const EVO_RELEASE_PROVIDER_IDS = Object.freeze(Object.values(EVO_RELEASE_PROVIDERS));
export const EVO_SOURCE_PROVIDERS = Object.freeze(Object.keys(EVO_RELEASE_PROVIDERS));

/** Withheld-reference reason codes surfaced by the loader / resolver. */
export const EVO_RELEASE_UNAVAILABLE = 'evo_reference_release_unavailable';
export const EVO_RELEASE_VEHICLE_MISSING = 'evo_reference_release_vehicle_missing';

const AUTHORIZED_SOURCE_KEY = Object.freeze({asec: 'asec_evo', a9garage: 'a9_evo'});

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (object(value)) {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

export function releaseProviderForSource(source) {
  switch (source) {
    case 'asec':
    case 'a9garage':
      return EVO_RELEASE_PROVIDERS[source];
    default:
      throw new Error(`Unknown EVO source provider: ${source}`);
  }
}

export function sourceForReleaseProvider(releaseProvider) {
  switch (releaseProvider) {
    case 'asec-evo':
      return 'asec';
    case 'a9garage-evo':
      return 'a9garage';
    default:
      return null;
  }
}

function validateVehicle(vehicle, source) {
  const where = `${source}:${vehicle?.car_id ?? '?'}`;
  if (!object(vehicle) || typeof vehicle.car_id !== 'string' || !vehicle.car_id) {
    throw new Error(`EVO release vehicle identity missing (${where})`);
  }
  if (vehicle.schema !== EVO_REFERENCE_SCHEMA_VERSION) throw new Error(`Unsupported vehicle schema (${where})`);
  if (vehicle.provider !== source) throw new Error(`Bundle provider ${vehicle.provider} filed under ${source} (${where})`);
  if (!object(vehicle.stock) || !Array.isArray(vehicle.archetypes) || !object(vehicle.parts)) {
    throw new Error(`EVO release vehicle incomplete (${where})`);
  }
  for (const category of EVO_SOURCE_CATEGORIES) {
    const list = vehicle.parts[category];
    if (!Array.isArray(list)) throw new Error(`EVO release missing parts.${category} (${where})`);
    const seen = new Set();
    for (const part of list) {
      if (typeof part?.id !== 'string' || !part.id) throw new Error(`EVO part id missing in ${category} (${where})`);
      if (seen.has(part.id)) throw new Error(`Duplicate EVO part ${category}:${part.id} (${where})`);
      seen.add(part.id);
    }
  }
  for (const category of Object.keys(vehicle.parts)) {
    if (!EVO_SOURCE_CATEGORIES.includes(category)) throw new Error(`Unknown EVO category ${category} (${where})`);
  }
}

/**
 * Release content hashed for the sha256 fingerprint. Deterministic: sorted-key
 * JSON over the provider slice only (vehicle bundles + identity fields).
 */
export function evoReleaseContent(release) {
  return canonical({
    schema: EVO_RELEASE_SCHEMA_VERSION,
    reference_schema: EVO_REFERENCE_SCHEMA_VERSION,
    provider: release.provider,
    source_provider: release.source_provider,
    acquired_at: release.acquired_at,
    vehicles: release.vehicles,
  });
}

export function evoReleaseContentBytes(release) {
  return JSON.stringify(evoReleaseContent(release));
}

/**
 * Slice one source provider out of a normalized Stage A document.
 * The release `version` is the acquisition stamp so persisted selections keep
 * matching `bundle.acquisition.acquired_at` across catalog reloads.
 */
export function buildEvoProviderRelease(doc, source, {sourceDocumentSha256 = null, sourceDocumentName = null} = {}) {
  parseEvoReferenceDocument(doc);
  const provider = releaseProviderForSource(source);
  const acquiredAt = doc.acquired_at;
  if (typeof acquiredAt !== 'string' || Number.isNaN(Date.parse(acquiredAt))) {
    throw new Error('EVO reference document acquired_at must be ISO-8601');
  }
  if (doc.redistribution_authorized === true) {
    throw new Error('EVO reference document claims redistribution authorization; refusing without separate attestation');
  }
  const vehicles = (doc.vehicles ?? [])
    .map((row) => row?.bundles?.[source] ?? null)
    .filter(Boolean)
    .map(clone)
    .sort((a, b) => a.car_id.localeCompare(b.car_id));
  if (!vehicles.length) throw new Error(`No ${source} EVO bundles in reference document`);
  const ids = new Set();
  for (const vehicle of vehicles) {
    validateVehicle(vehicle, source);
    if (ids.has(vehicle.car_id)) throw new Error(`Duplicate ${source} bundle for ${vehicle.car_id}`);
    ids.add(vehicle.car_id);
  }

  const authorized = doc.authorized_sources?.[AUTHORIZED_SOURCE_KEY[source]] ?? null;
  const sourceUrl = authorized?.url ?? authorized?.pattern ?? vehicles[0].acquisition?.source_url ?? null;
  if (typeof sourceUrl !== 'string' || !/^https:\/\//.test(sourceUrl)) {
    throw new Error(`EVO ${source} source_url must be HTTPS`);
  }
  const carIds = vehicles.map((vehicle) => vehicle.car_id);
  const partCount = vehicles.reduce(
    (sum, vehicle) => sum + EVO_SOURCE_CATEGORIES.reduce((n, category) => n + vehicle.parts[category].length, 0),
    0,
  );

  return {
    schema: EVO_RELEASE_SCHEMA_VERSION,
    kind: EVO_RELEASE_KIND,
    provider,
    source_provider: source,
    version: acquiredAt,
    acquired_at: acquiredAt,
    source_url: sourceUrl,
    vehicles,
    provenance: {
      schema: EVO_RELEASE_SCHEMA_VERSION,
      reference_schema: EVO_REFERENCE_SCHEMA_VERSION,
      source_provider: source,
      acquired_at: acquiredAt,
      authorized_source: clone(authorized),
      cache_policy: doc.cache_policy ?? null,
      source_document: {
        name: sourceDocumentName,
        sha256: sourceDocumentSha256,
        schema: doc.schema,
      },
      redistribution_authorized: false,
      vehicle_count: vehicles.length,
      part_count: partCount,
      car_ids: carIds,
      a9_only_car_ids: vehicles.filter((vehicle) => vehicle.eligibility?.a9_only === true).map((v) => v.car_id),
      gated_car_ids: carIds.filter((carId) => A9_ONLY_REFERENCE_POLICIES[carId]?.allow_reference_selection === false),
      cross_source_split_car_ids: CROSS_SOURCE_SPLIT_NOTES
        .map((note) => note.car_id)
        .filter((carId) => ids.has(carId)),
      fingerprint: {
        algorithm: 'sha256',
        canonicalization: 'sorted-key JSON of {schema, reference_schema, provider, source_provider, acquired_at, vehicles}',
      },
    },
  };
}

/** Split every source present in the document into separate releases. */
export function buildEvoReleases(doc, sources = EVO_SOURCE_PROVIDERS, options = {}) {
  return sources.map((source) => buildEvoProviderRelease(doc, source, options));
}

/**
 * Catalog rows for one release. `car_versions` keep class/stars/stats null and
 * evo_supported null so EVO publication never promotes cohort capability.
 */
export function evoReleaseRows(release) {
  const cars = [];
  const carVersions = [];
  const parts = [];
  for (const vehicle of release.vehicles) {
    const {parts: vehicleParts, ...vehicleLevel} = vehicle;
    cars.push({car_id: vehicle.car_id, name: vehicle.name ?? vehicle.car_id});
    carVersions.push({
      car_id: vehicle.car_id,
      raw: {
        schema: EVO_RELEASE_SCHEMA_VERSION,
        kind: EVO_RELEASE_KIND,
        provider: release.provider,
        vehicle: vehicleLevel,
      },
    });
    for (const category of EVO_SOURCE_CATEGORIES) {
      vehicleParts[category].forEach((part, position) => {
        parts.push({
          car_id: vehicle.car_id,
          part_id: `${release.source_provider}:${category}:${part.id}`,
          category: EVO_CATEGORY_TO_DB[category],
          source_category: category,
          position,
          name: part.name ?? part.id,
          effects: part.effects ?? {},
          raw: {
            schema: EVO_RELEASE_SCHEMA_VERSION,
            provider: release.source_provider,
            source_category: category,
            part,
          },
        });
      });
    }
  }
  return {cars, carVersions, parts};
}

/** Reassemble the normalized bundle from stored rows (inverse of evoReleaseRows). */
export function evoVehicleFromRows(carVersionRaw, partRows) {
  const vehicleLevel = carVersionRaw?.vehicle;
  if (!object(vehicleLevel)) throw new Error('EVO car_version raw.vehicle missing');
  const parts = Object.fromEntries(EVO_SOURCE_CATEGORIES.map((category) => [category, []]));
  const ordered = [...partRows].sort((a, b) => {
    const ca = EVO_SOURCE_CATEGORIES.indexOf(a.source_category);
    const cb = EVO_SOURCE_CATEGORIES.indexOf(b.source_category);
    return ca - cb || (a.position ?? 0) - (b.position ?? 0);
  });
  for (const row of ordered) {
    if (!EVO_SOURCE_CATEGORIES.includes(row.source_category)) {
      throw new Error(`EVO part row has unknown source_category ${row.source_category}`);
    }
    parts[row.source_category].push(clone(row.raw?.part));
  }
  return {...clone(vehicleLevel), parts};
}

export function evoReleaseIdentity(release) {
  return {
    release_id: String(release.id),
    provider: release.provider,
    version: release.version,
    sha256: release.sha256,
    imported_at: release.imported_at ?? null,
  };
}

/** Bundle annotated with the release it was loaded from (selection pinning). */
export function attachEvoReleaseIdentity(vehicle, release) {
  const identity = evoReleaseIdentity(release);
  return {
    ...vehicle,
    acquisition: {
      ...(vehicle.acquisition ?? {}),
      release_id: identity.release_id,
      release_provider: identity.provider,
      release_version: identity.version,
      release_sha256: identity.sha256,
    },
  };
}

/**
 * Runtime vehicle row (same shape as Stage A `doc.vehicles[i]`) for the loaded
 * pair of provider bundles. `unavailable` records pinned releases that could
 * not be served — those providers stay null; nothing is substituted.
 */
export function assembleEvoVehicleRow(carId, {asec = null, a9garage = null, unavailable = {}} = {}) {
  const hasUnavailable = Object.keys(unavailable).length > 0;
  if (!asec && !a9garage && !hasUnavailable) return null;
  const release = (bundle) => (bundle?.acquisition?.release_id
    ? {
      release_id: bundle.acquisition.release_id,
      provider: bundle.acquisition.release_provider ?? null,
      version: bundle.acquisition.release_version ?? null,
      sha256: bundle.acquisition.release_sha256 ?? null,
    }
    : null);
  return {
    car_id: carId,
    name: asec?.name ?? a9garage?.name ?? null,
    asec_id: asec?.asec_id ?? a9garage?.asec_id ?? null,
    bundles: {asec, a9garage},
    splits: CROSS_SOURCE_SPLIT_NOTES.filter((row) => row.car_id === carId),
    compatibility: compareSourceBundles(asec, a9garage),
    releases: {asec: release(asec), a9garage: release(a9garage)},
    unavailable: clone(unavailable),
  };
}

/**
 * Release pins named by a saved selection. Only the selected provider is pinned;
 * a null release_id means "follow the activated pointer".
 */
export function evoReleasePinsFromSelection(selection) {
  const provider = selection?.provider;
  if (provider !== 'asec' && provider !== 'a9garage') return {};
  const id = selection.release_id;
  if (id == null || id === '') return {};
  return {[provider]: String(id)};
}
