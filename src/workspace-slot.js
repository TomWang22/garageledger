/**
 * Named validation / personal workspace slots for local development.
 * Keeps browser storage and PostgreSQL owner ids separate from `local`.
 */

export const DEFAULT_STORAGE_KEY = 'garageledger-v01';
export const VALIDATION_WORKSPACE_RE = /^validation-rc1(?:-[a-z0-9-]+)?$/;
export const PERSONAL_WORKSPACE_RE = /^personal-garage(?:-[a-z0-9-]+)?$/;
export const NAMED_WORKSPACE_RE = /^(?:validation-rc1(?:-[a-z0-9-]+)?|personal-garage(?:-[a-z0-9-]+)?)$/;

export function parseWorkspaceQuery(search = typeof location !== 'undefined' ? location.search : '') {
  try {
    const id = new URLSearchParams(search).get('workspace');
    if (id && NAMED_WORKSPACE_RE.test(id)) return id;
  } catch {
    /* ignore */
  }
  return null;
}

export function storageKeyForWorkspace(sessionUserId, workspaceId) {
  if (sessionUserId) return `${DEFAULT_STORAGE_KEY}:${sessionUserId}`;
  if (workspaceId && NAMED_WORKSPACE_RE.test(workspaceId)) {
    return `${DEFAULT_STORAGE_KEY}:ws:${workspaceId}`;
  }
  return DEFAULT_STORAGE_KEY;
}

export function apiPathForWorkspace(workspaceId) {
  if (!workspaceId || !NAMED_WORKSPACE_RE.test(workspaceId)) return '/workspace';
  return `/dev/workspace/${encodeURIComponent(workspaceId)}`;
}

export function isValidationWorkspaceId(workspaceId) {
  return typeof workspaceId === 'string' && VALIDATION_WORKSPACE_RE.test(workspaceId);
}

export function isPersonalWorkspaceId(workspaceId) {
  return typeof workspaceId === 'string' && PERSONAL_WORKSPACE_RE.test(workspaceId);
}
