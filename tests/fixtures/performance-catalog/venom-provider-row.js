/**
 * Shared Venom F5 provider-row builders for I3d fixtures (synthetic; not tw5126).
 *
 * Combines:
 * - Prefer-A9 nitro EIP path (39.17 / 40.13 / 41.09 at 0.96) via ★6 epic=4
 * - Same-star subtractive rank (4787 / 4889) via dense profiles + rank_effects
 *   matching `tests/reference-rank-conflict-isolation.test.js`
 */
export const VENOM_ID = 'hennessey-venom-f5';

const ATTRS = ['top_speed', 'acceleration', 'handling', 'nitro'];

/** Cumulative upgrade pattern; ★6 epic=4 for cross-star EIP gain (0.96). */
const PATTERN = {
  1: {stage: 2, common: 1, rare: 0, epic: 0},
  2: {stage: 4, common: 2, rare: 1, epic: 0},
  3: {stage: 6, common: 4, rare: 2, epic: 0},
  4: {stage: 9, common: 5, rare: 2, epic: 0},
  5: {stage: 12, common: 8, rare: 4, epic: 2},
  6: {stage: 14, common: 10, rare: 5, epic: 4},
};

function venomRankEffects() {
  return {
    top_speed: {common: 4, rare: 6, epic: 8},
    acceleration: {common: 8, rare: 12, epic: 16},
    handling: {common: 8, rare: 12, epic: 16},
    nitro: {common: 8, rare: 11, epic: 15},
  };
}

function venomUpgradeCosts() {
  return ATTRS.flatMap((metric) => {
    const rows = [];
    for (let slot = 1; slot <= 14; slot += 1) {
      let required_stars = 1;
      if (slot > 12) required_stars = 6;
      else if (slot > 9) required_stars = 5;
      else if (slot > 6) required_stars = 4;
      rows.push({metric, kind: 'stage', slot, required_stars, credits: 1000});
    }
    for (let slot = 1; slot <= 10; slot += 1) {
      let required_stars = 1;
      if (slot > 8) required_stars = 6;
      else if (slot > 5) required_stars = 5;
      rows.push({metric, kind: 'common', slot, required_stars, credits: 30000});
    }
    for (let slot = 1; slot <= 5; slot += 1) {
      rows.push({
        metric,
        kind: 'rare',
        slot,
        required_stars: slot <= 4 ? 1 : 6,
        credits: 60000,
      });
    }
    // ★5 epic=2; ★6 epic=4 — gate slots 3–4 at required_stars 6.
    for (let slot = 1; slot <= 4; slot += 1) {
      rows.push({
        metric,
        kind: 'epic',
        slot,
        required_stars: slot <= 2 ? 5 : 6,
        credits: 540000,
      });
    }
    return rows;
  });
}

function venomStarProfiles(nitro5) {
  const stats5 = {
    rank: 4889,
    top_speed_mph: 316.83717092181655,
    acceleration: 79.99,
    handling: 47.87,
    nitro: nitro5,
    star: 5,
  };
  const stats6 = {
    rank: 5114,
    top_speed_mph: 318.3284617831861,
    acceleration: 80.66,
    handling: 49.07,
    nitro: 45.61,
    star: 6,
  };
  return Object.fromEntries(Object.entries(PATTERN).map(([star, p]) => {
    const profile = {
      stage: p.stage,
      common: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.common])),
      rare: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.rare])),
      epic: Object.fromEntries(ATTRS.map((attribute) => [attribute, p.epic])),
    };
    if (Number(star) === 5) profile.stats = stats5;
    if (Number(star) === 6) profile.stats = stats6;
    return [star, profile];
  }));
}

/**
 * @param {string} provider
 * @param {number} nitro5
 */
export function venomProviderRow(provider, nitro5) {
  const star_profiles = venomStarProfiles(nitro5);
  const stats6 = star_profiles[6].stats;
  const noEip = {
    rank: 4894,
    top_speed_mph: 317.0857193987115,
    acceleration: 79.94,
    handling: 47.79,
    nitro: 41.77,
    star: 6,
  };
  const rank_effects = venomRankEffects();
  const upgrade_costs = venomUpgradeCosts();
  const raw = {
    max_stars: 6,
    star_profiles,
    no_eip_stats: noEip,
    max_stats: stats6,
    stock_stats: {rank: 3881, nitro: 24.07},
    rank_effects,
    upgrade_costs,
    upgrade_costs_complete: true,
    conflicts: [],
    calculation_blocked: false,
    source_releases: [{provider, release_id: `${provider}:venom-fixture`}],
  };
  return {
    car_id: VENOM_ID,
    name: 'Hennessey Venom F5',
    provider,
    release_id: `${provider}:venom-fixture`,
    max_stars: 6,
    max_stats: stats6,
    stock_stats: raw.stock_stats,
    no_eip_stats: noEip,
    rank_effects,
    upgrade_costs,
    upgrade_costs_complete: true,
    star_profiles,
    raw,
  };
}

export function venomTree(provider, nitro5) {
  return {[VENOM_ID]: venomProviderRow(provider, nitro5)};
}
