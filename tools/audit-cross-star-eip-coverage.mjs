#!/usr/bin/env node
/**
 * Read-only post-#81 fixed per-EIP coverage audit (tw5126 workspace export).
 * Distinguishes reference transfer coverage from immediately calculable saved configs.
 * Never writes personal/catalog state.
 *
 * Usage:
 *   node tools/audit-cross-star-eip-coverage.mjs /tmp/gl-audit-pr78/tw5126-workspace.json
 */
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {regularsCompleteInDraft} from '../src/custom-build-view.js';
import {resolveOwnedStarSlotLimits} from '../src/owned-star-slot-limits.js';

const ATTRS = ['top_speed', 'acceleration', 'handling', 'nitro'];
const KINDS = ['stage', 'common', 'rare'];
const UNSUPPORTED = Object.freeze(['ferrari-12-cilindri', 'mosler-super-gt']);

const path = process.argv[2];
if (!path) {
  console.error('Usage: node tools/audit-cross-star-eip-coverage.mjs <workspace.json>');
  process.exit(2);
}

const state = JSON.parse(readFileSync(path, 'utf8'));
const catalog = state.catalog || {};
const cars = (state.cars || []).filter((car) => car?.raw?.carId && car.raw?.locked !== true);

function ownedStars(car) {
  return Number.isInteger(car?.raw?.star) ? car.raw.star : null;
}

function maxStars(car, reference) {
  if (Number.isInteger(car?.maxStars)) return car.maxStars;
  const value = reference?.max_stars ?? reference?.raw?.max_stars;
  return Number.isInteger(value) ? value : null;
}

function profile(reference, star) {
  const map = reference?.star_profiles || reference?.raw?.star_profiles || {};
  return map[star] || map[String(star)] || null;
}

function epicSlots(reference, star) {
  const resolved = resolveOwnedStarSlotLimits(reference, star);
  return Object.fromEntries(ATTRS.map((attribute) => [attribute, resolved.limits?.[attribute]?.epic ?? null]));
}

function allZero(slots) {
  return ATTRS.every((attribute) => slots[attribute] === 0);
}

function anyPositive(slots) {
  return ATTRS.some((attribute) => Number.isInteger(slots[attribute]) && slots[attribute] > 0);
}

function hasMaxPair(reference, max) {
  const maxProfile = profile(reference, max);
  const maxFull = maxProfile?.stats || reference.max_stats || reference.raw?.max_stats;
  const maxNo = maxProfile?.no_eip_stats || reference.no_eip_stats || reference.raw?.no_eip_stats;
  return !!(maxFull && maxNo);
}

function draftFromParts(parts) {
  const values = {};
  for (const attribute of ATTRS) {
    values[attribute] = {};
    for (const kind of [...KINDS, 'epic']) {
      const value = parts?.[attribute]?.[kind];
      values[attribute][kind] = value == null ? '' : String(value);
    }
  }
  return {values};
}

const transfer = [];
const zeroBelowMax = [];
const unsupported = [];

for (const car of cars) {
  const id = car.raw.carId;
  const reference = catalog[id];
  if (!reference) continue;
  const owned = ownedStars(car);
  const max = maxStars(car, reference);
  if (!Number.isInteger(owned) || !Number.isInteger(max)) continue;
  const slots = epicSlots(reference, owned);

  if (UNSUPPORTED.includes(id)) {
    unsupported.push({id, owned, max, slots, reason: 'calculation_blocked_or_product_unsupported'});
    continue;
  }

  if (owned < max && allZero(slots) && profile(reference, owned)?.stats) {
    zeroBelowMax.push({id, owned, max});
  }

  if (
    owned < max
    && anyPositive(slots)
    && hasMaxPair(reference, max)
    && !(reference.calculation_blocked || reference.raw?.calculation_blocked)
  ) {
    const resolved = resolveOwnedStarSlotLimits(reference, owned);
    const draft = draftFromParts(car.parts);
    const regularsComplete = regularsCompleteInDraft(resolved.limits, draft);
    const installed = Object.fromEntries(ATTRS.map((attribute) => {
      const epic = car.parts?.[attribute]?.epic;
      return [attribute, Number.isInteger(epic) ? epic : null];
    }));
    const knownInstalled = ATTRS.every((attribute) => installed[attribute] != null);
    const estimate = estimateCustomBuildStats({
      reference,
      ownedStars: owned,
      installedEpics: knownInstalled ? installed : {},
      enabled: true,
      modifiers: {regularsComplete},
    });
    transfer.push({
      id,
      owned,
      max,
      slots,
      regularsComplete,
      knownInstalled,
      installed,
      estimate: {
        ok: estimate.ok,
        reason: estimate.reason ?? null,
        model: estimate.model ?? null,
        attributes: Object.keys(estimate.attributes || {}),
      },
    });
  }
}

const complete = transfer.filter((row) => row.regularsComplete);
const pending = transfer.filter((row) => !row.regularsComplete);
const calculable = transfer.filter((row) => row.estimate.ok);

const summary = {
  audit: 'post81-fixed-per-eip-coverage',
  source: resolve(path),
  unlocked: cars.length,
  potential_below_max_transfer_vehicles: transfer.length,
  transfer_ids: transfer.map((row) => row.id),
  regular_complete_transfer_vehicles: complete.length,
  regular_complete_ids: complete.map((row) => row.id),
  pending_regular_completion: pending.length,
  pending_ids: pending.map((row) => row.id),
  immediately_calculable_saved_configurations: calculable.length,
  immediately_calculable_ids: calculable.map((row) => row.id),
  zero_eip_slot_full_reference_candidates_below_max: zeroBelowMax.length,
  zero_eip_slot_ids: zeroBelowMax.map((row) => row.id),
  unsupported: unsupported.length,
  unsupported_ids: unsupported.map((row) => row.id),
  note: 'Reference transfer coverage is independent of whether a saved configuration currently completes regulars.',
};

const outDir = process.env.GL_COVERAGE_OUT
  ? resolve(process.env.GL_COVERAGE_OUT)
  : resolve('tmp/pr81-coverage');
mkdirSync(outDir, {recursive: true});
const outPath = `${outDir}/coverage.json`;
writeFileSync(outPath, JSON.stringify({...summary, transfer, zeroBelowMax, unsupported}, null, 2));
console.log(JSON.stringify({...summary, wrote: outPath}, null, 2));
