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

test('withholds below max stars when only a max-star no-EIP endpoint exists', () => {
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
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'missing_same_star_no_eip');
  assert.deepEqual(result.attributes, {});
  assert.equal(JSON.stringify(result).includes('100'), false);
  assert.equal(JSON.stringify(result).includes('50'), false);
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
