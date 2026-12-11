/**
 * Operator local artwork import, removal, and the local-dev read path.
 * Files stay under private/image-registry/assets/local/{carId}.{ext}.
 * This module never writes workspace snapshots and never accepts a caller path.
 */

import {remoteFamilyOf} from './artwork-sources.js';

export const MAX_ARTWORK_BYTES = 5 * 1024 * 1024;
const CAR_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MANAGED_EXT = ['webp', 'png', 'jpg'];
const RIGHTS_DECLARATION = 'operator_affirms_rights';

export class ArtworkImportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ArtworkImportError';
    this.status = status;
  }
}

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

function requireFs() {
  const builtins = nodeBuiltins();
  if (!builtins) throw new ArtworkImportError('Artwork storage is unavailable');
  return builtins;
}

export function canonicalCarId(value) {
  if (typeof value !== 'string') return null;
  if (value.length < 1 || value.length > 64) return null;
  if (value.includes('..') || value.includes('/') || value.includes('\\') || value.includes('\0')) return null;
  if (!CAR_ID.test(value)) return null;
  return value;
}

export const DEV_ARTWORK_PREFIX = '/dev/artwork';
export const OWNER_ARTWORK_PREFIX = '/artwork';
const OWNER_KEY = /^account:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function artworkRouteAllowed({mode, identity} = {}) {
  return mode === 'local' && identity === 'local';
}

/** Per-account registry root: private/image-registry/owners/account-<uuid>. */
export function ownerArtworkDirectory(ownerKey, root = globalThis.process?.cwd?.()) {
  const match = typeof ownerKey === 'string' ? OWNER_KEY.exec(ownerKey) : null;
  if (!match) throw new ArtworkImportError('Artwork owner is not allowed', 403);
  const {path} = requireFs();
  return path.join(root, 'private', 'image-registry', 'owners', `account-${match[1]}`);
}

export function artworkAssetUrl(apiBase, carId) {
  const id = canonicalCarId(carId);
  if (!id) throw new ArtworkImportError('Invalid car id');
  const base = String(apiBase || '').replace(/\/$/, '');
  return `${base}/dev/artwork/${id}`;
}

/** Authenticated owner-scoped asset URL (`GET/PUT/DELETE /artwork/:carId`). */
export function ownerArtworkAssetUrl(apiBase, carId) {
  const id = canonicalCarId(carId);
  if (!id) throw new ArtworkImportError('Invalid car id');
  const base = String(apiBase || '').replace(/\/$/, '');
  return `${base}/artwork/${id}`;
}

function artworkUrlBuilder(mode) {
  return mode === 'owner' ? ownerArtworkAssetUrl : artworkAssetUrl;
}

function artworkPathPrefix(apiBase, mode) {
  const base = `${String(apiBase || '').replace(/\/$/, '')}`;
  return mode === 'owner' ? `${base}/artwork/` : `${base}/dev/artwork/`;
}

function extensionFor(mediaType) {
  switch (mediaType) {
    case 'image/webp':
      return 'webp';
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    default: {
      const unexpected = mediaType;
      throw new Error(`Unexpected artwork media type: ${String(unexpected)}`);
    }
  }
}

export function sniffArtwork(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes ?? []);
  if (buf.length < 12 || buf.length > MAX_ARTWORK_BYTES) return null;
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    if (buf.readUInt32LE(4) !== buf.length - 8 || buf.length < 16) return null;
    return {mediaType: 'image/webp', ext: 'webp'};
  }
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
    && buf.subarray(12, 16).toString('ascii') === 'IHDR'
    && buf.subarray(buf.length - 8, buf.length - 4).toString('ascii') === 'IEND'
  ) {
    return {mediaType: 'image/png', ext: 'png'};
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9) {
    let sof = false;
    for (let index = 2; index < buf.length - 1; index += 1) {
      if (buf[index] === 0xff && (buf[index + 1] === 0xc0 || buf[index + 1] === 0xc1 || buf[index + 1] === 0xc2)) {
        sof = true;
        break;
      }
    }
    if (!sof) return null;
    return {mediaType: 'image/jpeg', ext: 'jpg'};
  }
  return null;
}

function declaredMediaType(mediaType) {
  if (typeof mediaType !== 'string' || !mediaType.trim()) return null;
  const value = mediaType.split(';')[0].trim().toLowerCase();
  if (!value || value === 'application/octet-stream') return null;
  return value;
}

function validateImage(bytes, mediaType) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes ?? []);
  if (buf.length === 0) throw new ArtworkImportError('Image is empty');
  if (buf.length > MAX_ARTWORK_BYTES) throw new ArtworkImportError('Image is too large', 413);
  const sniffed = sniffArtwork(buf);
  if (!sniffed) throw new ArtworkImportError('Image content does not match an allowed type');
  const declared = declaredMediaType(mediaType);
  if (declared && declared !== sniffed.mediaType) {
    throw new ArtworkImportError('Image content does not match its type', 415);
  }
  return {bytes: buf, mediaType: sniffed.mediaType, ext: extensionFor(sniffed.mediaType)};
}

