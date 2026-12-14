/**
 * a9garage-rank release identity helpers.
 * Restricted rank tables are not redistributable without a separate grant.
 */

export const RANK_RELEASE_PROVIDER = 'a9garage-rank';
export const RANK_PUBLISH_LOCK = 'garageledger:rank-catalog-publication';

export function rankReleaseContentBytes(doc) {
  return Buffer.from(JSON.stringify({
    provider: doc.provider,
    version: doc.version,
    source_url: doc.source_url,
    cars: doc.cars,
  }), 'utf8');
}

export function assertRankEnvelope(doc) {
  if (!doc || typeof doc !== 'object') throw new Error('Rank catalog envelope required');
  if (doc.provider !== RANK_RELEASE_PROVIDER) {
    throw new Error(`provider must be ${RANK_RELEASE_PROVIDER}`);
  }
  if (!doc.version || !doc.source_url) throw new Error('version and source_url required');
  if (!Array.isArray(doc.cars) || !doc.cars.length) throw new Error('cars array required');
  return doc;
}
