/**
 * Browser overlay for operator-local artwork served by the local API.
 * The registry is UI state only. Callers must not write it onto a workspace.
 *
 * Modes:
 * - `dev` — unauthenticated `/dev/artwork*` (GL_AUTH_MODE=local + GL_DEV_TOOLS)
 * - `owner` — cookie-session `/artwork*` under the signed-in account
 */
import React, {useEffect, useMemo, useState} from 'react';
import {applyArtworkManifest} from './artwork-import.js';
import {collectionImageRegistry} from './collection-page.js';
import {localAccountRequestInit} from './local-account.js';

/**
 * Apply a manifest onto an already filtered registry.
 * A missing API base or manifest leaves the base unchanged and adds no URLs.
 */
export function operatorArtworkRegistry(baseRegistry, artworkApi, manifest, options = {}) {
  const base = baseRegistry && typeof baseRegistry === 'object'
    ? baseRegistry
    : {authorized: false, byCarId: {}};
  if (!artworkApi || !manifest) return base;
  const mode = options.mode === 'owner' ? 'owner' : 'dev';
  return applyArtworkManifest(base, manifest, artworkApi, {mode});
}

function manifestPath(mode) {
  return mode === 'owner' ? '/artwork-manifest' : '/dev/artwork-manifest';
}

/**
 * @param {string|null|undefined} artworkApi
 * @param {{mode?: 'dev'|'owner', csrfToken?: string|null}} [options]
 */
export function useOperatorArtwork(artworkApi, options = {}) {
  const mode = options.mode === 'owner' ? 'owner' : 'dev';
  const [baseRegistry] = useState(() => collectionImageRegistry());
  const [manifest, setManifest] = useState(null);
  const registry = useMemo(
    () => operatorArtworkRegistry(baseRegistry, artworkApi, manifest, {mode}),
    [artworkApi, baseRegistry, manifest, mode],
  );

  useEffect(() => {
    if (!artworkApi) return undefined;
    let cancelled = false;
    const base = String(artworkApi).replace(/\/$/, '');
    const init = mode === 'owner' ? localAccountRequestInit({method: 'GET'}) : undefined;
    fetch(`${base}${manifestPath(mode)}`, init)
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!cancelled && body) setManifest(body);
      })
      .catch(() => {
        /* Local artwork API is optional in the browser. */
      });
    return () => {
      cancelled = true;
    };
  }, [artworkApi, mode]);

  async function refreshArtwork() {
    if (!artworkApi) return;
    try {
      const base = String(artworkApi).replace(/\/$/, '');
      const init = mode === 'owner' ? localAccountRequestInit({method: 'GET'}) : undefined;
      const response = await fetch(`${base}${manifestPath(mode)}`, init);
      if (!response.ok) return;
      setManifest(await response.json());
    } catch {
      /* Keep the previous manifest when the local API is down. */
    }
  }

  return {registry, refreshArtwork, mode};
}