function requireCarId(carId) {
  const id = canonicalCarId(carId);
  if (!id) throw new ArtworkImportError('Invalid car id');
  return id;
}

function openRegistry(directory) {
  const {fs, path} = requireFs();
  if (typeof directory !== 'string' || !directory.trim()) throw new ArtworkImportError('Artwork path is not allowed');
  fs.mkdirSync(directory, {recursive: true});
  const root = fs.realpathSync(directory);
  return {fs, path, root};
}

function localDirectory(opened) {
  const expected = opened.path.join(opened.root, 'assets', 'local');
  opened.fs.mkdirSync(expected, {recursive: true});
  const actual = opened.fs.realpathSync(expected);
  if (actual !== expected) throw new ArtworkImportError('Artwork path is not allowed');
  return actual;
}

function registryFile(opened) {
  const file = opened.path.join(opened.root, 'registry.json');
  if (opened.path.dirname(file) !== opened.root) throw new ArtworkImportError('Artwork path is not allowed');
  return file;
}

function readRegistryDoc(opened) {
  const {fs} = opened;
  const file = registryFile(opened);
  if (!fs.existsSync(file)) return {schema: 'garageledger-image-registry/2', byCarId: {}};
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new ArtworkImportError('Artwork registry is unreadable');
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ArtworkImportError('Artwork registry is unreadable');
  if (!doc.byCarId || typeof doc.byCarId !== 'object' || Array.isArray(doc.byCarId)) doc.byCarId = {};
  doc.schema = 'garageledger-image-registry/2';
  return doc;
}

