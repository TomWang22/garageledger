import fs from 'node:fs';
import crypto from 'node:crypto';
import {validateCatalogEnvelope} from '../src/catalog-release.js';

const [file, flag] = process.argv.slice(2);
if (!file) throw Error('Usage: catalog.mjs normalized.json [--publish]');
const bytes = fs.readFileSync(file);
const d = JSON.parse(bytes);
const meta = validateCatalogEnvelope(d);
const nonempty = (x) => typeof x === 'string' && x.trim().length > 0;
const classes = ['D', 'C', 'B', 'A', 'S'];
const ids = new Set();
for (const c of d.cars) {
  if (!nonempty(c.car_id) || !nonempty(c.name) || ids.has(c.car_id)
    || (c.class != null && !classes.includes(c.class))
    || (c.max_stars != null && (!Number.isInteger(c.max_stars) || c.max_stars < 1 || c.max_stars > 6))) {
    throw Error('Invalid car: ' + c.car_id);
  }
  ids.add(c.car_id);
  for (const s of [c.stock_stats, c.max_stats]) {
    if (s == null) continue;
    if (typeof s !== 'object' || Array.isArray(s)
      || Object.values(s).some((v) => v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v <= 0))) {
      throw Error('Invalid stats ' + c.car_id);
    }
  }
}
console.log(JSON.stringify({
  provider: meta.provider,
  version: meta.version,
  cars: ids.size,
  acquired_at: meta.acquired_at,
  game_version: meta.game_version,
  game_version_compatible: meta.game_version_compatible,
  reuse_authorized: meta.reuse_authorized,
  redistribution_authorized: meta.redistribution_authorized,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
}, null, 2));
if (flag !== '--publish') process.exit(0);
if (d.reuse_authorized !== true) throw Error('Explicit reuse authorization required');
if (d.redistribution_authorized === true) {
  throw Error('Fail closed: redistribution_authorized=true is refused until redistribution permission is established');
}
if (d.provider === 'a9garage-rank') {
  throw Error('a9garage-rank must be published via tools/rank-catalog-publish.mjs (pointer-aware); not catalog.mjs');
}
const {default: pg} = await import('pg');
const pool = new pg.Pool({
  host: '127.0.0.1',
  port: Number(process.env.GL_DB_PORT || 5545),
  user: 'garageledger',
  database: 'garageledger',
  password: process.env.GL_DB_PASSWORD,
});
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const {rows: [r]} = await client.query(
    'INSERT INTO catalog_releases(provider,version,source_url,sha256) VALUES($1,$2,$3,$4) RETURNING id',
    [d.provider, d.version, d.source_url, crypto.createHash('sha256').update(bytes).digest('hex')],
  );
  for (const c of d.cars) {
    await client.query('INSERT INTO cars VALUES($1,$2) ON CONFLICT(car_id) DO NOTHING', [c.car_id, c.name]);
    await client.query(
      'INSERT INTO car_versions VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [r.id, c.car_id, c.class ?? null, c.max_stars ?? null, c.stock_stats ?? null, c.max_stats ?? null, c.evo_supported ?? null, c],
    );
    for (const u of c.upgrade_costs ?? []) {
      await client.query(
        'INSERT INTO upgrade_costs VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [r.id, c.car_id, u.metric, u.kind, u.slot, u.credits ?? null, u.required_stars ?? null, u],
      );
    }
    for (const p of c.evo_parts ?? []) {
      await client.query(
        'INSERT INTO evo_parts VALUES($1,$2,$3,$4,$5,$6,$7)',
        [r.id, c.car_id, p.part_id, p.category, p.name, p.effects ?? {}, p],
      );
    }
  }
  await client.query('COMMIT');
  console.log('Published release ' + r.id);
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
  await pool.end();
}
