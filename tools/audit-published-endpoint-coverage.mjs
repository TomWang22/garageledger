#!/usr/bin/env node
/**
 * Read-only published-endpoint coverage for an unlocked garage export.
 * Counts ranks and metrics recovered from numeric, non-conflicted endpoints
 * versus withheld. Never writes the workspace, catalog, or personal garage.
 *
 * Usage:
 *   node tools/audit-published-endpoint-coverage.mjs <workspace.json>
 */
import {readFileSync} from 'node:fs';
import {resolveGarageRank} from '../src/collection-rank.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {resolveSavedBuild} from '../src/saved-build-resolution.js';
import {
  configuredPublishedRank,
  readGoldMaxReferenceMetrics,
  readPublishedEndpointMetrics,
} from '../src/published-endpoint-metrics.js';
import {goldMaxConfigurationEligibility} from '../src/gold-max-config.js';
import {installedFromParts, rankTablesFromReference} from '../src/reference-rank.js';
import {isStockPartsConfirmedZero} from '../src/stock-config.js';
import {compatiblePackageParts} from '../src/schedule-parts.js';

const path = process.argv[2];
if (!path) {
  console.error('Usage: node tools/audit-published-endpoint-coverage.mjs <workspace.json>');
  process.exit(2);
}

const state = JSON.parse(readFileSync(path, 'utf8'));
const catalog = state.catalog || {};
const unlocked = (state.cars || []).filter((car) => car?.raw?.carId && car.raw.locked !== true);

function installedMap(parts) {
  if (!parts || typeof parts !== 'object') return null;
  const metrics = ['top_speed', 'acceleration', 'handling', 'nitro'];
  const out = {};
  for (const metric of metrics) {
    const row = parts[metric];
    if (!row || typeof row !== 'object') return null;
    out[metric] = {
      stage: row.stage,
      common: row.common,
      rare: row.rare,
      epic: row.epic,
    };
  }
  return out;
}

function maxStarsOf(reference) {
  const value = reference?.max_stars ?? reference?.raw?.max_stars;
  return Number.isInteger(value) && value >= 1 ? value : null;
}

function packageStarsFor(car, reference, installed) {
  const stars = car?.raw?.upgStar;
  if (!Number.isInteger(stars) || stars < 1 || !installed) return null;
  const expected = compatiblePackageParts(reference, stars, 'all_installed')?.parts ?? null;
  if (!expected) return null;
  const metrics = ['top_speed', 'acceleration', 'handling', 'nitro'];
  const kinds = ['stage', 'common', 'rare', 'epic'];
  const matches = metrics.every((metric) => kinds.every((kind) => (
    Number.isInteger(expected[metric]?.[kind]) && installed[metric]?.[kind] === expected[metric][kind]
  )));
  return matches ? stars : null;
}

function endpointRead(car, reference, installed, packageStars, selectedProvider) {
  if (isStockPartsConfirmedZero(car?.parts)) {
    return readPublishedEndpointMetrics(reference, {endpoint: 'stock', selectedProvider});
  }
  if (packageStars != null && packageStars === maxStarsOf(reference)) {
    return readGoldMaxReferenceMetrics(reference, {selectedProvider});
  }
  if (packageStars != null) {
    return readPublishedEndpointMetrics(reference, {
      endpoint: 'star_profile',
      stars: packageStars,
      selectedProvider,
    });
  }
  return null;
}

const counts = {
  unlocked: unlocked.length,
  exactPublishedConfigurations: 0,
  rankRecovered: 0,
  rankWithheld: 0,
  notExactConfiguration: 0,
  metricsRecovered: 0,
  metricsWithheld: 0,
  selectionRequired: 0,
  calculationBlocked: 0,
  blockedRankRecovered: 0,
  blockedRankWithheld: 0,
  blockedNotExact: 0,
  autoShowsRecoveredRank: 0,
  models: {},
  withheldReasons: {},
};

const named = {};

