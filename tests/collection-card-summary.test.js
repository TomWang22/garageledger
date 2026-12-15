/**
 * Priority E — Collection card headline (rank + owned-star target + completion tone).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, describe, test} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {
  COMPLETION_TONES,
  resolveCardHeadline,
  resolveCompletionTone,
} from '../src/collection-card-summary.js';
import {maxPartsFromReference} from '../src/gold-max-config.js';
import {resolveInstalledBuild} from '../src/installed-build.js';
import {noEipPartsFromReference} from '../src/no-eip-config.js';
import {resolveConfigurationCompletion} from '../src/performance-progress.js';

const KIMERA = JSON.parse(fs.readFileSync(
  new URL('./fixtures/kimera-workspace-rank-schema.json', import.meta.url),
  'utf8',
));
const METRICS = ['top_speed', 'acceleration', 'handling', 'nitro'];

function fill(n, epic = 0) {
  return Object.fromEntries(METRICS.map((metric) => [metric, {stage: n, common: n, rare: n, epic}]));
}

function profile(n, epic = 0) {
  return {
    stage: n,
    common: Object.fromEntries(METRICS.map((m) => [m, n])),
    rare: Object.fromEntries(METRICS.map((m) => [m, n])),
    epic: Object.fromEntries(METRICS.map((m) => [m, epic])),
    stats: {rank: 1000 + n * 100, top_speed_mph: 180 + n, acceleration: 50 + n, handling: 40 + n, nitro: 30 + n},
  };
}

function reference(maxStars = 6, {epicAtMax = 0, noEip = false} = {}) {
  const star_profiles = {};
  for (let n = 1; n <= maxStars; n++) star_profiles[n] = profile(n, n === maxStars ? epicAtMax : 0);
  const noEipStats = noEip ? {rank: 1550, top_speed_mph: 185, acceleration: 55, handling: 45, nitro: 35} : undefined;
  return {
    car_id: 'fixture',
    max_stars: maxStars,
    stock_stats: {rank: 900, top_speed_mph: 170, acceleration: 40, handling: 30, nitro: 20},
    max_stats: star_profiles[maxStars].stats,
    no_eip_stats: noEipStats,
    raw: {
      max_stars: maxStars,
      calculation_blocked: false,
      conflicts: [],
      star_profiles,
      no_eip_stats: noEipStats,
      upgrade_costs_complete: true,
      upgrade_costs: METRICS.flatMap((metric) => {
        const rows = [];
        for (let slot = 1; slot <= maxStars; slot++) {
          rows.push({metric, kind: 'stage', slot, required_stars: slot, credits: 100});
          rows.push({metric, kind: 'common', slot, required_stars: slot, credits: 50});
          rows.push({metric, kind: 'rare', slot, required_stars: slot, credits: 75});
        }
        return rows;
      }),
    },
  };
}

function vehicle({star, upgStar, parts, evoMode = null, rawEvo = false}) {
  return {
    raw: {carId: 'fixture', car: 'Fixture GT', star, upgStar, locked: false, evo: rawEvo},
    parts,
    maxStars: 6,
    ...(evoMode ? {evo_configuration: {active_mode: evoMode}} : {}),
  };
}

function calculated(rank) {
  return {
    source: 'saved_build_calculated',
    label: 'Calculated',
    stats: {rank, top_speed_mph: 181, acceleration: 51, handling: 41, nitro: 31},
    metricBases: {
      top_speed_mph: 'saved_build_calculated',
      acceleration: 'saved_build_calculated',
      handling: 'saved_build_calculated',
      nitro: 'saved_build_calculated',
      rank: 'saved_build_calculated',
    },
  };
}

describe('completion tones', () => {
  const tone = (kind, extra = {}, ctx = {owned: 3, maxStars: 6}) => resolveCompletionTone({kind, ...extra}, ctx);

  test('every tone is a known token with a visible label', () => {
    for (const kind of ['gold_max', 'fully_upgraded_current', 'upgraded_through', 'regulars_no_eip',
      'package_fill', 'custom', 'stock', 'historical', 'unknown', 'evo_tuned', 'something_new']) {
      const result = tone(kind, {packageStars: 2, label: 'Historical 2★ (parts unknown)'});
      assert.ok(COMPLETION_TONES.includes(result.tone), kind);
      assert.ok(result.label.length > 0, kind);
    }
  });

  test('gold only for gold-max evidence; green for complete below max with a star label', () => {
    assert.deepEqual(tone('gold_max', {packageStars: 6}, {owned: 6, maxStars: 6}), {tone: 'gold', label: 'Gold-max complete'});
    assert.deepEqual(tone('fully_upgraded_current', {packageStars: 2}, {owned: 2, maxStars: 6}),
      {tone: 'green', label: 'Complete at 2★'});
  });

  test('max stars with incomplete upgrades is blue; the same evidence below max is amber', () => {
    assert.equal(tone('upgraded_through', {packageStars: 4}, {owned: 6, maxStars: 6}).tone, 'blue');
    assert.equal(tone('upgraded_through', {packageStars: 4}, {owned: 5, maxStars: 6}).tone, 'amber');
    assert.equal(tone('custom', {}, {owned: 6, maxStars: 6}).tone, 'blue');
    assert.equal(tone('custom', {}, {owned: 5, maxStars: 6}).tone, 'amber');
    assert.equal(tone('regulars_no_eip', {packageStars: 6}, {owned: 6, maxStars: 6}).tone, 'blue');
    assert.match(tone('regulars_no_eip', {packageStars: 6}, {owned: 6, maxStars: 6}).label, /EIPs not installed/);
  });

  test('stock is slate below max; historical and unknown are neutral', () => {
    assert.deepEqual(tone('stock', {packageStars: 0}, {owned: 2, maxStars: 6}), {tone: 'slate', label: 'Stock'});
    assert.equal(tone('stock', {packageStars: 0}, {owned: 6, maxStars: 6}).tone, 'blue');
    assert.equal(tone('historical', {label: 'Historical 4★ (parts unknown)'}).tone, 'unknown');
    assert.equal(tone('unknown').tone, 'unknown');
  });

  test('EVO Tuned is never a completion tone (it is an additive indicator)', () => {
    assert.equal(tone('evo_tuned').tone, 'unknown');
    assert.ok(!COMPLETION_TONES.includes('purple'));
  });
});

describe('gold-max requires a full-EIP endpoint', () => {
  test('installed build records which published endpoint the parts matched', () => {
    const resolved = resolveInstalledBuild(vehicle({star: 5, upgStar: 4, parts: fill(4)}), reference());
    assert.equal(resolved.kind, 'package_fill');
    assert.equal(resolved.packageEndpoint, 'star_profile');
  });

  test('Kimera fixture: no-EIP package at max is blue, full package is gold', () => {
    const ref = KIMERA.catalog_reference;
    const max = ref.max_stars ?? ref.raw.max_stars;
    const kimera = (parts) => ({raw: {carId: ref.car_id, star: max, upgStar: max}, parts, maxStars: max});
    const noEip = resolveCardHeadline({car: kimera(noEipPartsFromReference(ref)), reference: ref});
    assert.equal(noEip.progress.installedBuild.packageEndpoint, 'no_eip');
    assert.equal(noEip.completion.kind, 'regulars_no_eip');
    assert.deepEqual(noEip.tone, {tone: 'blue', label: 'Max stars · EIPs not installed'});
    const full = resolveCardHeadline({car: kimera(maxPartsFromReference(ref)), reference: ref});
    assert.equal(full.completion.kind, 'gold_max');
    assert.equal(full.tone.tone, 'gold');
  });

  test('regular upgrades complete without EIPs at max stars is not gold-max', () => {
    const completion = resolveConfigurationCompletion({
      kind: 'package_fill',
      packageEndpoint: 'no_eip',
      owned: 6,
      installedProfileForCalc: 6,
    }, {maxStars: 6});
    assert.equal(completion.kind, 'regulars_no_eip');
    assert.notEqual(completion.kind, 'gold_max');
  });

  test('star-profile or gold-max endpoint at max stars stays gold-max', () => {
    for (const packageEndpoint of ['star_profile', 'gold_max']) {
      const completion = resolveConfigurationCompletion({
        kind: 'package_fill', packageEndpoint, owned: 6, installedProfileForCalc: 6,
      }, {maxStars: 6});
      assert.equal(completion.kind, 'gold_max', packageEndpoint);
    }
  });
});

describe('card headline', () => {
  test('below max: target is the owned-star full rank, never the ultimate gold-max', () => {
    const ref = reference();
    const headline = resolveCardHeadline({
      car: vehicle({star: 2, upgStar: 2, parts: fill(2)}),
      resolution: calculated(1150),
      reference: ref,
      garageRank: {rank: 1150, label: 'Calculated', source: 'calculated'},
    });
    assert.equal(headline.mode, 'standard');
    assert.equal(headline.rankDisplay, '1,150');
    assert.equal(headline.targetRank, ref.raw.star_profiles[2].stats.rank);
    assert.notEqual(headline.targetRank, ref.raw.star_profiles[6].stats.rank);
    assert.equal(headline.targetStars, 2);
    assert.equal(headline.remaining, 50);
    assert.equal(headline.remainingText, '50 to full 2★');
    assert.equal(headline.tone.tone, 'green');
    assert.equal(headline.tone.label, 'Complete at 2★');
  });

  test('canonical garage rank wins over resolution rank in the headline', () => {
    const headline = resolveCardHeadline({
      car: vehicle({star: 2, upgStar: 2, parts: fill(2)}),
      resolution: calculated(1150),
      reference: reference(),
      garageRank: {rank: 1234, label: 'Imported', source: 'imported_manual_rank'},
    });
    assert.equal(headline.rankDisplay, '1,234');
    assert.equal(headline.provenance, 'Imported');
    assert.match(headline.provenanceNote, /Historical imported performance/);
  });

  test('historical parts-unknown shows the target but withholds remaining and completion', () => {
    const headline = resolveCardHeadline({
      car: vehicle({star: 5, upgStar: 4, parts: {}}),
      resolution: calculated(1400),
      reference: reference(),
      garageRank: {rank: 1400, label: 'Imported', source: 'imported_manual_rank'},
    });
    assert.equal(headline.completion.kind, 'historical');
    assert.equal(headline.tone.tone, 'unknown');
    assert.equal(headline.targetRank, 1500);
    assert.equal(headline.remaining, null);
    assert.equal(headline.remainingText, null);
  });

  test('rank equality alone never upgrades completion', () => {
    // Custom parts whose rank happens to equal the owned-star target stay partial.
    const parts = fill(3);
    parts.nitro.rare = 1;
    const headline = resolveCardHeadline({
      car: vehicle({star: 3, upgStar: 3, parts}),
      resolution: calculated(1300),
      reference: reference(),
      garageRank: {rank: 1300, label: 'Calculated', source: 'calculated'},
    });
    assert.equal(headline.remaining, 0);
    assert.equal(headline.tone.tone, 'amber');
    assert.doesNotMatch(headline.tone.label, /Complete/);
  });

  test('EVO Tuned: tuned rank vs original gold-max baseline; standard tone kept', () => {
    const headline = resolveCardHeadline({
      car: vehicle({star: 6, upgStar: 6, parts: fill(6), evoMode: 'evo'}),
      resolution: {...calculated(1800), source: 'manual', label: 'Manual'},
      reference: reference(),
      garageRank: {rank: 1800, label: 'Manual', source: 'manual'},
      comparison: {
        sourceKind: 'manual',
        rows: [{key: 'rank', goldMax: 1600, tuned: 1800, delta: 200}],
      },
    });
    assert.equal(headline.mode, 'evo');
    assert.equal(headline.label, 'Tuned rank');
    assert.equal(headline.rankDisplay, '1,800');
    assert.equal(headline.goldMaxRank, 1600);
    assert.equal(headline.goldMaxDisplay, '1,600');
    assert.deepEqual(headline.goldMaxDelta, {text: '+200', tone: 'positive'});
    assert.equal(headline.goldMaxState, 'available');
    assert.equal(headline.tone.tone, 'gold');
    assert.equal(headline.targetRank, undefined);
  });

  test('EVO baseline withheld or missing is disclosed, never invented', () => {
    const base = {
      car: vehicle({star: 6, upgStar: 6, parts: fill(6), evoMode: 'evo'}),
      resolution: calculated(1800),
      reference: reference(),
      garageRank: {rank: 1800, label: 'Calculated', source: 'calculated'},
    };
    assert.equal(resolveCardHeadline({...base, comparison: {withheld: true, rows: null}}).goldMaxState, 'withheld');
    const missing = resolveCardHeadline({...base, comparison: null});
    assert.equal(missing.goldMaxState, 'unavailable');
    assert.equal(missing.goldMaxDelta, null);
  });

  test('raw.evo alone keeps the standard headline', () => {
    const headline = resolveCardHeadline({
      car: vehicle({star: 2, upgStar: 2, parts: fill(2), rawEvo: true}),
      resolution: calculated(1150),
      reference: reference(),
    });
    assert.equal(headline.mode, 'standard');
    assert.equal(headline.label, 'Rank');
  });
});

describe('VehicleCard rendering', () => {
  let vite;
  let VehicleCard;
  before(async () => {
    vite = await createServer({configFile: false, server: {middlewareMode: true, hmr: false, watch: null, ws: false}});
    ({VehicleCard} = await vite.ssrLoadModule('/src/VehicleCard.jsx'));
  });
  after(async () => { await vite?.close(); });

  function render(props) {
    const markup = renderToStaticMarkup(createElement(VehicleCard, props));
    return {markup, text: markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')};
  }

  test('rank headline is the first card section and rank is not repeated below', () => {
    const {markup, text} = render({
      car: vehicle({star: 2, upgStar: 2, parts: fill(2)}),
      resolution: calculated(1150),
      reference: reference(),
      rankDisclosure: {rank: 1150, label: 'Calculated', source: 'calculated'},
    });
    assert.match(markup, /^<article[^>]*data-completion-tone="green"[^>]*><section class="vehicle-rank-headline"/);
    assert.equal((markup.match(/data-stat="rank"/g) || []).length, 1);
    assert.equal((text.match(/1,150/g) || []).length, 1);
    assert.match(markup, /<div class="vehicle-rank-bar" aria-hidden="true"><div class="vehicle-perf-track"/);
    assert.match(text, /Rank 1,150 \/ 1,200/);
    assert.match(text, /Complete at 2★/);
    assert.match(text, /50 to full 2★/);
    assert.doesNotMatch(text, /1,600/, 'ultimate max-star rank is not the default target');
    // Four performance bars stay below; rank bar lives in the headline.
    assert.equal((markup.match(/class="stat vehicle-stat"/g) || []).length, 4);
    assert.doesNotMatch(markup, /class="muted vehicle-completion"/);
  });

  test('EVO Tuned card: purple indicator plus completion, gold-max described as original', () => {
    const {markup, text} = render({
      car: vehicle({star: 6, upgStar: 6, parts: fill(6), evoMode: 'evo'}),
      resolution: {...calculated(1800), source: 'manual', label: 'Manual'},
      reference: reference(),
      rankDisclosure: {rank: 1800, label: 'Manual', source: 'manual'},
    });
    assert.match(markup, /data-rank-mode="evo"/);
    assert.match(markup, /class="vehicle-evo-mode" data-evo-mode="evo"/);
    assert.match(markup, /class="vehicle-completion-chip" data-completion-tone="gold"/);
    assert.match(text, /Tuned rank 1,800/);
    assert.match(text, /Original gold-max/);
    assert.doesNotMatch(text, /max(imum)? EVO|EVO max/i);
    assert.equal((markup.match(/data-stat="rank"/g) || []).length, 1);
  });
});
