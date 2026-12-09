#!/usr/bin/env node
/**
 * Build a private garage-scoped reviewed identity overlay from:
 * - Dec 8 ownership export carId/name
 * - ASEC carsList id/brand/model
 * - existing REVIEWED_ALIASES
 *
 * Output stays under private/ (gitignored). Used only for local normalization.
 *
 *   node tools/asec_build_garage_identities.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {REVIEWED_ALIASES, resolveIdentity} from '../src/identity-map.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'private/validation-rc1/garage-reviewed-identities.json');

function slug(brand, model) {
  return `${brand}-${model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const garage = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/garage-2026-12-08.json'), 'utf8'));
const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'private/asec/carsList.json'), 'utf8'));
const bySlug = new Map(list.map((x) => [slug(x.brand, x.model), x]));
const byId = new Map(list.map((x) => [x.id, x]));

const overlay = [];
const seenAsec = new Set(REVIEWED_ALIASES.map((e) => e.asecId).filter((x) => x != null));
const seenCanonical = new Set(REVIEWED_ALIASES.map((e) => e.canonicalId));

for (const c of garage.cars.filter((x) => !x.locked)) {
  const existing = resolveIdentity({canonicalId: c.carId, a9Slug: c.carId, name: c.car});
  if (existing.match?.asecId != null) {
    continue; // already in REVIEWED_ALIASES
  }
  const hit = bySlug.get(c.carId);
  if (!hit) continue;
  if (seenAsec.has(hit.id) || seenCanonical.has(c.carId)) continue;
  overlay.push({
    canonicalId: c.carId,
    displayName: c.car,
    asecId: hit.id,
    a9Slug: c.carId,
    aliases: [c.car, `${hit.brand} ${hit.model}`],
    status: 'exact',
    notes: `Garage-scoped reviewed mapping ${c.carId} ↔ ASEC carsList ${hit.id} (${hit.brand} ${hit.model}) via exact slug match. Local research only; redistribution not authorized.`,
  });
  seenAsec.add(hit.id);
  seenCanonical.add(c.carId);
}

// Ensure manifesto + any asec-only reviewed stay; also map cached carSingles used by garage
const envelope = {
  generated_at: new Date().toISOString(),
  base_reviewed_aliases: REVIEWED_ALIASES.length,
  overlay_count: overlay.length,
  entries: overlay,
};
fs.mkdirSync(path.dirname(OUT), {recursive: true});
fs.writeFileSync(OUT, JSON.stringify(envelope, null, 2));
console.log(JSON.stringify({
  out: OUT,
  overlay: overlay.length,
  total_with_base: REVIEWED_ALIASES.length + overlay.length,
  sample: overlay.slice(0, 3),
}, null, 2));