for (const car of unlocked) {
  const id = car.raw.carId;
  const reference = catalog[id];
  const installed = installedMap(car.parts);
  const selectedProvider = car.raw?.compatible_endpoint_provider ?? null;
  const stock = isStockPartsConfirmedZero(car.parts);
  const packageStars = packageStarsFor(car, reference, installed);
  const published = configuredPublishedRank(reference, {
    ownedStars: car.raw?.star,
    packageStars: stock ? 0 : packageStars,
    installed: installedFromParts(car.parts) || installed,
    selectedProvider,
  });
  const read = endpointRead(car, reference, installed, packageStars, selectedProvider);
  const blocked = reference?.raw?.calculation_blocked === true;
  if (blocked) counts.calculationBlocked += 1;

  if (published.applicable) {
    counts.exactPublishedConfigurations += 1;
    if (published.rank != null) {
      counts.rankRecovered += 1;
      counts.models[published.model || 'unknown'] = (counts.models[published.model || 'unknown'] || 0) + 1;
      if (blocked) counts.blockedRankRecovered += 1;
    } else {
      counts.rankWithheld += 1;
      const reason = published.withheldReason || 'unpublished';
      counts.withheldReasons[reason] = (counts.withheldReasons[reason] || 0) + 1;
      if (blocked) counts.blockedRankWithheld += 1;
    }
  } else {
    counts.notExactConfiguration += 1;
    if (blocked) counts.blockedNotExact += 1;
  }

  if (read?.providerSelection?.required) counts.selectionRequired += 1;
  if (read?.stats) {
    for (const key of ['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']) {
      if (typeof read.stats[key] === 'number') counts.metricsRecovered += 1;
      else if (read.withheld?.[key]) counts.metricsWithheld += 1;
    }
  }

  const auto = resolveGarageRank(car, {catalog, displayMode: 'Auto'});
  if (published.rank != null && auto.rank === published.rank) counts.autoShowsRecoveredRank += 1;

  const watch = new Set([
    'mosler-super-gt',
    'ferrari-12-cilindri',
    'mercedes-benz-clk-gtr',
    'lamborghini-murcielago-lp-640-roadster',
  ]);
  if (watch.has(id)) {
    const saved = resolveSavedBuild(car, catalog);
    const stockColumn = resolveCollectionStats(car, {mode: 'Stock', catalog});
    const goldColumn = resolveCollectionStats(car, {mode: 'Gold-max', catalog});
    const tables = rankTablesFromReference(reference);
    named[id] = {
      stars: car.raw.star,
      upgStar: car.raw.upgStar,
      partsEmpty: Object.keys(car.parts || {}).length === 0,
      stockParts: stock,
      evoActive: car?.evo_configuration?.active_mode === 'evo',
      calculationBlocked: blocked,
      hasRk: tables.rk != null,
      hasPr: tables.pr != null,
      publishedModel: published.model,
      publishedRank: published.rank,
      withheldReason: published.withheldReason,
      selectionRequired: read?.providerSelection?.required === true
        || published.providerSelection?.required === true,
      selectionMetrics: read?.providerSelection?.metrics
        ?? published.providerSelection?.metrics
        ?? [],
      endpointMetrics: read?.stats ?? null,
      endpointWithheld: read?.withheld ?? null,
      auto,
      savedRank: saved.rank?.value ?? null,
      savedOk: saved.ok,
      stockColumn: {
        source: stockColumn.source,
        rank: stockColumn.stats?.rank ?? null,
        handling: stockColumn.stats?.handling ?? null,
        nitro: stockColumn.stats?.nitro ?? null,
        selectionRequired: stockColumn.providerSelection?.required === true,
      },
      goldColumn: {
        source: goldColumn.source,
        rank: goldColumn.stats?.rank ?? null,
        handling: goldColumn.stats?.handling ?? null,
        nitro: goldColumn.stats?.nitro ?? null,
      },
      goldMaxEligibility: ((eligibility) => ({
        ok: eligibility.ok,
        reasons: eligibility.reasons,
      }))(goldMaxConfigurationEligibility(car, catalog)),
    };
  }
}

const report = {
  source: path,
  readOnly: true,
  counts,
  named,
};

const failures = [];
const mosler = named['mosler-super-gt'];
if (mosler) {
  if (mosler.auto?.rank !== 3944 || mosler.savedRank !== 3944 || mosler.stockColumn.rank !== 3944) {
    failures.push(`Mosler stock rank did not reach Auto/saved/Stock (auto ${mosler.auto?.rank}, saved ${mosler.savedRank}, stock ${mosler.stockColumn.rank})`);
  }
  if (mosler.publishedModel !== 'published_stock_endpoint') {
    failures.push(`Mosler model ${mosler.publishedModel}`);
  }
}
const ferrari = named['ferrari-12-cilindri'];
if (ferrari) {
  if (ferrari.auto?.rank !== 2265 || ferrari.endpointMetrics?.handling != null || ferrari.endpointMetrics?.nitro != null) {
    failures.push('Ferrari did not keep agreeing stock metrics while withholding handling and nitro');
  }
  if (ferrari.selectionRequired !== true) {
    failures.push('Ferrari conflict did not require provider selection');
  }
}
const clk = named['mercedes-benz-clk-gtr'];
if (clk) {
  // Personal CLK parts now match the published gold-max package; rank may
  // resolve while bulk gold-max eligibility stays deferred for evidence review.
  if (clk.partsEmpty === true) {
    failures.push('CLK parts unexpectedly empty');
  }
  if (clk.publishedRank !== 3575 || clk.auto?.rank !== 3575) {
    failures.push(`CLK published/Auto rank ${clk.publishedRank}/${clk.auto?.rank}`);
  }
  if (clk.goldColumn.rank !== 3575) {
    failures.push(`CLK gold-max column rank ${clk.goldColumn.rank}`);
  }
  if (clk.goldMaxEligibility.ok !== false
    || !clk.goldMaxEligibility.reasons.includes('deferred_insufficient_evidence_review')) {
    failures.push('CLK deferred gold-max eligibility was cleared');
  }
}

console.log(JSON.stringify(report, null, 2));
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
