import test from 'node:test';
import assert from 'node:assert/strict';
import {empty, ingest, save} from '../src/model.js';
import {previewGuestAccountMigration} from '../server/guest-migration.mjs';
import {assertSafeRuntime} from '../server/tenant-db.mjs';

test('guest migration preview never auto-overwrites account', () => {
  let account = ingest(empty(), {
    a9garage_export: 1,
    cars: [{carId: 'a', car: 'A', locked: false, star: 2, upgStar: 0, evo: false, oc: false}],
  });
  account = save(account, 'a', {
    rank: 1000, top_speed_mph: 100, acceleration: 10, handling: 10, nitro: 10, stars: 2, class: 'D',
  }, true);

  let guest = ingest(empty(), {
    a9garage_export: 1,
    cars: [
      {carId: 'a', car: 'A', locked: false, star: 2, upgStar: 0, evo: false, oc: false},
      {carId: 'b', car: 'B', locked: false, star: 1, upgStar: 0, evo: false, oc: false},
    ],
  });
  guest = save(guest, 'a', {
    rank: 2000, top_speed_mph: 200, acceleration: 20, handling: 20, nitro: 20, stars: 2, class: 'D',
  }, true);

  const preview = previewGuestAccountMigration(account, guest);
  assert.equal(preview.autoOverwrite, false);
  assert.equal(preview.guestOnly.length, 1);
  assert.equal(preview.duplicates.length, 1);
  assert.ok(preview.observationConflicts.some((c) => c.metric === 'rank'));
});

test('assertSafeRuntime rejects local mode in production', () => {
  assert.throws(() => assertSafeRuntime({GL_AUTH_MODE: 'local', GL_ENV: 'production'}));
  assert.throws(() => assertSafeRuntime({GL_AUTH_MODE: 'local', GL_API_BIND: '0.0.0.0'}));
  assert.doesNotThrow(() => assertSafeRuntime({GL_AUTH_MODE: 'local', GL_API_BIND: '127.0.0.1'}));
});