function writeRegistryDoc(opened, doc) {
  const file = registryFile(opened);
  const tmp = opened.path.join(opened.root, `.registry-${process.pid}.tmp`);
  opened.fs.writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`);
  opened.fs.renameSync(tmp, file);
}

function managedName(carId, ext) {
  if (!MANAGED_EXT.includes(ext)) throw new ArtworkImportError('Artwork path is not allowed');
  return `${carId}.${ext}`;
}

function writeManagedFile(opened, localDir, carId, ext, bytes) {
  const {fs, path} = opened;
  for (const other of MANAGED_EXT) {
    const candidate = path.join(localDir, managedName(carId, other));
    if (path.basename(candidate) !== managedName(carId, other)) throw new ArtworkImportError('Artwork path is not allowed');
    try {
      fs.lstatSync(candidate);
      fs.rmSync(candidate, {force: true});
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
  const target = path.join(localDir, managedName(carId, ext));
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(target, flags);
  try {
    fs.writeFileSync(fd, bytes);
  } finally {
    fs.closeSync(fd);
  }
  if (fs.realpathSync(target) !== target || fs.lstatSync(target).isSymbolicLink()) {
    fs.rmSync(target, {force: true});
    throw new ArtworkImportError('Artwork path is not allowed');
  }
}

function remoteFallback(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  if (entry.authorized !== true) return null;
  const source = typeof entry.fallbackSource === 'string' ? entry.fallbackSource : entry.source;
  const remoteUrl = typeof entry.remoteUrl === 'string' ? entry.remoteUrl : '';
  const family = remoteFamilyOf(source);
  if (!family || !remoteUrl) return null;
  return {source, remoteUrl, authorized: true};
}

export async function importOperatorArtwork({
  directory,
  carId,
  bytes,
  mediaType,
  rightsAffirmed,
  affirmedAt,
  routePrefix = DEV_ARTWORK_PREFIX,
} = {}) {
  const id = requireCarId(carId);
  if (rightsAffirmed !== true) throw new ArtworkImportError('Operator rights declaration is required');
  const image = validateImage(bytes, mediaType);
  const opened = openRegistry(directory);
  const doc = readRegistryDoc(opened);
  const previous = doc.byCarId[id];
  const fallback = remoteFallback(previous);
  const localDir = localDirectory(opened);
  writeManagedFile(opened, localDir, id, image.ext, image.bytes);
  const next = {
    source: 'operator_local',
    authorized: true,
    localOverride: `${routePrefix}/${id}`,
    mediaType: image.mediaType,
    rights: {
      declaration: RIGHTS_DECLARATION,
      affirmedAt: typeof affirmedAt === 'string' && affirmedAt ? affirmedAt : new Date().toISOString(),
    },
  };
  if (fallback) {
    next.remoteUrl = fallback.remoteUrl;
    next.fallbackSource = fallback.source;
  }
  if (typeof previous?.editionNote === 'string' && previous.editionNote) next.editionNote = previous.editionNote;
  doc.byCarId[id] = next;
  writeRegistryDoc(opened, doc);
  return {
    carId: id,
    authorized: true,
    source: 'operator_local',
    localOverride: next.localOverride,
    mediaType: image.mediaType,
    bytes: image.bytes.length,
  };
}

function deleteManagedFiles(opened, localDir, carId) {
  const {fs, path} = opened;
  for (const ext of MANAGED_EXT) {
    const candidate = path.join(localDir, managedName(carId, ext));
    try {
      const stat = fs.lstatSync(candidate);
      if (stat.isSymbolicLink()) fs.unlinkSync(candidate);
      else if (stat.isFile()) fs.rmSync(candidate);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
}

export async function removeOperatorArtwork({directory, carId} = {}) {
  const id = requireCarId(carId);
  const opened = openRegistry(directory);
  const doc = readRegistryDoc(opened);
  const previous = doc.byCarId[id];
  let localDir = null;
  try {
    localDir = localDirectory(opened);
  } catch (error) {
    if (!(error instanceof ArtworkImportError)) throw error;
  }
  if (localDir) deleteManagedFiles(opened, localDir, id);
  const fallback = remoteFallback(previous);
  let removed = false;
  if (previous && typeof previous === 'object') {
    removed = typeof previous.localOverride === 'string' || Boolean(localDir);
    if (fallback) {
      const kept = {
        source: fallback.source,
        remoteUrl: fallback.remoteUrl,
        authorized: fallback.authorized === true,
      };
      if (typeof previous.editionNote === 'string' && previous.editionNote) kept.editionNote = previous.editionNote;
      doc.byCarId[id] = kept;
    } else {
      delete doc.byCarId[id];
      removed = true;
    }
  }
  writeRegistryDoc(opened, doc);
  return {carId: id, removed, localOverride: null};
}

export function readManagedArtwork(directory, carId) {
  const id = canonicalCarId(carId);
  if (!id) return null;
  const {fs, path} = requireFs();
  let root;
  try {
    root = fs.realpathSync(directory);
  } catch {
    return null;
  }
  const localDir = path.join(root, 'assets', 'local');
  let actual;
  try {
    actual = fs.realpathSync(localDir);
  } catch {
    return null;
  }
  if (actual !== localDir) return null;
  for (const ext of MANAGED_EXT) {
    const file = path.join(actual, `${id}.${ext}`);
    let stat;
    try {
      stat = fs.lstatSync(file);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.isSymbolicLink()) continue;
    if (fs.realpathSync(file) !== file) continue;
    const bytes = fs.readFileSync(file);
    const sniffed = sniffArtwork(bytes);
    if (!sniffed || sniffed.ext !== ext) continue;
    return {bytes, mediaType: sniffed.mediaType, ext: sniffed.ext};
  }
  return null;
}

export function listManagedArtworkIds(directory) {
  const {fs, path} = requireFs();
  let root;
  try {
    root = fs.realpathSync(directory);
  } catch {
    return [];
  }
  const localDir = path.join(root, 'assets', 'local');
  let names;
  try {
    if (fs.realpathSync(localDir) !== localDir) return [];
    names = fs.readdirSync(localDir);
  } catch {
    return [];
  }
  const ids = new Set();
  for (const name of names) {
    const match = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.(webp|png|jpg)$/.exec(name);
    if (!match || canonicalCarId(match[1]) !== match[1]) continue;
    if (readManagedArtwork(directory, match[1])) ids.add(match[1]);
  }
  return [...ids].sort();
}

/**
 * Overlay managed car IDs onto a collection registry.
 * @param {'dev'|'owner'} [options.mode='dev'] URL namespace for localOverride values
 */
export function applyArtworkManifest(registry, manifest, apiBase, options = {}) {
  const mode = options.mode === 'owner' ? 'owner' : 'dev';
  const prefix = artworkPathPrefix(apiBase, mode);
  const urlFor = artworkUrlBuilder(mode);
  const byCarId = {};
  const source = registry?.byCarId;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    for (const [id, entry] of Object.entries(source)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const copy = {...entry};
      if (typeof copy.localOverride === 'string' && copy.localOverride.startsWith(prefix)) delete copy.localOverride;
      byCarId[id] = copy;
    }
  }
  const ids = Array.isArray(manifest?.carIds) ? manifest.carIds : [];
  for (const value of ids) {
    const id = canonicalCarId(value);
    if (!id) continue;
    const prev = byCarId[id] && typeof byCarId[id] === 'object' ? byCarId[id] : {};
    byCarId[id] = {
      ...prev,
      source: 'operator_local',
      authorized: true,
      localOverride: urlFor(apiBase, id),
    };
  }
  return {
    authorized: registry?.authorized === true,
    sources: registry?.sources && typeof registry.sources === 'object' ? registry.sources : {},
    byCarId,
  };
}

function parseArtworkUrl(url, prefix) {
  const raw = String(url ?? '').split('?')[0];
  if (!raw.startsWith(prefix)) return null;
  if (raw.includes('\\') || raw.includes('\0')) return {error: true};
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return {error: true};
  }
  if (decoded.includes('..') || decoded.includes('\\') || decoded.includes('\0')) return {error: true};
  if (decoded === `${prefix}-manifest`) return {kind: 'manifest'};
  const id = decoded.startsWith(`${prefix}/`) ? decoded.slice(prefix.length + 1) : null;
  if (id && CAR_ID.test(id) && canonicalCarId(id) === id) return {kind: 'asset', carId: id};
  return {error: true};
}

export function parseArtworkDevUrl(url) {
  return parseArtworkUrl(url, DEV_ARTWORK_PREFIX);
}

export function parseOwnerArtworkUrl(url) {
  return parseArtworkUrl(url, OWNER_ARTWORK_PREFIX);
}

function jsonResult(status, payload) {
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
    body: JSON.stringify(payload),
  };
}

async function readLimitedBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > MAX_ARTWORK_BYTES) {
      throw new ArtworkImportError('Image is too large', 413);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function dispatchArtworkRoute(req, route, directory, routePrefix) {
  switch (route.kind) {
    case 'manifest':
      if (req.method !== 'GET') return jsonResult(405, {error: 'Method not allowed'});
      return jsonResult(200, {carIds: listManagedArtworkIds(directory)});
    case 'asset':
      return dispatchAsset(req, directory, route.carId, routePrefix);
    default: {
      const unexpected = route.kind;
      throw new Error(`Unexpected artwork route: ${String(unexpected)}`);
    }
  }
}

export async function dispatchArtworkDevRequest(req, options = {}) {
  const route = parseArtworkDevUrl(req?.url);
  if (!route) return null;
  if (route.error) return jsonResult(400, {error: 'Artwork path is not allowed'});
  if (!artworkRouteAllowed(options)) return jsonResult(403, {error: 'Local artwork is local-development only'});
  return dispatchArtworkRoute(req, route, options.directory || defaultArtworkDirectory(), DEV_ARTWORK_PREFIX);
}

/**
 * Session-scoped artwork under `/artwork/*`. Files live in the signed-in owner's
 * registry directory; the caller never chooses the directory or owner.
 */
export async function dispatchOwnerArtworkRequest(req, {identity, directory} = {}) {
  const route = parseOwnerArtworkUrl(req?.url);
  if (!route) return null;
  if (route.error) return jsonResult(400, {error: 'Artwork path is not allowed'});
  if (typeof identity !== 'string' || !OWNER_KEY.test(identity)) return jsonResult(401, {error: 'Authentication required'});
  return dispatchArtworkRoute(req, route, directory || ownerArtworkDirectory(identity), OWNER_ARTWORK_PREFIX);
}

async function dispatchAsset(req, directory, carId, routePrefix) {
  switch (req.method) {
    case 'GET': {
      const found = readManagedArtwork(directory, carId);
      if (!found) return jsonResult(404, {error: 'Artwork not found'});
      return {
        status: 200,
        headers: {
          'Content-Type': found.mediaType,
          'Content-Length': String(found.bytes.length),
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `inline; filename="${carId}.${found.ext}"`,
        },
        body: found.bytes,
      };
    }
    case 'PUT': {
      const rights = String(req.headers?.['x-artwork-rights'] || '');
      if (rights !== 'affirmed') return jsonResult(400, {error: 'Operator rights declaration is required'});
      try {
        const saved = await importOperatorArtwork({
          directory,
          carId,
          bytes: await readLimitedBody(req),
          mediaType: req.headers?.['content-type'],
          rightsAffirmed: true,
          routePrefix,
        });
        return jsonResult(200, {
          carId: saved.carId,
          localOverride: saved.localOverride,
          source: saved.source,
          authorized: true,
          mediaType: saved.mediaType,
          bytes: saved.bytes,
        });
      } catch (error) {
        const status = error instanceof ArtworkImportError ? error.status : 400;
        return jsonResult(status, {error: error instanceof Error ? error.message : 'Artwork rejected'});
      }
    }
    case 'DELETE': {
      try {
        const removed = await removeOperatorArtwork({directory, carId});
        return jsonResult(200, {carId: removed.carId, removed: removed.removed});
      } catch (error) {
        const status = error instanceof ArtworkImportError ? error.status : 400;
        return jsonResult(status, {error: error instanceof Error ? error.message : 'Artwork rejected'});
      }
    }
    default:
      return jsonResult(405, {error: 'Method not allowed'});
  }
}

function defaultArtworkDirectory() {
  const {path} = requireFs();
  return path.join(process.cwd(), 'private', 'image-registry');
}
