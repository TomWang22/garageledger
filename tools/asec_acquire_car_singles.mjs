#!/usr/bin/env node
/**
 * Resumable ASEC carSingle acquisition for owned garage vehicles.
 *
 * Uses the observed public Netlify function documented in docs/ACQUISITION.md:
 *   GET https://asec.tools/.netlify/functions/carSingle?carID=<n>
 *
 * - Skips carSingle-*.json already present under private/asec/
 * - Writes private acquisition log (gitignored)
 * - Does NOT claim redistribution rights; raw payloads stay private
 * - Rate-limited; safe to re-run (resume)
 *
 *   node tools/asec_acquire_car_singles.mjs [--dry-run] [--limit=N] [--delay-ms=400]
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {REVIEWED_ALIASES, resolveIdentity} from '../src/identity-map.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASEC_DIR = path.join(ROOT, 'private/asec');
const GARAGE = path.join(ROOT, 'private/garage-2026-12-08.json');
const LIST = path.join(ASEC_DIR, 'carsList.json');
const LOG = path.join(ROOT, 'private/validation-rc1/asec-acquisition-log.json');
const BASE = 'https://asec.tools/.netlify/functions/carSingle';

const dryRun = process.argv.includes('--dry-run');
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.split('=')[1]) : Infinity;
const delayArg = process.argv.find((a) => a.startsWith('--delay-ms='));
const delayMs = delayArg ? Number(delayArg.split('=')[1]) : 400;

function slug(brand, model) {
  return `${brand}-${model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function existingIds() {
  return new Set(
    fs.readdirSync(ASEC_DIR)
      .filter((f) => f.startsWith('carSingle-') && f.endsWith('.json'))
      .map((f) => Number(f.match(/carSingle-(\d+)/)[1])),
  );
}

function planTargets() {
  const garage = JSON.parse(fs.readFileSync(GARAGE, 'utf8'));
  const list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  const bySlug = new Map(list.map((x) => [slug(x.brand, x.model), x]));
  const byId = new Map(list.map((x) => [x.id, x]));
  const have = existingIds();
  const unlocked = garage.cars.filter((c) => !c.locked);
  const targets = [];
  const unmapped = [];

  for (const c of unlocked) {
    const reviewed = resolveIdentity({canonicalId: c.carId, a9Slug: c.carId, name: c.car});
    let asecId = reviewed.match?.asecId ?? null;
    let method = reviewed.match ? `reviewed:${reviewed.method}` : null;
    if (asecId == null) {
      const hit = bySlug.get(c.carId);
      if (hit) {
        asecId = hit.id;
        method = 'carsList_slug_exact';
      }
    }
    if (asecId == null) {
      unmapped.push({carId: c.carId, name: c.car, reason: 'no_reviewed_or_slug_match'});
      continue;
    }
    if (!byId.has(asecId)) {
      unmapped.push({carId: c.carId, name: c.car, asecId, reason: 'asecId_not_in_carsList'});
      continue;
    }
    targets.push({
      carId: c.carId,
      name: c.car,
      asecId,
      method,
      alreadyCached: have.has(asecId),
      listName: `${byId.get(asecId).brand} ${byId.get(asecId).model}`,
    });
  }

  // de-dupe by asecId (keep first)
  const seen = new Set();
  const unique = [];
  for (const t of targets) {
    if (seen.has(t.asecId)) continue;
    seen.add(t.asecId);
    unique.push(t);
  }
  return {targets: unique, unmapped, reviewedAliasCount: REVIEWED_ALIASES.length};
}

async function fetchOne(asecId) {
  const url = `${BASE}?carID=${asecId}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'GarageLedger-local-research/1.0.0-rc.1 (personal; no redistribution)',
    },
  });
  if (!res.ok) {
    return {ok: false, status: res.status, error: `HTTP ${res.status}`};
  }
  const body = await res.json();
  return {ok: true, status: res.status, body};
}

async function main() {
  fs.mkdirSync(path.dirname(LOG), {recursive: true});
  const {targets, unmapped} = planTargets();
  const toFetch = targets.filter((t) => !t.alreadyCached).slice(0, limit);
  const log = {
    started_at: new Date().toISOString(),
    endpoint: BASE,
    dry_run: dryRun,
    delay_ms: delayMs,
    permissions_note:
      'Observed public Netlify carSingle from docs/ACQUISITION.md. Redistribution rights not established. Payloads cached privately for local research only.',
    planned_unique_asec_ids: targets.length,
    already_cached: targets.filter((t) => t.alreadyCached).length,
    queued_fetch: toFetch.length,
    skipped_cached: targets.filter((t) => t.alreadyCached).map((t) => t.asecId),
    unmapped,
    attempts: [],
  };

  console.log(JSON.stringify({
    dryRun,
    planned: targets.length,
    cached: log.already_cached,
    queued: toFetch.length,
    unmapped: unmapped.length,
  }, null, 2));

  if (dryRun) {
    log.finished_at = new Date().toISOString();
    fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
    return;
  }

  let success = 0;
  let failed = 0;
  let unavailable = 0;
  for (const t of toFetch) {
    const outPath = path.join(ASEC_DIR, `carSingle-${t.asecId}.json`);
    if (fs.existsSync(outPath)) {
      log.attempts.push({...t, result: 'skipped_exists'});
      continue;
    }
    try {
      const r = await fetchOne(t.asecId);
      if (!r.ok) {
        failed++;
        log.attempts.push({asecId: t.asecId, carId: t.carId, result: 'failed', status: r.status, error: r.error});
        console.error('FAIL', t.asecId, r.error);
      } else if (!r.body || (typeof r.body === 'object' && !Object.keys(r.body).length)) {
        unavailable++;
        log.attempts.push({asecId: t.asecId, carId: t.carId, result: 'unavailable_empty'});
      } else {
        fs.writeFileSync(outPath, JSON.stringify(r.body, null, 2));
        success++;
        log.attempts.push({asecId: t.asecId, carId: t.carId, result: 'success', bytes: fs.statSync(outPath).size});
        process.stdout.write(`OK ${t.asecId} ${t.carId}\n`);
      }
    } catch (err) {
      failed++;
      log.attempts.push({asecId: t.asecId, carId: t.carId, result: 'failed', error: String(err.message || err)});
      console.error('ERR', t.asecId, err.message);
    }
    await sleep(delayMs);
  }

  log.finished_at = new Date().toISOString();
  log.summary = {
    attempted: toFetch.length,
    successful: success,
    failed,
    unavailable,
    still_cached_before: log.already_cached,
    carSingle_files_now: existingIds().size,
  };
  fs.writeFileSync(LOG, JSON.stringify(log, null, 2));
  console.log(JSON.stringify(log.summary, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
