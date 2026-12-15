import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';

const LABEL = 'equal-increment assumption (unvalidated)';

const epic = (topSpeed, acceleration, handling, nitro) => ({
  top_speed: topSpeed,
  acceleration,
  handling,
  nitro,
});

const kimeraNoEip = {
  rank: 2970,
  top_speed_mph: 184.05,
  acceleration: 80.18,
  handling: 77,
  nitro: 55.39,
  star: 5,
};
const kimeraFull = {
  rank: 3108,
  top_speed_mph: 185.044,
  acceleration: 80.98,
  handling: 78.18,
  nitro: 57.43,
  star: 5,
};

function kimera() {
  return {
    car_id: 'kimera-evo37',
    provider: 'asec',
    release_id: 'asec:kimera',
    max_stars: 5,
    star_profiles: {
      4: {
        epic: epic(0, 0, 0, 0),
        stats: {rank: 2800, top_speed_mph: 180, acceleration: 79, handling: 76, nitro: 54, star: 4},
      },
      5: {
        epic: epic(2, 2, 2, 2),
        stats: kimeraFull,
      },
    },
    no_eip_stats: kimeraNoEip,
  };
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} !~ ${expected}`);
}

test('estimates Kimera top speed at 5 stars with 1 of 2 EIPs installed', () => {
  const result = estimateCustomBuildStats({
    reference: kimera(),
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
  });
  const span = 185.044 - 184.05;
  assert.equal(result.ok, true);
  assert.equal(result.label, LABEL);
  assert.equal(result.reason, undefined);
  assert.deepEqual(Object.keys(result.attributes), ['top_speed']);
  const topSpeed = result.attributes.top_speed;
  close(topSpeed.estimatedStat, 184.05 + span * (1 / 2));
  close(topSpeed.estimatedMissingGain, 185.044 - topSpeed.estimatedStat);
  close(topSpeed.estimatedPerEip, span / 2);
  assert.ok(Math.abs(topSpeed.estimatedPerEip - span / 8) > 0.1);
});

test('withholds a Manifesto-like car when no-EIP metrics are null', () => {
  const reference = {
    car_id: 'lamborghini-manifesto',
    max_stars: 6,
    star_profiles: {
      6: {
        epic: epic(4, 4, 4, 4),
        stats: {rank: 4000, top_speed_mph: 220, acceleration: 80, handling: 70, nitro: 60, star: 6},
      },
    },
    no_eip_stats: {rank: null, top_speed_mph: null, acceleration: null, handling: null, nitro: null, star: 6},
  };
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 6,
    installedEpics: epic(0, 0, 0, 0),
    enabled: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.label, LABEL);
  assert.equal(result.reason, 'endpoint_unavailable');
  assert.deepEqual(result.attributes, {});
});

test('estimates below max stars from the owned full endpoint and max-star per-EIP gain', () => {
  const reference = {
    car_id: 'below-max',
    max_stars: 6,
    star_profiles: {
      4: {
        epic: epic(0, 1, 1, 0),
        stats: {rank: 2000, top_speed_mph: 190, acceleration: 70, handling: 60, nitro: 40, star: 4},
      },
      6: {
        epic: epic(4, 4, 4, 4),
        stats: {rank: 2500, top_speed_mph: 220, acceleration: 80, handling: 70, nitro: 60, star: 6},
      },
    },
    no_eip_stats: {rank: 2300, top_speed_mph: 100, acceleration: 50, handling: 40, nitro: 30, star: 6},
  };
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 4,
    installedEpics: {acceleration: 0, handling: 1},
    enabled: true,
  });
  assert.equal(result.ok, true);
  assert.equal(result.label, LABEL);
  assert.equal(result.model, 'cross_star_fixed_per_eip');
  assert.equal(result.reason, undefined);
  const gain = (full, none) => (full - none) / 4;
  const top = result.attributes.top_speed;
  const acc = result.attributes.acceleration;
  const hand = result.attributes.handling;
  const nitro = result.attributes.nitro;
  assert.equal(top.exact, true);
  assert.equal(top.estimatedStat, 190);
  assert.equal(top.estimatedPerEip, null);
  assert.equal(top.estimatedMissingGain, 0);
  close(acc.estimatedPerEip, gain(80, 50));
  close(acc.estimatedStat, 70 - gain(80, 50));
  close(acc.estimatedMissingGain, gain(80, 50));
  assert.equal(acc.exact, undefined);
  assert.equal(hand.exact, true);
  assert.equal(hand.estimatedStat, 60);
  assert.equal(nitro.exact, true);
  assert.equal(nitro.estimatedStat, 40);
  const blob = JSON.stringify(result);
  assert.equal(blob.includes('100'), false, 'max-star no-EIP top speed is not the below-max baseline');
  assert.equal(blob.includes('50'), false, 'max-star no-EIP acceleration is not the below-max baseline');
  assert.equal(blob.includes('rank_validated'), false);
  assert.equal(blob.includes('reuse_authorized'), false);
});

test('estimates below max stars from a true same-star no-EIP endpoint', () => {
  const reference = {
    car_id: 'same-star-no-eip',
    provider: 'asec',
    release_id: 'asec:mid',
    max_stars: 6,
    star_profiles: {
      4: {
        epic: epic(1, 0, 0, 1),
        stats: {rank: 1500, top_speed_mph: 190, acceleration: 70, handling: 60, nitro: 40, star: 4, source: 'asec', release: 'asec:mid'},
        no_eip_stats: {rank: 1400, top_speed_mph: 188, acceleration: 70, handling: 60, nitro: 38, star: 4, source: 'asec', release: 'asec:mid'},
      },
    },
    no_eip_stats: {rank: 2300, top_speed_mph: 100, acceleration: 50, handling: 40, nitro: 30, star: 6},
  };
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 4,
    installedEpics: {top_speed: 0, nitro: 1},
    enabled: true,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.attributes), ['top_speed', 'nitro']);
  close(result.attributes.top_speed.estimatedStat, 188);
  close(result.attributes.top_speed.estimatedMissingGain, 2);
  close(result.attributes.top_speed.estimatedPerEip, 2);
  close(result.attributes.nitro.estimatedStat, 40);
  close(result.attributes.nitro.estimatedMissingGain, 0);
  close(result.attributes.nitro.estimatedPerEip, 2);
});

test('withholds Camaro when every attribute has zero EIP slots', () => {
  const reference = {
    car_id: 'chevrolet-camaro-lt',
    max_stars: 3,
    star_profiles: {
      3: {
        epic: epic(0, 0, 0, 0),
        stats: {rank: 1800, top_speed_mph: 170, acceleration: 70, handling: 60, nitro: 50, star: 3},
      },
    },
    no_eip_stats: {rank: 1800, top_speed_mph: 170, acceleration: 70, handling: 60, nitro: 50, star: 3},
  };
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 3,
    installedEpics: epic(0, 0, 0, 0),
    enabled: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'zero_eip_slots');
  assert.deepEqual(result.attributes, {});
});

test('withholds the estimate unless enabled is true', () => {
  const input = {
    reference: kimera(),
    ownedStars: 5,
    installedEpics: {top_speed: 1},
  };
  for (const enabled of [false, undefined, 'true']) {
    const result = estimateCustomBuildStats({...input, enabled});
    assert.equal(result.ok, false);
    assert.equal(result.label, LABEL);
    assert.equal(result.reason, 'disabled');
    assert.deepEqual(result.attributes, {});
  }
});

test('does not return a rank estimate or validated flags', () => {
  const result = estimateCustomBuildStats({
    reference: kimera(),
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
    enabled: true,
  });
  assert.equal(result.ok, true);
  const blob = JSON.stringify(result);
  assert.equal(blob.includes('"rank"'), false);
  assert.equal(blob.includes('2970'), false);
  assert.equal(blob.includes('3108'), false);
  assert.equal(Object.hasOwn(result, 'rank'), false);
  assert.equal(Object.hasOwn(result.attributes, 'rank'), false);
  const flagged = (key) => key === 'rank' || key.toLowerCase().includes('valid');
  assert.equal(Object.keys(result).some(flagged), false);
  for (const value of Object.values(result.attributes)) {
    assert.equal(Object.keys(value).some(flagged), false);
    assert.deepEqual(Object.keys(value).sort(), ['estimatedMissingGain', 'estimatedPerEip', 'estimatedStat']);
  }
});

test('withholds when endpoint car ids are not the same vehicle', () => {
  const drifted = kimera();
  drifted.no_eip_stats = {...drifted.no_eip_stats, car_id: 'other-car'};
  const result = estimateCustomBuildStats({
    reference: drifted,
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'vehicle_mismatch');
  assert.deepEqual(result.attributes, {});
});

test('withholds when modifiers indicate EVO or overclock', () => {
  const input = {
    reference: kimera(),
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
  };
  for (const modifiers of [{evo: true}, {oc: true}, {overclock: true}]) {
    const result = estimateCustomBuildStats({...input, modifiers});
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'evo_oc');
    assert.deepEqual(result.attributes, {});
  }
});

test('withholds when regulars are not on the shared full baseline', () => {
  const result = estimateCustomBuildStats({
    reference: kimera(),
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
    modifiers: {regularsComplete: false},
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'regular_baseline');
  assert.deepEqual(result.attributes, {});
});

test('withholds when source or release provenance disagrees', () => {
  const drifted = kimera();
  drifted.no_eip_stats = {...drifted.no_eip_stats, source: 'a9', release: 'a9:other'};
  const fromEndpoints = estimateCustomBuildStats({
    reference: drifted,
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
  });
  const fromModifiers = estimateCustomBuildStats({
    reference: kimera(),
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
    modifiers: {source: 'asec', release: 'other-release'},
  });
  for (const result of [fromEndpoints, fromModifiers]) {
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'incompatible_source');
    assert.deepEqual(result.attributes, {});
  }
});

test('reads star profiles and no-EIP stats nested on raw', () => {
  const top = kimera();
  const result = estimateCustomBuildStats({
    reference: {
      car_id: top.car_id,
      provider: top.provider,
      release_id: top.release_id,
      max_stars: top.max_stars,
      raw: {star_profiles: top.star_profiles, no_eip_stats: top.no_eip_stats},
    },
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
  });
  assert.equal(result.ok, true);
  close(result.attributes.top_speed.estimatedPerEip, (185.044 - 184.05) / 2);
});

test('withholds when an endpoint star does not match the owned star', () => {
  const drifted = kimera();
  drifted.no_eip_stats = {...drifted.no_eip_stats, star: 4};
  const result = estimateCustomBuildStats({
    reference: drifted,
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'star_mismatch');
  assert.deepEqual(result.attributes, {});
});

/** Source km/h → canonical mph. Retained catalog stats are already mph. */
const KMH_PER_MPH = 1.609344;
const mph = (kmh) => kmh / KMH_PER_MPH;

function metricStats({rank, topSpeedKmh, acceleration, handling, nitro, star, topSpeedMph}) {
  const stats = {
    rank,
    acceleration,
    handling,
    nitro,
  };
  if (topSpeedMph != null) stats.top_speed_mph = topSpeedMph;
  else if (topSpeedKmh != null) stats.top_speed_mph = mph(topSpeedKmh);
  if (star != null) stats.star = star;
  return stats;
}

/**
 * Devel Sixteen shaped 5★ / 6★ pair.
 * Gains are the max-star full−no-EIP gap over 4 slots: 0.2 / 0.25 / 0.48 / 0.57 km/h.
 * Owned 5★ full is 555.4 / 80.45 / 54.58 / 35.78. Zero installed (2 slots) recovers
 * 555.0 / 79.95 / 53.62 / 34.64. Top speed is stored in mph.
 */
function develReference(overrides = {}) {
  const owned = metricStats({
    rank: 5038, topSpeedKmh: 555.4, acceleration: 80.45, handling: 54.58, nitro: 35.78, star: 5,
  });
  const maxFull = metricStats({
    rank: 5255, topSpeedKmh: 556.5, acceleration: 81.38, handling: 56.38, nitro: 38.47, star: 6,
  });
  const maxNoEip = metricStats({
    rank: 5043, topSpeedKmh: 555.7, acceleration: 80.38, handling: 54.46, nitro: 36.19, star: 6,
  });
  return {
    car_id: 'devel-sixteen',
    provider: 'asec',
    release_id: 'asec:devel',
    source_speed_unit: 'km/h',
    max_stars: 6,
    star_profiles: {
      5: {epic: epic(2, 2, 2, 2), stats: owned},
      6: {epic: epic(4, 4, 4, 4), stats: maxFull, no_eip_stats: maxNoEip},
    },
    no_eip_stats: maxNoEip,
    max_stats: maxFull,
    ...overrides,
  };
}

const DEVEL_INSTALLED = {top_speed: 0, acceleration: 0, handling: 0, nitro: 0};

test('Devel cross-star zero installed uses owned full minus max-star gains in mph', () => {
  const result = estimateCustomBuildStats({
    reference: develReference(),
    ownedStars: 5,
    installedEpics: DEVEL_INSTALLED,
    enabled: true,
  });
  assert.equal(result.ok, true);
  assert.equal(result.model, 'cross_star_fixed_per_eip');
  assert.equal(result.label, LABEL);
  const top = result.attributes.top_speed;
  const acc = result.attributes.acceleration;
  const hand = result.attributes.handling;
  const nitro = result.attributes.nitro;
  const topGain = (mph(556.5) - mph(555.7)) / 4;
  close(top.estimatedPerEip, 0.2 / KMH_PER_MPH);
  close(top.estimatedPerEip, topGain);
  close(top.estimatedStat, 555.0 / KMH_PER_MPH);
  close(top.estimatedStat, mph(555.4) - 2 * topGain);
  close(top.estimatedMissingGain, mph(555.4) - top.estimatedStat);
  assert.ok(Math.abs(top.estimatedStat - mph(555.7)) > 0.05, 'max-star no-EIP is not the baseline');
  assert.ok(Math.abs(top.estimatedPerEip - ((mph(555.4) - mph(555.7)) / 2)) > 0.01);
  close(acc.estimatedPerEip, 0.25);
  close(acc.estimatedPerEip, (81.38 - 80.38) / 4);
  close(acc.estimatedStat, 79.95);
  assert.ok(Math.abs(acc.estimatedPerEip - ((80.45 - 80.38) / 2)) > 0.01);
  close(hand.estimatedPerEip, 0.48);
  close(hand.estimatedStat, 53.62);
  close(nitro.estimatedPerEip, 0.57);
  close(nitro.estimatedStat, 34.64);
  const blob = JSON.stringify(result);
  assert.equal(blob.includes('"rank"'), false);
  assert.equal(blob.includes('rank_validated'), false);
  assert.equal(blob.includes('reuse_authorized'), false);
});

test('Devel cross-star one EIP subtracts one unrounded gain and full install recovers owned full', () => {
  const reference = develReference();
  const one = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
    enabled: true,
  });
  const full = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
    enabled: true,
  });
  const owned = reference.star_profiles[5].stats;
  const topGain = (mph(556.5) - mph(555.7)) / 4;
  close(one.attributes.top_speed.estimatedStat, 555.2 / KMH_PER_MPH);
  close(one.attributes.top_speed.estimatedStat, owned.top_speed_mph - topGain);
  close(one.attributes.top_speed.estimatedPerEip, 0.2 / KMH_PER_MPH);
  assert.notEqual(one.attributes.top_speed.estimatedStat, Number((owned.top_speed_mph - topGain).toFixed(4)));
  close(one.attributes.acceleration.estimatedStat, 80.2);
  close(one.attributes.handling.estimatedStat, 54.1);
  close(one.attributes.nitro.estimatedStat, 35.21);
  assert.equal(full.ok, true);
  assert.equal(full.attributes.top_speed.exact, true);
  assert.equal(full.attributes.top_speed.estimatedStat, owned.top_speed_mph);
  assert.equal(full.attributes.acceleration.estimatedStat, 80.45);
  assert.equal(full.attributes.handling.estimatedStat, 54.58);
  assert.equal(full.attributes.nitro.estimatedStat, 35.78);
  assert.equal(full.attributes.acceleration.estimatedMissingGain, 0);
});

test('below-max incomplete regulars withhold before cross-star arithmetic', () => {
  const result = estimateCustomBuildStats({
    reference: develReference(),
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
    enabled: true,
    modifiers: {regularsComplete: false},
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'regular_baseline');
  assert.deepEqual(result.attributes, {});
});

test('zero owned epic slots return the exact owned full stat without a max-star pair', () => {
  const reference = develReference();
  delete reference.no_eip_stats;
  delete reference.star_profiles[6];
  delete reference.max_stats;
  reference.star_profiles[3] = {
    epic: epic(0, 0, 0, 0),
    stats: metricStats({
      rank: 4599, topSpeedKmh: 554, acceleration: 78.26, handling: 50.28, nitro: 31.36, star: 3,
    }),
  };
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 3,
    installedEpics: {},
    enabled: true,
  });
  assert.equal(result.ok, true);
  assert.equal(result.model, 'cross_star_fixed_per_eip');
  const owned = reference.star_profiles[3].stats;
  for (const attribute of ['top_speed', 'acceleration', 'handling', 'nitro']) {
    const row = result.attributes[attribute];
    assert.equal(row.exact, true);
    assert.equal(row.estimatedPerEip, null);
    assert.equal(row.estimatedMissingGain, 0);
  }
  assert.equal(result.attributes.top_speed.estimatedStat, owned.top_speed_mph);
  assert.equal(result.attributes.acceleration.estimatedStat, 78.26);
  assert.equal(result.attributes.handling.estimatedStat, 50.28);
  assert.equal(result.attributes.nitro.estimatedStat, 31.36);
});

test('all installed EIPs recover owned full without a max-star no-EIP endpoint', () => {
  const reference = develReference();
  delete reference.no_eip_stats;
  delete reference.star_profiles[6].no_eip_stats;
  delete reference.max_stats;
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 2, acceleration: 2, handling: 2, nitro: 2},
    enabled: true,
  });
  const owned = reference.star_profiles[5].stats;
  assert.equal(result.ok, true);
  assert.equal(result.attributes.top_speed.estimatedStat, owned.top_speed_mph);
  assert.equal(result.attributes.acceleration.exact, true);
  assert.equal(result.attributes.nitro.estimatedStat, 35.78);
});

test('asymmetric owned and max-star caps use the max-star slot count for the gain', () => {
  const reference = {
    car_id: 'asymmetric',
    max_stars: 6,
    star_profiles: {
      4: {
        epic: epic(1, 2, 1, 3),
        stats: {top_speed_mph: 100, acceleration: 10, handling: 40, nitro: 20, star: 4},
      },
      6: {
        epic: epic(4, 2, 1, 6),
        stats: {top_speed_mph: 140, acceleration: 20, handling: 50, nitro: 50, star: 6},
      },
    },
    no_eip_stats: {top_speed_mph: 100, acceleration: 10, handling: 40, nitro: 20, star: 6},
  };
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 4,
    installedEpics: {top_speed: 0, acceleration: 1, handling: 1, nitro: 1},
    enabled: true,
  });
  assert.equal(result.ok, true);
  close(result.attributes.top_speed.estimatedPerEip, (140 - 100) / 4);
  close(result.attributes.top_speed.estimatedStat, 100 - 1 * ((140 - 100) / 4));
  close(result.attributes.acceleration.estimatedPerEip, (20 - 10) / 2);
  close(result.attributes.acceleration.estimatedStat, 10 - 1 * ((20 - 10) / 2));
  assert.equal(result.attributes.handling.exact, true);
  assert.equal(result.attributes.handling.estimatedStat, 40);
  close(result.attributes.nitro.estimatedPerEip, (50 - 20) / 6);
  close(result.attributes.nitro.estimatedStat, 20 - 2 * ((50 - 20) / 6));
  assert.ok(Math.abs(result.attributes.top_speed.estimatedStat - 100) > 1);
});

test('max-star zero EIP slots withhold that attribute and still estimate the others', () => {
  const reference = develReference();
  reference.star_profiles[6].epic = epic(4, 4, 0, 4);
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
    enabled: true,
  });
  assert.equal(result.ok, true);
  assert.equal(Object.hasOwn(result.attributes, 'handling'), false);
  assert.equal(result.attributeReasons.handling, 'max_star_zero_eip_slots');
  close(result.attributes.top_speed.estimatedStat, 555.2 / KMH_PER_MPH);
  close(result.attributes.acceleration.estimatedStat, 80.2);
  close(result.attributes.nitro.estimatedStat, 35.21);
  assert.equal(JSON.stringify(result).includes('Infinity'), false);

  reference.star_profiles[6].epic = epic(0, 0, 0, 0);
  const blocked = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
    enabled: true,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'max_star_zero_eip_slots');
  assert.deepEqual(blocked.attributes, {});
});

test('cross-star estimate stays off unless enabled is true', () => {
  const result = estimateCustomBuildStats({
    reference: develReference(),
    ownedStars: 5,
    installedEpics: DEVEL_INSTALLED,
    enabled: false,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'disabled');
  assert.deepEqual(result.attributes, {});
});

test('calculation_blocked withholds a max-star estimate that would otherwise run', () => {
  const reference = kimera();
  reference.calculation_blocked = true;
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'calculation_blocked');
  assert.deepEqual(result.attributes, {});
});

test('an EVO flag on the max-star no-EIP endpoint withholds the cross-star estimate', () => {
  const reference = develReference();
  reference.no_eip_stats = {...reference.no_eip_stats, evo: true};
  reference.star_profiles[6].no_eip_stats = reference.no_eip_stats;
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'evo_oc');
  assert.deepEqual(result.attributes, {});
});

test('invalid installed count drops only that attribute', () => {
  const result = estimateCustomBuildStats({
    reference: develReference(),
    ownedStars: 5,
    installedEpics: {top_speed: 9, acceleration: 1, handling: 0, nitro: 1},
    enabled: true,
  });
  assert.equal(result.ok, true);
  assert.equal(Object.hasOwn(result.attributes, 'top_speed'), false);
  assert.equal(result.attributeReasons.top_speed, 'invalid_installed');
  close(result.attributes.acceleration.estimatedStat, 80.2);
  close(result.attributes.handling.estimatedStat, 53.62);
  close(result.attributes.nitro.estimatedStat, 35.21);
});

test('zero-slot exact recovery still records sibling withhold reasons', () => {
  const reference = develReference();
  reference.star_profiles[5].epic = epic(2, 2, 0, 2);
  delete reference.no_eip_stats;
  delete reference.star_profiles[6].no_eip_stats;
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 1, handling: 0, nitro: 1},
    enabled: true,
  });
  assert.equal(result.ok, true);
  assert.equal(result.attributes.handling.exact, true);
  assert.equal(result.attributes.handling.estimatedStat, 54.58);
  assert.equal(Object.hasOwn(result.attributes, 'top_speed'), false);
  assert.equal(result.attributeReasons.top_speed, 'missing_same_star_no_eip');
  assert.equal(result.attributeReasons.acceleration, 'missing_same_star_no_eip');
  assert.equal(result.attributeReasons.nitro, 'missing_same_star_no_eip');
});

test('converts an explicit km/h top speed before same-star arithmetic', () => {
  const reference = kimera();
  reference.no_eip_stats = {...reference.no_eip_stats};
  reference.star_profiles[5] = {
    ...reference.star_profiles[5],
    stats: {...reference.star_profiles[5].stats},
  };
  for (const node of [reference.no_eip_stats, reference.star_profiles[5].stats]) {
    node.top_speed = node.top_speed_mph * KMH_PER_MPH;
    node.speed_unit = 'km/h';
    delete node.top_speed_mph;
  }
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1},
    enabled: true,
  });
  const span = 185.044 - 184.05;
  assert.equal(result.ok, true);
  close(result.attributes.top_speed.estimatedPerEip, span / 2);
  close(result.attributes.top_speed.estimatedStat, 184.05 + span / 2);
});

test('below max still withholds when neither a same-star nor a max-star no-EIP endpoint exists', () => {
  const reference = develReference();
  delete reference.no_eip_stats;
  delete reference.star_profiles[6].no_eip_stats;
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 1, acceleration: 1, handling: 1, nitro: 1},
    enabled: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'missing_same_star_no_eip');
  assert.deepEqual(result.attributes, {});
});

/** Hennessey Venom F5: below-max regular-complete transfer candidate (canonical mph). */
const VENOM_STAR5_SHARED = {
  rank: 4889,
  top_speed_mph: 316.83717092181655,
  acceleration: 79.99,
  handling: 47.87,
  star: 5,
};
const VENOM_STAR6 = {
  rank: 5114,
  top_speed_mph: 318.3284617831861,
  acceleration: 80.66,
  handling: 49.07,
  nitro: 45.61,
  star: 6,
};
const VENOM_NO_EIP = {
  rank: 4894,
  top_speed_mph: 317.0857193987115,
  acceleration: 79.94,
  handling: 47.79,
  nitro: 41.77,
  star: 6,
};
const VENOM_NITRO_PER_EIP = (45.61 - 41.77) / 4; // 0.96 — unchanged model

function venomReference({nitro5 = 41.09} = {}) {
  return {
    car_id: 'hennessey-venom-f5',
    max_stars: 6,
    star_profiles: {
      5: {
        epic: epic(2, 2, 2, 2),
        stats: {...VENOM_STAR5_SHARED, nitro: nitro5},
      },
      6: {
        epic: epic(4, 4, 4, 4),
        stats: VENOM_STAR6,
      },
    },
    no_eip_stats: VENOM_NO_EIP,
    max_stats: VENOM_STAR6,
  };
}

/** Merged Venom after A9 41.09 vs ASEC 41.77 surgical correction — nitro conflict only. */
function venomMergedConflictedReference() {
  return {
    car_id: 'hennessey-venom-f5',
    provider: 'merged',
    release_id: '[["a9","a9:live"],["asec","asec:live"]]',
    max_stars: 6,
    calculation_blocked: true,
    star_profiles: {
      5: {
        epic: epic(2, 2, 2, 2),
        stats: {...VENOM_STAR5_SHARED, nitro: null},
      },
      6: {
        epic: epic(4, 4, 4, 4),
        stats: VENOM_STAR6,
      },
    },
    no_eip_stats: VENOM_NO_EIP,
    max_stats: VENOM_STAR6,
    raw: {
      max_stars: 6,
      calculation_blocked: true,
      star_profiles: {
        5: {
          epic: epic(2, 2, 2, 2),
          stats: {...VENOM_STAR5_SHARED, nitro: null},
        },
        6: {
          epic: epic(4, 4, 4, 4),
          stats: VENOM_STAR6,
        },
      },
      no_eip_stats: VENOM_NO_EIP,
      max_stats: VENOM_STAR6,
      conflicts: [{
        path: 'star_profiles.5.stats.nitro',
        alternatives: [
          {source: 'a9:live', value: 41.09},
          {source: 'asec:live', value: 41.77},
        ],
      }],
      source_releases: [
        {provider: 'a9', release_id: 'a9:live'},
        {provider: 'asec', release_id: 'asec:live'},
      ],
    },
  };
}

test('Venom F5 Prefer A9Garage: 0/1/2 nitro EIP progression uses corrected 41.09 full', () => {
  const reference = venomMergedConflictedReference();
  const expected = [39.17, 40.13, 41.09];
  for (let installed = 0; installed <= 2; installed++) {
    const result = estimateCustomBuildStats({
      reference,
      ownedStars: 5,
      installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: installed},
      enabled: true,
      modifiers: {regularsComplete: true},
      selectedProvider: 'a9garage',
    });
    assert.equal(result.ok, true, `installed=${installed}`);
    assert.equal(result.model, 'cross_star_fixed_per_eip');
    close(result.attributes.nitro.estimatedStat, expected[installed]);
    if (installed < 2) {
      close(result.attributes.nitro.estimatedPerEip, VENOM_NITRO_PER_EIP);
      close(result.attributes.nitro.estimatedMissingGain, 41.09 - expected[installed]);
    }
    // Non-nitro metrics unchanged vs A9/ASEC-agreeing owned full minus max gains.
    close(result.attributes.top_speed.estimatedStat,
      VENOM_STAR5_SHARED.top_speed_mph - 2 * ((VENOM_STAR6.top_speed_mph - VENOM_NO_EIP.top_speed_mph) / 4));
    close(result.attributes.acceleration.estimatedStat,
      VENOM_STAR5_SHARED.acceleration - 2 * ((VENOM_STAR6.acceleration - VENOM_NO_EIP.acceleration) / 4));
    close(result.attributes.handling.estimatedStat,
      VENOM_STAR5_SHARED.handling - 2 * ((VENOM_STAR6.handling - VENOM_NO_EIP.handling) / 4));
  }
});

test('Venom F5 Prefer ASEC keeps retained 41.77 full and 39.85 at zero EIP', () => {
  const result = estimateCustomBuildStats({
    reference: venomMergedConflictedReference(),
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
    modifiers: {regularsComplete: true},
    selectedProvider: 'asec',
  });
  assert.equal(result.ok, true);
  close(result.attributes.nitro.estimatedPerEip, VENOM_NITRO_PER_EIP);
  close(result.attributes.nitro.estimatedStat, 39.85);
  close(result.attributes.nitro.estimatedMissingGain, 1.92);
});

test('Venom F5 withhold preserves genuine nitro conflict without inventing an estimate', () => {
  const result = estimateCustomBuildStats({
    reference: venomMergedConflictedReference(),
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
    modifiers: {regularsComplete: true},
    selectedProvider: null,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'calculation_blocked');
  assert.deepEqual(result.attributes, {});
});

test('Venom F5 single-provider A9 reference still yields 39.17 at zero EIP', () => {
  const reference = venomReference({nitro5: 41.09});
  const result = estimateCustomBuildStats({
    reference,
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
    modifiers: {regularsComplete: true},
  });
  assert.equal(result.ok, true);
  assert.equal(result.model, 'cross_star_fixed_per_eip');
  close(result.attributes.nitro.estimatedPerEip, VENOM_NITRO_PER_EIP);
  close(result.attributes.nitro.estimatedStat, 39.17);
  assert.ok(Math.abs(result.attributes.top_speed.estimatedStat - VENOM_NO_EIP.top_speed_mph) > 0.01);
});

test('Ferrari 12 Cilindri and Mosler Super GT withhold when calculation_blocked', () => {
  for (const car_id of ['ferrari-12-cilindri', 'mosler-super-gt']) {
    const reference = {
      car_id,
      max_stars: 6,
      calculation_blocked: true,
      star_profiles: {
        1: {epic: epic(0, 0, 0, 0), stats: {top_speed_mph: 100, acceleration: 10, handling: 10, nitro: 10, star: 1}},
        6: {epic: epic(4, 4, 4, 4), stats: {top_speed_mph: 200, acceleration: 20, handling: 20, nitro: 20, star: 6}},
      },
      no_eip_stats: {top_speed_mph: 150, acceleration: 15, handling: 15, nitro: 15, star: 6},
    };
    const result = estimateCustomBuildStats({
      reference,
      ownedStars: 1,
      installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
      enabled: true,
      modifiers: {regularsComplete: true},
    });
    assert.equal(result.ok, false, car_id);
    assert.equal(result.reason, 'calculation_blocked', car_id);
    assert.deepEqual(result.attributes, {});
  }
});

test('eleven below-max transfer candidates with incomplete regulars withhold', () => {
  const result = estimateCustomBuildStats({
    reference: develReference({car_id: 'aspark-owl'}),
    ownedStars: 5,
    installedEpics: {top_speed: 0, acceleration: 0, handling: 0, nitro: 0},
    enabled: true,
    modifiers: {regularsComplete: false},
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'regular_baseline');
});

test('unknown installed counts withhold attributes without inventing zeros', () => {
  const result = estimateCustomBuildStats({
    reference: develReference(),
    ownedStars: 5,
    installedEpics: {},
    enabled: true,
    modifiers: {regularsComplete: true},
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'unknown_installed');
  assert.deepEqual(result.attributes, {});
});
