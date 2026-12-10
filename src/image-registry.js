/**
 * Per-asset vehicle image lookup.
 * Local authorized artwork resolves without a provider-wide A9/ASEC gate.
 * Legacy a9-lite-map.json rows still need that gate unless the row sets
 * authorized: true. Remote URLs are omitted unless that asset is authorized.
 * Optional sources.<name>.authorized === false suppresses one remote family.
 * Missing art resolves to the GarageLedger silhouette. This module never
 * writes workspace state. A browser bundle has no Node filesystem, so a
 * missing reader returns an empty table instead of throwing.
 */

import {
  knownArtworkSource,
  remoteFamilyOf,
  remoteFamilySuppressed,
  SILHOUETTE_ASSET_URL,
} from './artwork-sources.js';

const ASPECT = '16 / 9';
const AUTH_FILE = 'reuse_authorized.json';
const REGISTRY_FILE = 'registry.json';
const MAP_FILE = 'a9-lite-map.json';
const ALLOWED_FILES = new Set([AUTH_FILE, REGISTRY_FILE, MAP_FILE]);

function nodeBuiltins() {
  const proc = globalThis.process;
  if (!proc || typeof proc.getBuiltinModule !== 'function') return null;
  try {
    return {
      fs: proc.getBuiltinModule('node:fs'),
      path: proc.getBuiltinModule('node:path'),
    };
  } catch {
    return null;
  }
}

function registryDirectory(directory) {
  if (directory) return directory;
  const builtins = nodeBuiltins();
  if (!builtins) return null;
  return builtins.path.join(process.cwd(), 'private', 'image-registry');
}

function readRegistryFile(name, directory) {
  if (!ALLOWED_FILES.has(name)) return null;
  const builtins = nodeBuiltins();
  const dir = registryDirectory(directory);
  if (!builtins || !dir) return null;
  try {
    const file = builtins.path.join(dir, name);
    if (!builtins.fs.existsSync(file)) return null;
    return builtins.fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function authDocumentAllows(doc) {
  if (doc === true) return true;
  return !!doc && typeof doc === 'object' && doc.reuse_authorized === true;
}

function envAllows(env) {
  return env?.GL_IMAGE_REUSE_AUTHORIZED === '1';
}

function schemaVersion(doc) {
  return doc?.schema === 'garageledger-image-registry/2' ? 2 : 1;
}

function entryAllowed(entry, version, legacyAuthorized) {
  if (entry.authorized === true) return true;
  if (entry.authorized === false) return false;
  return version !== 2 && legacyAuthorized;
}

function normalizeEntry(entry, version, legacyAuthorized) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const source = knownArtworkSource(entry.source);
  const copy = {};
  if (source) copy.source = source;
  if (typeof entry.editionNote === 'string' && entry.editionNote) copy.editionNote = entry.editionNote;
  if (typeof entry.authorized === 'boolean') copy.authorized = entry.authorized;
  if (!entryAllowed(entry, version, legacyAuthorized)) {
    return entry.authorized === false ? copy : null;
  }
  if (typeof entry.localOverride === 'string' && entry.localOverride) {
    copy.localOverride = entry.localOverride;
  }
  const family = source ? remoteFamilyOf(source) : 'a9garage';
  if (family && typeof entry.remoteUrl === 'string' && entry.remoteUrl) {
    copy.remoteUrl = entry.remoteUrl;
  }
  if (!copy.localOverride && !copy.remoteUrl && entry.authorized !== true) return null;
  return copy;
}

function entriesFromDoc(doc, legacyAuthorized) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return {};
  const table = doc.byCarId;
  if (!table || typeof table !== 'object' || Array.isArray(table)) return {};
  const version = schemaVersion(doc);
  const out = {};
  for (const [id, entry] of Object.entries(table)) {
    const copy = normalizeEntry(entry, version, legacyAuthorized);
    if (copy) out[id] = copy;
  }
  return out;
}

function sourcesFromDoc(doc) {
  const table = doc?.sources;
  if (!table || typeof table !== 'object' || Array.isArray(table)) return {};
  const out = {};
  for (const [name, flag] of Object.entries(table)) {
    const source = knownArtworkSource(name);
    if (!source || !flag || typeof flag !== 'object' || Array.isArray(flag)) continue;
    if (flag.authorized === true || flag.authorized === false) {
      out[source] = {authorized: flag.authorized};
    }
  }
  return out;
}

function stripSuppressedRemotes(byCarId, sources) {
  const registry = {sources};
  for (const entry of Object.values(byCarId)) {
    if (typeof entry.remoteUrl !== 'string') continue;
    const family = entry.source ? remoteFamilyOf(entry.source) : 'a9garage';
    if (family && remoteFamilySuppressed(family, registry)) delete entry.remoteUrl;
  }
}

