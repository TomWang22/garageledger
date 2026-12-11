import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {evoRecordedInstalled} from '../../src/collection-evo.js';

const expectedRecordedIds = [
  'acura-2017-nsx',
  'bmw-3-0-csl-hommage',
  'bugatti-chiron',
  'chevrolet-camaro-lt',
  'chevrolet-corvette-zr1',
  'ferrari-enzo-ferrari',
  'ferrari-sf90-stradale',
  'ford-shelby-gt350r',
  'italdesign-zerouno',
  'lamborghini-centenario',
  'lamborghini-murcielago-lp-640-roadster',
  'mclaren-p1',
  'porsche-911-carrera-rs-3-8',
];

test('tw5126 fixture has the 13 audited recorded-EVO identities', () => {
  const fixture = JSON.parse(fs.readFileSync(
    new URL('../../fixtures/tw5126-evo-recorded.json', import.meta.url),
    'utf8',
  ));
  const actual = fixture.cars
    .filter(evoRecordedInstalled)
    .map((car) => car.raw.carId)
    .sort();

  assert.equal(fixture.workspace, 'tw5126');
  assert.equal(actual.length, 13);
  assert.deepEqual(actual, expectedRecordedIds.sort());
});
