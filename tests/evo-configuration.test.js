import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEvoConfiguration,
  deriveEvoConfigurationFromCar,
  setEquipped,
  setOwnership,
  setActiveMode,
  setReferenceSelection,
  isStockSelection,
  isUnknownSelection,
  ownershipState,
  isEvoConfigurationIncomplete,
  equippedForEvaluator,
  serializeEvoConfiguration,
  parseEvoConfiguration,
  scopedComponentId,
  evoConfigurationPersistencePayload,
} from '../src/evo-configuration.js';

test('raw.evo does not infer equipped or ownership', () => {
  const config = deriveEvoConfigurationFromCar({
    raw: {carId: 'ford-shelby-gt350r', evo: true},
    evoParts: {note: 'legacy free text'},
  }, {catalogCapability: true, evoSupported: true});
  assert.equal(config.historical_raw_evo, true);
  assert.equal(config.catalog_capability, true);
  assert.equal(config.unlock, 'unknown');
  assert.equal(config.active_mode, 'standard');
  assert.equal(config.equipped.engine, null);
  assert.equal(ownershipState(config, 'engine', 'engine_overload'), 'unknown');
  assert.deepEqual(config.legacy.evoParts, {note: 'legacy free text'});
});

test('stock is distinct from unknown; unknown ownership distinct from unowned', () => {
  let config = createEvoConfiguration({carId: 'ford-shelby-gt350r'});
  assert.equal(isUnknownSelection(config.equipped.engine), true);
  assert.equal(isStockSelection(config.equipped.engine, 'engine_stock'), false);
  config = setEquipped(config, 'engine', 'engine_stock');
  assert.equal(isStockSelection(config.equipped.engine, 'engine_stock'), true);
  assert.equal(isUnknownSelection(config.equipped.engine), false);
  config = setOwnership(config, 'engine', 'engine_overload', 'unowned');
  assert.equal(ownershipState(config, 'engine', 'engine_overload'), 'unowned');
  assert.equal(ownershipState(config, 'engine', 'engine_light'), 'unknown');
});

test('scoped component ids bind provider+category+id', () => {
  const scoped = scopedComponentId('asec', 'drivetrain', 'drivetrain_overload1');
  assert.equal(scoped.key, 'asec:drivetrain:drivetrain_overload1');
});

test('active EVO without complete equipped+reference is incomplete', () => {
  let config = createEvoConfiguration({carId: 'ford-shelby-gt350r'});
  config = setActiveMode(config, 'evo');
  assert.equal(isEvoConfigurationIncomplete(config), true);
  config = setReferenceSelection(config, {provider: 'asec', car_id: 'ford-shelby-gt350r', mode: 'asec_only'});
  config = setEquipped(config, 'engine', 'engine_stock');
  config = setEquipped(config, 'drivetrain', 'drivetrain_stock');
  config = setEquipped(config, 'nitroSys', 'nitroSys_stock');
  config = setEquipped(config, 'nitroGainSys', 'nitroGainSys_stock');
  config = setEquipped(config, 'specialPack', 'specialPack_stock');
  assert.equal(isEvoConfigurationIncomplete(config), false);
  assert.equal(equippedForEvaluator(config).engine, 'engine_stock');
});

test('serialization round-trip preserves schema', () => {
  const config = createEvoConfiguration({carId: 'acura-2017-nsx', historicalRawEvo: true});
  const again = parseEvoConfiguration(serializeEvoConfiguration(config));
  assert.equal(again.car_id, 'acura-2017-nsx');
  const payload = evoConfigurationPersistencePayload(again);
  assert.equal(payload.historical_raw_evo, true);
  assert.equal(payload.active_mode, 'standard');
});
