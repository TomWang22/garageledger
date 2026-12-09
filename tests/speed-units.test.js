import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KMH_PER_MPH,
  toCanonicalMph,
  dualInterpretSpeed,
  requestedPageUnitFromUrl,
  resolveSpeedEndpoints,
  DISPLAY_SPEED_UNIT,
} from '../src/speed-units.js';

test('display preference is mph and conversion factor is stable', () => {
  assert.equal(DISPLAY_SPEED_UNIT, 'mph');
  assert.equal(KMH_PER_MPH, 1.609344);
});

test('toCanonicalMph converts km/h once and leaves mph unchanged', () => {
  assert.equal(toCanonicalMph(160.9344, 'km/h').mph, 100);
  assert.equal(toCanonicalMph(100, 'mph').mph, 100);
  assert.equal(toCanonicalMph(100, null).ambiguous, true);
});

test('requested page unit parsed from garage URL', () => {
  assert.equal(requestedPageUnitFromUrl('https://a9garage.pages.dev/cars?garage=1&unit=mph'), 'mph');
  assert.equal(requestedPageUnitFromUrl('https://a9garage.pages.dev/cars?unit=km/h'), 'km/h');
});

test('dual interpretation retains ambiguity when both match or neither matches', () => {
  const refs = {stock: 100, max: 120};
  assert.equal(dualInterpretSpeed(100, refs).status, 'prefer_native_as_mph');
  assert.equal(dualInterpretSpeed(160.9344, refs).status, 'prefer_native_as_kmh');
  assert.equal(dualInterpretSpeed(999, refs).status, 'unresolved_no_reference_match');
});

test('non-speed metrics are out of scope for speed helpers', () => {
  // Documented contract: callers must not pass acceleration/handling/nitro into toCanonicalMph.
  assert.equal(toCanonicalMph(55.03, 'mph').mph, 55.03);
});

test('resolveSpeedEndpoints keeps per-endpoint provenance and refuses row-wide silent unit pick', () => {
  const resolved = resolveSpeedEndpoints({
    nativeEndpoints: [100, 160.9344],
    displayedUnit: 'km/h',
    requestedPageUnit: 'mph',
    referenceMphValues: {stock: 100},
  });
  assert.equal(resolved.row_single_unit_assigned, false);
  assert.equal(resolved.endpoints[0].dual.status, 'prefer_native_as_mph');
  assert.equal(resolved.endpoints[1].dual.status, 'prefer_native_as_kmh');
  assert.equal(resolved.endpoints[0].resolved_unit, 'mph');
  assert.equal(resolved.endpoints[1].resolved_unit, 'km/h');
});
