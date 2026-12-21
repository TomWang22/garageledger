#!/usr/bin/env node
/**
 * Product-wide GarageLedger v2 transport benchmark.
 *
 * Sequential GETs across SPA shells, hashed assets, and product APIs on
 * HTTP/1.1, HTTP/2, and HTTP/3. Nearest-rank percentiles, no interpolation,
 * p100 = max. Signed-out only: the tw5126 credential freeze stays in effect.
 * Does not load-test as a multi-VU ramp.
 */
import {spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CURL = '/opt/homebrew/opt/curl/bin/curl';
const BASE = process.env.GL_V2_BENCH_BASE || 'https://127.0.0.1:8444';
const PROTOCOLS = [
  ['http1', '--http1.1', '1.1'],
  ['http2', '--http2', '2'],
  ['http3', '--http3-only', '3'],
];

const SPA_PATHS = [
  '/',
  '/login',
  '/setup',
  '/app',
  '/app/overview',
  '/app/garage',
  '/app/compare',
  '/app/investment',
  '/app/import',
  '/app/settings',
];

const ASSET_PATHS = [
  '/assets/index-CDKTJ0CE.js',
  '/assets/index-C1P95gce.css',
  '/assets/index-o4BwogN_.js',
  '/favicon.ico',
  '/silhouettes/generic-car.svg',
];

const UNAUTH_APIS = [
  ['/health', '200'],
  ['/auth/me', '401'],
  ['/workspace', '401'],
  ['/workspace/export', '401'],
  ['/artwork-manifest', '401'],
];

const PUBLIC_APIS = [
  '/catalog',
  '/catalog/performance-release/asec/44',
  '/catalog/performance-release/a9garage/45',
  '/catalog/evo-reference',
  '/catalog/evo-reference/acura-2017-nsx',
];

const MUX_PATHS = [
  '/health',
  '/auth/me',
  '/',
  '/app/garage',
  '/assets/index-C1P95gce.css',
  '/catalog/evo-reference',
  '/silhouettes/generic-car.svg',
];

function nearestRank(values, percentile) {
  if (!values.length) return Number.NaN;
  const ordered = [...values].sort((a, b) => a - b);
  const n = ordered.length;
  if (percentile <= 0) return ordered[0];
  if (percentile >= 100) return ordered[n - 1];
  const rank = Math.ceil((percentile / 100) * n);
  return ordered[Math.min(Math.max(rank, 1), n) - 1];
}

function distMs(values) {
  if (!values.length) return {n: 0};
  const ordered = [...values].sort((a, b) => a - b);
  const sum = ordered.reduce((acc, value) => acc + value, 0);
  return {
    n: ordered.length,
    min: round3(ordered[0]),
    p50: round3(nearestRank(ordered, 50)),
    p90: round3(nearestRank(ordered, 90)),
    p95: round3(nearestRank(ordered, 95)),
    p99: round3(nearestRank(ordered, 99)),
    'p99.9': round3(nearestRank(ordered, 99.9)),
    p100: round3(ordered[ordered.length - 1]),
    mean: round3(sum / ordered.length),
  };
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function hashedAssetsFromDist() {
  const html = readFileSync(resolve(ROOT, 'dist/index.html'), 'utf8');
  const js = html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/);
  const css = html.match(/\/assets\/index-[A-Za-z0-9_-]+\.css/);
  if (!js || !css) {
    throw new Error('dist/index.html is missing hashed JS/CSS');
  }
  return {js: js[0], css: css[0]};
}

function buildRoutes() {
  const hashed = hashedAssetsFromDist();
  const assets = ASSET_PATHS.map((path) => {
    if (path.endsWith('.css')) return hashed.css;
    if (path === '/assets/index-CDKTJ0CE.js') return hashed.js;
    return path;
  });
  const routes = [];
  for (const path of SPA_PATHS) {
    routes.push({path, expect: '200', surface: 'spa'});
  }
  for (const path of assets) {
    routes.push({path, expect: '200', surface: 'asset'});
  }
  for (const [path, expect] of UNAUTH_APIS) {
    routes.push({path, expect, surface: 'unauth'});
  }
  for (const path of PUBLIC_APIS) {
    routes.push({path, expect: '200', surface: 'api'});
  }
  return routes;
}

function curlGet(path, protoFlag, bodyPath) {
  const started = process.hrtime.bigint();
  const proc = spawnSync(
    CURL,
    [
      '-sS',
      protoFlag,
      '-o',
      bodyPath,
      '-w',
      '%{http_code} %{http_version} %{size_download} %{time_total} %{ssl_verify_result}',
      BASE + path,
    ],
    {encoding: 'utf8'},
  );
  const wallMs = Number(process.hrtime.bigint() - started) / 1e6;
  const parts = String(proc.stdout || '').trim().split(' ');
  while (parts.length < 5) parts.push('');
  const timeTotalS = parts[3] ? Number(parts[3]) : wallMs / 1000;
  return {
    path,
    exit: proc.status ?? 1,
    status: parts[0],
    version: parts[1],
    bytes: parts[2] ? Number(parts[2]) : 0,
    time_ms: round3(timeTotalS * 1000),
    ssl_verify: parts[4],
    stderr: String(proc.stderr || '').trim(),
  };
}

function summarize(samples) {
  const byRoute = new Map();
  const byProto = new Map();
  const versions = new Map();
  const bytesByRoute = new Map();
  let fails = 0;
  for (const row of samples) {
    const ok =
      row.exit === 0 &&
      row.status === row.expect &&
      row.version === row.expect_version &&
      row.ssl_verify === '0';
    if (!ok) fails += 1;
    if (!byRoute.has(row.path)) byRoute.set(row.path, new Map());
    const protoMap = byRoute.get(row.path);
    if (!protoMap.has(row.protocol)) protoMap.set(row.protocol, []);
    protoMap.get(row.protocol).push(row.time_ms);
    if (!byProto.has(row.protocol)) byProto.set(row.protocol, []);
    byProto.get(row.protocol).push(row.time_ms);
    if (!versions.has(row.protocol)) versions.set(row.protocol, new Set());
    versions.get(row.protocol).add(row.version);
    bytesByRoute.set(row.path, row.bytes);
  }
  const routes = [];
  for (const [path, protoMap] of byRoute) {
    routes.push({
      path,
      bytes: bytesByRoute.get(path) || 0,
      http1: distMs(protoMap.get('http1') || []),
      http2: distMs(protoMap.get('http2') || []),
      http3: distMs(protoMap.get('http3') || []),
    });
  }
  return {
    fails,
    n: samples.length,
    versions: Object.fromEntries(
      [...versions.entries()].map(([key, value]) => [key, [...value].sort()]),
    ),
    mixed: Object.fromEntries(
      [...byProto.entries()].map(([key, value]) => [key, distMs(value)]),
    ),
    routes,
  };
}

function runSequential({routes, warmup, samples, bodyPath}) {
  const measured = [];
  for (const route of routes) {
    for (let i = 0; i < warmup; i += 1) {
      for (const [, flag] of PROTOCOLS) {
        curlGet(route.path, flag, bodyPath);
      }
    }
    for (let sample = 0; sample < samples; sample += 1) {
      for (const [name, flag, version] of PROTOCOLS) {
        const result = curlGet(route.path, flag, bodyPath);
        measured.push({
          ...result,
          protocol: name,
          expect: route.expect,
          expect_version: version,
          surface: route.surface,
          sample,
        });
      }
    }
  }
  return measured;
}

function runWalk({routes, bodyPath}) {
  const rows = [];
  for (const [name, flag, version] of PROTOCOLS) {
    for (const route of routes) {
      const result = curlGet(route.path, flag, bodyPath);
      rows.push({
        ...result,
        protocol: name,
        expect: route.expect,
        expect_version: version,
        surface: route.surface,
      });
    }
  }
  return rows;
}

function runMux({protoFlag, expectVersion, repeats, outDir}) {
  const walls = [];
  let fails = 0;
  const versions = new Set();
  for (let i = 0; i < repeats; i += 1) {
    const args = ['-sS', protoFlag, '--parallel', '--parallel-max', '12'];
    for (let idx = 0; idx < MUX_PATHS.length; idx += 1) {
      args.push(
        '-o',
        resolve(outDir, `mux-${i}-${idx}.bin`),
        '-w',
        '%{url_effective} %{http_code} %{http_version} %{time_total}\n',
        BASE + MUX_PATHS[idx],
      );
    }
    const started = process.hrtime.bigint();
    const proc = spawnSync(CURL, args, {encoding: 'utf8'});
    walls.push(Number(process.hrtime.bigint() - started) / 1e6);
    const lines = String(proc.stdout || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (proc.status !== 0 || lines.length !== MUX_PATHS.length) {
      fails += 1;
      continue;
    }
    const seen = new Set();
    for (const line of lines) {
      const parts = line.split(' ');
      const url = parts[0] || '';
      const status = parts[1] || '';
      const version = parts[2] || '';
      versions.add(version);
      const path = url.startsWith(BASE) ? url.slice(BASE.length) : url;
      seen.add(path);
      const expect = path === '/auth/me' ? '401' : '200';
      if (!MUX_PATHS.includes(path) || status !== expect || version !== expectVersion) {
        fails += 1;
      }
    }
    if (seen.size !== MUX_PATHS.length) fails += 1;
  }
  return {
    repeats,
    paths: MUX_PATHS,
    fails,
    versions: [...versions].sort(),
    wall_ms: distMs(walls),
  };
}

function parseArgs(argv) {
  const args = {
    outDir: '/tmp/gl-transport-bench',
    warmup: 2,
    samples: 21,
    muxRepeats: 11,
    walkOnly: false,
    muxOnly: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--out-dir') args.outDir = argv[++i];
    else if (token === '--warmup') args.warmup = Number(argv[++i]);
    else if (token === '--samples') args.samples = Number(argv[++i]);
    else if (token === '--mux-repeats') args.muxRepeats = Number(argv[++i]);
    else if (token === '--walk-only') args.walkOnly = true;
    else if (token === '--mux-only') args.muxOnly = true;
    else throw new Error(`unknown argument: ${token}`);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  mkdirSync(args.outDir, {recursive: true});
  const bodyPath = resolve(args.outDir, 'body.bin');
  const routes = buildRoutes();
  const started = new Date().toISOString();

  if (args.walkOnly) {
    const walk = runWalk({routes, bodyPath});
    const fails = walk.filter(
      (row) =>
        row.exit !== 0 ||
        row.status !== row.expect ||
        row.version !== row.expect_version ||
        row.ssl_verify !== '0',
    );
    const outPath = resolve(args.outDir, 'product-walk.json');
    writeFileSync(outPath, `${JSON.stringify(walk, null, 2)}\n`);
    process.stdout.write(
      `${JSON.stringify({out: outPath, n: walk.length, fails: fails.length}, null, 2)}\n`,
    );
    if (fails.length) process.exit(1);
    return;
  }

  const resultPath = resolve(args.outDir, 'result.json');
  let summary;
  let samplesCount = 0;
  if (args.muxOnly) {
    const previous = JSON.parse(readFileSync(resultPath, 'utf8'));
    summary = previous.summary;
    samplesCount = previous.summary.n;
  } else {
    const samples = runSequential({
      routes,
      warmup: args.warmup,
      samples: args.samples,
      bodyPath,
    });
    summary = summarize(samples);
    samplesCount = samples.length;
  }
  const mux = {};
  for (const [name, flag, version] of PROTOCOLS) {
    mux[name] = runMux({
      protoFlag: flag,
      expectVersion: version,
      repeats: args.muxRepeats,
      outDir: args.outDir,
    });
  }
  const payload = {
    generated_at: args.muxOnly
      ? JSON.parse(readFileSync(resultPath, 'utf8')).generated_at
      : started,
    finished_at: new Date().toISOString(),
    base: BASE,
    auth: 'signed-out',
    warmup: args.warmup,
    samples_per_route_protocol: args.samples,
    percentile_rule: 'nearest-rank, no interpolation, p100 = max',
    route_count: routes.length,
    protocols: PROTOCOLS.map(([name]) => name),
    summary,
    mux,
  };
  writeFileSync(resultPath, `${JSON.stringify(payload, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify(
      {
        out: resultPath,
        n: samplesCount,
        fails: summary.fails,
        mixed: summary.mixed,
        mux: Object.fromEntries(
          Object.entries(mux).map(([key, value]) => [key, value.wall_ms]),
        ),
      },
      null,
      2,
    )}\n`,
  );
  if (summary.fails || Object.values(mux).some((row) => row.fails)) {
    process.exit(1);
  }
}

main();
