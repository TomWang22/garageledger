/**
 * Explicit named-workspace copy with preview + operator authorization.
 * Never overwrites local or validation sources; never silently relabels acceptance tooling.
 */

export const DEFAULT_PERSONAL_DESTINATION = 'personal-garage';
export const RESERVED_WORKSPACE_IDS = new Set(['local']);

function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

export function isReservedWorkspaceId(id) {
  return RESERVED_WORKSPACE_IDS.has(id);
}

export function validateDestinationWorkspaceId(destId) {
  if (typeof destId !== 'string' || !destId) return {ok: false, reason: 'missing_destination_id'};
  if (isReservedWorkspaceId(destId)) return {ok: false, reason: 'destination_reserved'};
  if (destId === 'validation-rc1' || destId.startsWith('validation-rc1-')) {
    return {ok: false, reason: 'destination_must_not_be_validation'};
  }
  if (!/^(personal-garage)(-[a-z0-9-]+)?$/.test(destId)) {
    return {ok: false, reason: 'destination_must_match_personal-garage_pattern'};
  }
  return {ok: true};
}

/**
 * Preview a copy. Does not mutate. Counts acceptance vs operator provenance.
 */
export function previewWorkspaceCopy(sourceState, options = {}) {
  const sourceId = options.sourceId || null;
  const destId = options.destId || DEFAULT_PERSONAL_DESTINATION;
  const destExists = options.destExists === true;
  const allowOverwrite = options.allowOverwrite === true;
  const destCheck = validateDestinationWorkspaceId(destId);
  const blockers = [];
  if (!sourceState || sourceState.schema !== 'garageledger-1') blockers.push('invalid_source_state');
  if (!destCheck.ok) blockers.push(destCheck.reason);
  if (sourceId && sourceId === destId) blockers.push('source_equals_destination');
  if (destExists && !allowOverwrite) blockers.push('destination_exists_overwrite_not_authorized');
  if (isReservedWorkspaceId(sourceId)) {
    // Copying FROM local is allowed; overwriting local as dest is not.
  }

  const cars = Array.isArray(sourceState?.cars) ? sourceState.cars : [];
  let acceptance = 0;
  let operator = 0;
  let unconfirmed = 0;
  for (const car of cars) {
    if (!car?.active || car.raw?.locked) continue;
    const kind = car.configurationConfirmation?.kind;
    if (typeof kind === 'string' && kind.startsWith('acceptance_tooling_')) acceptance++;
    else if (typeof kind === 'string' && kind.startsWith('user_confirmed_')) operator++;
    else unconfirmed++;
  }

  return {
    ok: blockers.length === 0,
    blockers,
    sourceId,
    destId,
    destExists,
    allowOverwrite,
    carCount: cars.filter((c) => c.active && !c.raw?.locked).length,
    acceptance_tooling_configurations: acceptance,
    operator_configurations: operator,
    unconfirmed_configurations: unconfirmed,
    note: 'Acceptance-tooling configurations remain pending operator review after copy; kinds are not relabeled.',
    authorized: false,
  };
}

/**
 * Build cloned destination state after explicit authorization of a matching preview.
 * Preserves acceptance_tooling kinds. Does not touch source.
 */
export function authorizeWorkspaceCopy(sourceState, preview, options = {}) {
  if (!preview?.ok) {
    return {ok: false, reasons: preview?.blockers || ['preview_not_ok'], state: null};
  }
  if (options.authorized !== true) {
    return {ok: false, reasons: ['explicit_authorization_required'], state: null};
  }
  const destId = options.destId || preview.destId;
  if (destId !== preview.destId) {
    return {ok: false, reasons: ['destination_mismatch_vs_preview'], state: null};
  }
  const destCheck = validateDestinationWorkspaceId(destId);
  if (!destCheck.ok) return {ok: false, reasons: [destCheck.reason], state: null};

  const state = clone(sourceState);
  state.workspaceCopy = {
    copied_from: preview.sourceId || null,
    copied_to: destId,
    copied_at: new Date().toISOString(),
    acceptance_tooling_configurations: preview.acceptance_tooling_configurations,
    operator_configurations: preview.operator_configurations,
    note: preview.note,
  };
  return {ok: true, reasons: [], state, destId};
}
