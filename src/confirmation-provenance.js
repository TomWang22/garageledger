/**
 * Distinguish acceptance-tooling confirmations from genuine operator confirmations.
 * Never silently relabel acceptance tooling as user-confirmed.
 */

export const ACCEPTANCE_TO_OPERATOR = {
  acceptance_tooling_stock_configuration: 'user_confirmed_stock_configuration',
  acceptance_tooling_gold_max_configuration: 'user_confirmed_gold_max_configuration',
  acceptance_tooling_no_eip_configuration: 'user_confirmed_no_eip_configuration',
  acceptance_tooling_selected_profile_configuration: 'user_confirmed_selected_profile_configuration',
  acceptance_tooling_manual_configuration: 'user_confirmed_manual_configuration',
};
export function isAcceptanceToolingProvenance(kind) {
  return typeof kind === 'string' && kind.startsWith('acceptance_tooling_');
}

export function isOperatorProvenance(kind) {
  return typeof kind === 'string' && kind.startsWith('user_confirmed_');
}

/** Card source notes search provenance strings. Verified mode may pass a metricSources object. */
export function provenanceIncludes(provenance, needle) {
  return typeof provenance === 'string' && provenance.includes(needle);
}

export function provenanceLabel(kind) {
  if (!kind) return 'Unconfirmed configuration';
  if (isAcceptanceToolingProvenance(kind)) return 'Acceptance tooling (not personal operator approval)';
  if (isOperatorProvenance(kind)) return 'Operator-confirmed configuration';
  return kind;
}

export const CONFIRMATION_STATUSES = Object.freeze({
  PENDING: 'pending_acceptance_tooling',
  OPERATOR: 'operator_confirmed',
  UNCONFIRMED: 'unconfirmed',
});

/**
 * Short, UI-facing confirmation axis. Independent of calculation evidence,
 * performance verification, and candidate freshness.
 */
export function confirmationStatus(kind) {
  const title = provenanceLabel(kind);
  if (isAcceptanceToolingProvenance(kind)) {
    return {kind, status: CONFIRMATION_STATUSES.PENDING, label: 'Pending confirmation', title};
  }
  if (isOperatorProvenance(kind)) {
    return {kind, status: CONFIRMATION_STATUSES.OPERATOR, label: 'Operator confirmed', title};
  }
  return {kind: kind ?? null, status: CONFIRMATION_STATUSES.UNCONFIRMED, label: 'Unconfirmed', title};
}

function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

/**
 * Explicit operator reconfirmation: same installed parts, new provenance kind only.
 */
export function promoteAcceptanceToOperatorConfirmation(state, ids) {
  const selected = [...new Set(ids || [])];
  const promoted = [];
  const rejected = [];
  const idempotent = [];
  const next = clone(state);
  const now = new Date().toISOString();

  for (const id of selected) {
    const car = next.cars.find((c) => c.active && c.raw.carId === id);
    if (!car) {
      rejected.push({id, reasons: ['car_unavailable']});
      continue;
    }
    const from = car.configurationConfirmation?.kind;
    const to = ACCEPTANCE_TO_OPERATOR[from];
    if (!to) {
      if (isOperatorProvenance(from)) {
        idempotent.push(id);
        continue;
      }
      rejected.push({id, reasons: ['not_acceptance_tooling_confirmation']});
      continue;
    }
    car.configurationConfirmation = {
      ...clone(car.configurationConfirmation),
      kind: to,
      confirmed_at: now,
      promoted_from: from,
      promoted_at: now,
      note: (car.configurationConfirmation?.note || '')
        + ' Promoted from acceptance-tooling provenance by explicit operator reconfirmation; installed parts unchanged.',
    };
    promoted.push(id);
  }

  return {state: next, promoted, rejected, idempotent};
}
