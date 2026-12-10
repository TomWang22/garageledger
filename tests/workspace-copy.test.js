import test from 'node:test';
import assert from 'node:assert/strict';
import {
  previewWorkspaceCopy,
  authorizeWorkspaceCopy,
  validateDestinationWorkspaceId,
  DEFAULT_PERSONAL_DESTINATION,
} from '../src/workspace-copy.js';
import {
  NAMED_WORKSPACE_RE,
  parseWorkspaceQuery,
  apiPathForWorkspace,
  isPersonalWorkspaceId,
} from '../src/workspace-slot.js';

const sourceState = {
  schema: 'garageledger-1',
  cars: [
    {
      active: true,
      raw: {carId: 'a', locked: false},
      configurationConfirmation: {kind: 'acceptance_tooling_gold_max_configuration'},
    },
    {
      active: true,
      raw: {carId: 'b', locked: false},
      configurationConfirmation: {kind: 'user_confirmed_stock_configuration'},
    },
    {
      active: true,
      raw: {carId: 'c', locked: false},
    },
  ],
  imports: [],
  catalog: {},
};

test('destination validation rejects local and validation ids', () => {
  assert.equal(validateDestinationWorkspaceId('local').ok, false);
  assert.equal(validateDestinationWorkspaceId('validation-rc1-276').ok, false);
  assert.equal(validateDestinationWorkspaceId(DEFAULT_PERSONAL_DESTINATION).ok, true);
  assert.equal(validateDestinationWorkspaceId('personal-garage-copy').ok, true);
});

test('preview blocks overwrite without authorization and counts provenance', () => {
  const preview = previewWorkspaceCopy(sourceState, {
    sourceId: 'validation-rc1-276',
    destId: 'personal-garage',
    destExists: true,
    allowOverwrite: false,
  });
  assert.equal(preview.ok, false);
  assert.ok(preview.blockers.includes('destination_exists_overwrite_not_authorized'));
  assert.equal(preview.acceptance_tooling_configurations, 1);
  assert.equal(preview.operator_configurations, 1);
  assert.equal(preview.unconfirmed_configurations, 1);
});

test('authorize requires explicit flag and preserves acceptance kinds', () => {
  const preview = previewWorkspaceCopy(sourceState, {
    sourceId: 'validation-rc1-276',
    destId: 'personal-garage',
    destExists: false,
  });
  assert.equal(preview.ok, true);
  const denied = authorizeWorkspaceCopy(sourceState, preview, {authorized: false});
  assert.equal(denied.ok, false);
  const ok = authorizeWorkspaceCopy(sourceState, preview, {authorized: true});
  assert.equal(ok.ok, true);
  assert.equal(ok.state.cars[0].configurationConfirmation.kind, 'acceptance_tooling_gold_max_configuration');
  assert.equal(ok.state.workspaceCopy.copied_to, 'personal-garage');
  assert.notEqual(ok.state, sourceState);
  assert.equal(sourceState.workspaceCopy, undefined);
});

test('named workspace slot parsing supports personal-garage', () => {
  assert.ok(NAMED_WORKSPACE_RE.test('personal-garage'));
  assert.ok(isPersonalWorkspaceId('personal-garage'));
  assert.equal(parseWorkspaceQuery('?workspace=personal-garage'), 'personal-garage');
  assert.equal(apiPathForWorkspace('personal-garage'), '/dev/workspace/personal-garage');
  assert.equal(parseWorkspaceQuery('?workspace=local'), null);
});
