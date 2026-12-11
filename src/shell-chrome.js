/**
 * Workspace identity and PostgreSQL save chip.
 * Labels stay out of the workspace snapshot. The chip describes the database
 * copy: a browser commit is still Unsaved until PostgreSQL accepts it.
 */
import {isPersonalWorkspaceId, isValidationWorkspaceId} from './workspace-slot.js';

export function workspaceIdentityLabel({session = null, workspaceId = null, localUsername = null} = {}) {
  if (session) return 'ACCOUNT DEVELOPMENT';
  if (localUsername) return `ACCOUNT · ${localUsername}`;
  if (isPersonalWorkspaceId(workspaceId)) return `PERSONAL · ${workspaceId}`;
  if (isValidationWorkspaceId(workspaceId)) return `VALIDATION · ${workspaceId}`;
  if (workspaceId) return `NAMED · ${workspaceId}`;
  return 'LOCAL DEVELOPMENT';
}

export function workspaceBannerKind(workspaceId) {
  if (isValidationWorkspaceId(workspaceId)) return 'validation';
  if (isPersonalWorkspaceId(workspaceId)) return 'personal';
  if (workspaceId) return 'named';
  return 'none';
}

export function workspaceSettingsTitle(workspaceId) {
  if (isPersonalWorkspaceId(workspaceId)) return 'Personal workspace';
  if (isValidationWorkspaceId(workspaceId)) return 'Validation workspace';
  if (workspaceId) return 'Named workspace';
  return 'Local workspace';
}

/**
 * Saving and Save failed win. Saved requires a known PostgreSQL revision
 * and a browser copy that still matches that save.
 */
export function saveStatusLabel({dbRevision = null, dirty = true, saving = false, saveError = null} = {}) {
  if (saving) return 'Saving';
  if (saveError) return 'Save failed';
  if (dirty || dbRevision == null) return 'Unsaved';
  return 'Saved';
}

export function saveStatusState(label) {
  switch (label) {
    case 'Saved':
      return 'saved';
    case 'Unsaved':
      return 'unsaved';
    case 'Saving':
      return 'saving';
    case 'Save failed':
      return 'failed';
    default: {
      const unknown = label;
      throw new Error('Unknown save status: ' + unknown);
    }
  }
}

export function saveStatusTitle({label, dbRevision = null, saveError = null} = {}) {
  switch (label) {
    case 'Saving':
      return 'Saving to PostgreSQL';
    case 'Save failed':
      return saveError || 'Save failed';
    case 'Saved':
      return dbRevision == null ? 'Saved to PostgreSQL' : `Saved to PostgreSQL · revision ${dbRevision}`;
    case 'Unsaved':
      return dbRevision == null
        ? 'Browser copy is not saved to PostgreSQL'
        : `Browser copy differs from PostgreSQL revision ${dbRevision}`;
    default: {
      const unknown = label;
      throw new Error('Unknown save status: ' + unknown);
    }
  }
}

/** Key order and omitted undefined values do not change the fingerprint. */
export function stableStringify(value) {
  if (value === undefined) return undefined;
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return '[' + value.map((item) => stableStringify(item) ?? 'null').join(',') + ']';
  }
  const keys = Object.keys(value).filter((key) => value[key] !== undefined && typeof value[key] !== 'function').sort();
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
}

/**
 * Apply is allowed only after an affirmative confirm.
 * A missing confirm dialog fails closed, including for personal-garage.
 */
export function confirmCandidateApply({workspaceId, count, policyLabel, confirmFn} = {}) {
  const ask = confirmFn === undefined ? globalThis.confirm : confirmFn;
  if (typeof ask !== 'function') return false;
  const personal = isPersonalWorkspaceId(workspaceId);
  const where = workspaceId || 'this workspace';
  const prompt = personal
    ? `Apply ${count} calculated candidates to ${where}? Personal garages are never refreshed automatically. Parts, verified stats, and manual ranks stay unchanged.`
    : `Apply ${count} calculated candidates to ${where} with ${policyLabel}? Candidates stay unverified.`;
  return ask(prompt) === true;
}
