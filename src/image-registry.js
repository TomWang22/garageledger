/**
 * Authorization-gated vehicle image lookup.
 * The map is read only after reuse_authorized.json is true or GL_IMAGE_REUSE_AUTHORIZED=1.
 * Otherwise the result is unauthorized and the UI keeps a placeholder.
 * This module never writes workspace state. A browser bundle has no Node
 * filesystem, so a missing reader stays unauthorized instead of throwing.
 */

const ASPECT = '16 / 9';
const AUTH_FILE = 'reuse_authorized.json';
const MAP_FILE = 'a9-lite-map.json';
const ALLOWED_FILES = new Set([AUTH_FILE, MAP_FILE]);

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

function copyEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const copy = {};
  if (typeof entry.remoteUrl === 'string' && entry.remoteUrl) copy.remoteUrl = entry.remoteUrl;
  if (typeof entry.localOverride === 'string' && entry.localOverride) copy.localOverride = entry.localOverride;
  if (typeof entry.editionNote === 'string' && entry.editionNote) copy.editionNote = entry.editionNote;
  if (typeof entry.authorized === 'boolean') copy.authorized = entry.authorized;
  return copy;
}

function entriesFromMap(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return {};
  const table = doc.byCarId;
  if (!table || typeof table !== 'object' || Array.isArray(table)) return {};
  const out = {};
  for (const [id, entry] of Object.entries(table)) {
    const copy = copyEntry(entry);
    if (copy) out[id] = copy;
  }
  return out;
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
  const authorized = envAllows(env) || authDocumentAllows(parseJson(readNamed(readText, AUTH_FILE)));
  if (!authorized) return {authorized: false, byCarId: {}};
  const byCarId = entriesFromMap(parseJson(readNamed(readText, MAP_FILE))) || {};
  return {authorized: true, byCarId};
}

/** Resolve one car. Unauthorized and missing ids carry no url. */
export function resolveVehicleImage(carId, registry) {
  const sizeHint = ASPECT;
  if (!registry || registry.authorized !== true) return {status: 'unauthorized', sizeHint};
  const entry = registry.byCarId?.[carId];
  if (!entry || entry.authorized === false) return {status: 'placeholder', sizeHint};
  const url = entry.localOverride || entry.remoteUrl;
  if (typeof url !== 'string' || !url) return {status: 'placeholder', sizeHint};
  return {status: 'ready', url, sizeHint};
}

/**
 * Frame attribute. `ready` only while the img is mounted.
 * A resolved url still waiting on the queue is `waiting`.
 */
export function artworkDisplayStatus({showing, waiting, status}) {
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

/** True when VehicleArtwork should draw the branded placeholder instead of an img. */
export function artworkUsesPlaceholder(resolution) {
  return !resolution || resolution.status !== 'ready' || typeof resolution.url !== 'string' || !resolution.url;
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
