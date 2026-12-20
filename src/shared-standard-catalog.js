/**
 * Shared GET /catalog body from verified Standard performance releases.
 * Returns null when no verified trees are available so the legacy
 * car_versions table can still serve older databases.
 */
import {mergeReferences} from './catalog-merge.js';
import {performanceTreeToMergeRows} from './workspace-reference-pins.js';

export function sharedStandardCatalogFromLoadedReleases(releases) {
  const verified = (Array.isArray(releases) ? releases : []).filter((release) => release?.status === 'verified');
  if (!verified.length) return null;
  const rows = verified.flatMap((release) => performanceTreeToMergeRows(
    release.body,
    release.provider,
    release.release_id,
    release.version ?? null,
  ));
  return mergeReferences(rows);
}
