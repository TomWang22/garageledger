/**
 * Browser overlay for operator-local artwork served by the local API.
 * The registry is UI state only. Callers must not write it onto a workspace.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {applyArtworkManifest} from './artwork-import.js';
import {collectionImageRegistry} from './collection-page.js';

/**
 * Apply a dev manifest onto an already filtered registry.
 * A missing API base or manifest leaves the base unchanged and adds no URLs.
 */
export function operatorArtworkRegistry(baseRegistry, artworkApi, manifest) {
  const base = baseRegistry && typeof baseRegistry === 'object'
    ? baseRegistry
    : {authorized: false, byCarId: {}};
  if (!artworkApi || !manifest) return base;
  return applyArtworkManifest(base, manifest, artworkApi);
}

export function useOperatorArtwork(artworkApi) {
  const [baseRegistry] = useState(() => collectionImageRegistry());
  const [manifest, setManifest] = useState(null);
  const registry = useMemo(
    () => operatorArtworkRegistry(baseRegistry, artworkApi, manifest),
    [artworkApi, baseRegistry, manifest],
  );

  useEffect(() => {
    if (!artworkApi) return undefined;
    let cancelled = false;
    const base = String(artworkApi).replace(/\/$/, '');
    fetch(`${base}/dev/artwork-manifest`)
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
  }, [artworkApi]);

  async function refreshArtwork() {
    if (!artworkApi) return;
    try {
      const response = await fetch(`${String(artworkApi).replace(/\/$/, '')}/dev/artwork-manifest`);
      if (!response.ok) return;
      setManifest(await response.json());
    } catch {
      /* Keep the previous manifest when the local API is down. */
    }
  }

  return {registry, refreshArtwork};
}
