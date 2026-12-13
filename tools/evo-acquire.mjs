/**
 * Stage A — authorized EVO reference acquisition and normalization.
 *
 * Reads ASEC `{id}_evo.json` and A9Garage `api_evo.json` from an off-repo cache
 * (or optional HTTPS fetch into that cache), writes a versioned normalized
 * reference document + coverage/conflict matrices to a private output directory.
 *
 * Does not mutate personal workspaces, browser state, or published catalogs.
 * Raw provider JSON is never written into the public git tree.
 *
 * Usage:
 *   node tools/evo-acquire.mjs \
 *     [--cache=/tmp/evo-research-src] \
 *     [--out=$HOME/GarageLedger-Backups/evo-reference] \
 *     [--fetch] \
 *     [--attest-local]
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  A9_EVO_NAME_TO_IDENTITY,
  ASEC_EVO_IDENTITY_BY_ID,
  acquisitionCoverageMatrix,
  buildEvoReferenceDocument,
  normalizeA9EvoDocument,
  normalizeAsecEvoDocument,
  serializeEvoReferenceDocument,
  sourceConflictMatrix,
} from '../src/evo-reference.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback = null) {
  const hit = process.argv.find((entry) => entry.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
}

function writePrivate(file, body) {
  fs.writeFileSync(file, body, {mode: 0o600});
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* best-effort on platforms that ignore mode */
  }
}

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`GET ${url} → ${response.status}`);
  return response.text();
}

async function ensureCache({cacheDir, fetchRemote}) {
  ensureDir(cacheDir);
  ensureDir(path.join(cacheDir, 'asec'));
  const a9Path = path.join(cacheDir, 'api_evo.json');
  if (fetchRemote || !fs.existsSync(a9Path)) {
    if (!fetchRemote && !fs.existsSync(a9Path)) {
      throw new Error(`Missing ${a9Path}; pass --fetch or populate the cache`);
    }
    if (fetchRemote) {
      const url = 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_evo.json';
      writePrivate(a9Path, await fetchText(url));
    }
  }
  for (const asecId of Object.keys(ASEC_EVO_IDENTITY_BY_ID)) {
    const file = path.join(cacheDir, 'asec', `${asecId}_evo.json`);
    if (fs.existsSync(file)) continue;
    if (!fetchRemote) {
      throw new Error(`Missing ${file}; pass --fetch or populate the cache`);
    }
    const url = `https://asec.tools/data/evo/${asecId}_evo.json`;
    writePrivate(file, await fetchText(url));
  }
  return {a9Path, asecDir: path.join(cacheDir, 'asec')};
}

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function main() {
  const cacheDir = path.resolve(arg('cache', '/tmp/evo-research-src'));
  const outDir = path.resolve(
    arg('out', path.join(process.env.HOME || root, 'GarageLedger-Backups', 'evo-reference')),
  );
  const fetchRemote = hasFlag('fetch');
  const attestLocal = hasFlag('attest-local');
  const acquiredAt = new Date().toISOString();

  if (outDir.startsWith(root) && !outDir.includes(`${path.sep}private${path.sep}`)) {
    throw new Error('Refusing to write acquisition output into the public tree; use --out under private/ or GarageLedger-Backups');
  }
  // Raw provider JSON must stay outside the public tree (private/ is gitignored).
  if (cacheDir.startsWith(root) && !cacheDir.includes(`${path.sep}private${path.sep}`)) {
    throw new Error('Refusing raw EVO cache inside the public tree; use --cache under /tmp, private/, or GarageLedger-Backups');
  }

  const {a9Path, asecDir} = await ensureCache({cacheDir, fetchRemote});
  const asecVehicles = Object.keys(ASEC_EVO_IDENTITY_BY_ID)
    .map(Number)
    .sort((a, b) => a - b)
    .map((asecId) => normalizeAsecEvoDocument(
      loadJson(path.join(asecDir, `${asecId}_evo.json`)),
      {
        asecId,
        acquiredAt,
        sourceUrl: `https://asec.tools/data/evo/${asecId}_evo.json`,
      },
    ));

  const a9Doc = loadJson(a9Path);
  const evoData = a9Doc.evo_data;
  if (!evoData || typeof evoData !== 'object') throw new Error('api_evo.json missing evo_data');
  const a9Vehicles = Object.keys(A9_EVO_NAME_TO_IDENTITY)
    .sort()
    .map((displayName) => {
      const entry = evoData[displayName];
      if (!entry) throw new Error(`api_evo.json missing evo_data[${displayName}]`);
      return normalizeA9EvoDocument(entry, {
        displayName,
        acquiredAt,
        sourceUrl: 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_evo.json',
      });
    });

  const document = buildEvoReferenceDocument({
    asecVehicles,
    a9Vehicles,
    acquiredAt,
  });
  if (attestLocal) document.reuse_authorized = true;

  ensureDir(outDir);
  const referencePath = path.join(outDir, 'evo-reference-normalized.json');
  const coveragePath = path.join(outDir, 'acquisition-coverage-matrix.json');
  const conflictPath = path.join(outDir, 'source-conflict-matrix.json');
  writePrivate(referencePath, serializeEvoReferenceDocument(document));
  writePrivate(coveragePath, `${JSON.stringify(acquisitionCoverageMatrix(document), null, 2)}\n`);
  writePrivate(conflictPath, `${JSON.stringify(sourceConflictMatrix(document), null, 2)}\n`);

  const summary = {
    ok: true,
    schema: document.schema,
    acquired_at: document.acquired_at,
    reuse_authorized: document.reuse_authorized === true,
    redistribution_authorized: false,
    cache_dir: cacheDir,
    out_dir: outDir,
    coverage: document.coverage,
    files: {referencePath, coveragePath, conflictPath},
  };
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
