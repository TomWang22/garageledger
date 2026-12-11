/**
 * Workspace identity and PostgreSQL save chip.
 * Labels stay out of the workspace snapshot. The chip describes the database
 * copy: a browser commit is still Unsaved until PostgreSQL accepts it.
 */
import {isPersonalWorkspaceId, isValidationWorkspaceId} from './workspace-slot.js';

/**
 * Signed-in accounts get no label: the account menu carries identity.
 * Named lab slots keep their label because their data lives apart from `local`.
 */
export function workspaceIdentityLabel({session = null, workspaceId = null, localUsername = null} = {}) {
  if (session || localUsername) return null;
  if (isPersonalWorkspaceId(workspaceId)) return `PERSONAL · ${workspaceId}`;
  if (isValidationWorkspaceId(workspaceId)) return `VALIDATION · ${workspaceId}`;
  if (workspaceId) return `NAMED · ${workspaceId}`;
  return 'Local workspace';
}

/** Lab banners need both API developer tools and a named `?workspace=` slot. */
export function workspaceBannerKind(workspaceId, {devTools = false} = {}) {
  if (devTools !== true || !workspaceId) return 'none';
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

/** @typedef {'Loading'|'Saving'|'Save failed'|'No server copy'|'Unsaved'|'Saved'} SaveStatusLabel */
/** @typedef {{dbRevision?: string|number|null, dirty?: boolean, saving?: boolean, saveError?: string|null, noServerCopy?: boolean, loading?: boolean}} SaveStatus */

/**
 * Saving and Save failed win. Saved requires a known PostgreSQL revision
 * and a browser copy that still matches that save.
 * @param {SaveStatus} status
 * @returns {SaveStatusLabel}
 */
export function saveStatusLabel({dbRevision = null, dirty = true, saving = false, saveError = null, noServerCopy = false, loading = false} = {}) {
  if (saving) return 'Saving';
  if (saveError) return 'Save failed';
  if (noServerCopy) return 'No server copy';
  if (loading) return 'Loading';
  if (dirty || dbRevision == null || String(dbRevision) === '0') return 'Unsaved';
  return 'Saved';
}

/** @param {never} label */
function unknownStatus(label) {
  throw new Error('Unknown save status: ' + label);
}

/** @param {SaveStatusLabel} label */
export function saveStatusState(label) {
  switch (label) {
    case 'Loading':
      return 'loading';
    case 'No server copy':
      return 'absent';
    case 'Saved':
      return 'saved';
    case 'Unsaved':
      return 'unsaved';
    case 'Saving':
      return 'saving';
    case 'Save failed':
      return 'failed';
    default: return unknownStatus(label);
  }
}

/** @param {{label: SaveStatusLabel, dbRevision?: string|number|null, saveError?: string|null}} status */
export function saveStatusTitle({label, dbRevision = null, saveError = null}) {
  switch (label) {
    case 'Loading':
      return 'Checking the PostgreSQL copy';
    case 'No server copy':
      return 'No garage snapshot in PostgreSQL';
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
    default: return unknownStatus(label);
  }
}

/** @param {SaveStatus} status */
export function saveStatusChip(status = {}) {
  const {dbRevision, saveError} = status;
  const label = saveStatusLabel(status);
  return {label, state: saveStatusState(label), title: saveStatusTitle({label, dbRevision, saveError})};
}

/** Two letters for the avatar: word initials (`garage_owner` → GO) or the first two characters. */
export function accountInitials(name) {
  const base = String(name ?? '').split('@')[0];
  const words = base.split(/[^A-Za-z0-9]+|(?<=[a-z])(?=[A-Z])/).filter(Boolean);
  if (!words.length) return '?';
  const letters = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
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
