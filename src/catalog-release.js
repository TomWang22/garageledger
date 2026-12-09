/**
 * Catalog publication safeguards.
 * reuse_authorized = operator attestation for local personal catalog use.
 * redistribution_authorized = separate permission to redistribute publicly (default false).
 * Unknown game versions are never auto-compatible.
 */

export function validateCatalogEnvelope(doc, {requireAttestation = false} = {}) {
  const errors = [];
  if (!doc || typeof doc !== 'object') throw new Error('Catalog envelope required');
  if (!doc.provider || !doc.version || !doc.source_url) errors.push('provider, version and source_url required');
  if (!/^https:\/\//.test(String(doc.source_url || ''))) errors.push('source_url must be HTTPS');
  if (!Array.isArray(doc.cars) || !doc.cars.length) errors.push('cars array required');

  const acquiredAt = doc.acquired_at ?? doc.acquisition?.acquired_at ?? null;
  if (acquiredAt != null && Number.isNaN(Date.parse(acquiredAt))) errors.push('acquired_at must be ISO-8601 when present');

  const gameVersion = doc.game_version ?? null;
  const compatible = doc.game_version_compatible;
  if (compatible === true && (gameVersion == null || gameVersion === '' || gameVersion === 'unknown')) {
    errors.push('Unknown game versions must not be marked compatible');
  }
  if (compatible != null && typeof compatible !== 'boolean') errors.push('game_version_compatible must be boolean');

  if (doc.redistribution_authorized === true && doc.reuse_authorized !== true) {
    errors.push('redistribution_authorized requires reuse_authorized');
  }
  if (requireAttestation && doc.reuse_authorized !== true) errors.push('reuse_authorized attestation required');

  if (errors.length) throw new Error(errors.join('; '));
  return {
    provider: doc.provider,
    version: doc.version,
    source_url: doc.source_url,
    acquired_at: acquiredAt,
    game_version: gameVersion,
    game_version_compatible: compatible === true,
    reuse_authorized: doc.reuse_authorized === true,
    redistribution_authorized: doc.redistribution_authorized === true,
    acquisition: doc.acquisition ?? null,
  };
}

export function withReleaseDefaults(doc, overrides = {}) {
  return {
    ...doc,
    acquired_at: doc.acquired_at || new Date().toISOString(),
    game_version: doc.game_version ?? 'unknown',
    game_version_compatible: doc.game_version_compatible === true,
    reuse_authorized: doc.reuse_authorized === true,
    redistribution_authorized: doc.redistribution_authorized === true,
    ...overrides,
  };
}