function readNamed(readText, name) {
  try {
    return readText(name);
  } catch {
    return null;
  }
}

function parseJson(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * @param {object} [options]
 * @param {Record<string, string | undefined>} [options.env]
 * @param {(name: string) => string | null | undefined} [options.readText]
 * @param {string} [options.directory] private image-registry directory for the default reader
 * @param {object} [options.state] workspace snapshot; accepted and never read or written
 */
export function loadImageRegistry(options = {}) {
  const env = options.env ?? (typeof process !== 'undefined' ? process.env : {});
  const readText = options.readText ?? ((name) => readRegistryFile(name, options.directory));
  const legacyAuthorized = envAllows(env) || authDocumentAllows(parseJson(readNamed(readText, AUTH_FILE)));
  const registryDoc = parseJson(readNamed(readText, REGISTRY_FILE));
  const mapDoc = parseJson(readNamed(readText, MAP_FILE));
  const sources = {...sourcesFromDoc(mapDoc), ...sourcesFromDoc(registryDoc)};
  const byCarId = {
    ...entriesFromDoc(mapDoc, legacyAuthorized),
    ...entriesFromDoc(registryDoc, legacyAuthorized),
  };
  stripSuppressedRemotes(byCarId, sources);
  return {authorized: legacyAuthorized, sources, byCarId};
}

function assetAuthorized(entry, registry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  if (entry.authorized === false) return false;
  if (entry.authorized === true) return true;
  return registry?.authorized === true;
}

function silhouetteResolution(sizeHint) {
  return {
    status: 'silhouette',
    url: SILHOUETTE_ASSET_URL,
    source: 'gl_silhouette',
    sizeHint,
  };
}

/**
 * Resolve one car.
 * Authorized localOverride, then authorized remoteUrl, then the silhouette.
 * A remote URL is returned only when that asset is authorized and its family
 * is not suppressed.
 */
export function resolveVehicleImage(carId, registry) {
  const sizeHint = ASPECT;
  const entry = registry?.byCarId?.[carId];
  if (entry && assetAuthorized(entry, registry)) {
    const local = typeof entry.localOverride === 'string' ? entry.localOverride : '';
    if (local) {
      return {
        status: 'ready',
        url: local,
        source: knownArtworkSource(entry.source) || 'authorized_local',
        sizeHint,
      };
    }
    const remote = typeof entry.remoteUrl === 'string' ? entry.remoteUrl : '';
    const family = entry.source ? remoteFamilyOf(entry.source) : 'a9garage';
    if (remote && family && !remoteFamilySuppressed(family, registry)) {
      return {status: 'ready', url: remote, source: family, sizeHint};
    }
  }
  return silhouetteResolution(sizeHint);
}

/**
 * Frame attribute. `ready` only while the img is mounted.
 * A resolved url still waiting on the queue is `waiting`.
 */
export function artworkDisplayStatus({showing, waiting, status}) {
  if (status === 'silhouette') {
    if (waiting && !showing) return 'waiting';
    return 'silhouette';
  }
  if (showing) return 'ready';
  if (waiting) return 'waiting';
  switch (status) {
    case 'ready':
    case 'placeholder':
    case 'unauthorized':
      return status;
    default: {
      const unexpected = status;
      throw new Error(`Unexpected artwork status: ${String(unexpected)}`);
    }
  }
}

/** True when there is no photo or silhouette image to mount. */
export function artworkUsesPlaceholder(resolution) {
  if (!resolution || typeof resolution.url !== 'string' || !resolution.url) return true;
  return resolution.status !== 'ready' && resolution.status !== 'silhouette';
}

/**
 * onError path for VehicleArtwork. Drops the url and does not set a retry.
 * Callers must not request the same broken url again.
 */
export function handleArtworkError(resolution) {
  return {
    status: 'placeholder',
    sizeHint: resolution?.sizeHint || ASPECT,
  };
}

export function createArtworkQueue(max = 6) {
  let active = 0;
  const waiters = [];
  return {
    max,
    get active() {
      return active;
    },
    get waiting() {
      return waiters.length;
    },
    acquire() {
      if (active < max) {
        active += 1;
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        waiters.push(() => {
          active += 1;
          resolve();
        });
      });
    },
    release() {
      active = Math.max(0, active - 1);
      const next = waiters.shift();
      if (next) next();
    },
  };
}

export const artworkQueue = createArtworkQueue(6);

export const ARTWORK_SIZES = ['thumb', 'card', 'compare'];

export function normalizeArtworkSize(size) {
  return ARTWORK_SIZES.includes(size) ? size : 'card';
}
