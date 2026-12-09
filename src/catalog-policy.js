/**
 * Explicit calculation catalog views. Default persisted catalog stays strict-merged.
 * Source-specific views never splice incompatible fields across providers.
 */
import {mergeReferences} from './catalog-merge.js';
import {planBatch} from './batch-config.js';

export const CATALOG_POLICIES = ['merged_strict', 'asec_only', 'a9_only'];

export const CATALOG_POLICY_LABELS = {
  merged_strict: 'Strict merged (default)',
  asec_only: 'ASEC-only profiles',
  a9_only: 'A9Garage-only profiles',
};

export function rowsFromProviderDoc(doc) {
  if (!doc?.provider || !Array.isArray(doc.cars)) {
    throw new Error('Provider catalog document requires provider and cars[]');
  }
  return doc.cars.map((c) => ({
    ...c,
    raw: c,
    provider: doc.provider,
    version: doc.version,
    release_id: `${doc.provider}:${doc.version}`,
    source_url: doc.source_url ?? c.source_url ?? null,
  }));
}

/** Build {merged, asec, a9} maps from full provider documents. */
export function buildCatalogViews(asecDoc, a9Doc) {
  const asecRows = asecDoc ? rowsFromProviderDoc(asecDoc) : [];
  const a9Rows = a9Doc ? rowsFromProviderDoc(a9Doc) : [];
  const toMap = (rows) => Object.fromEntries(mergeReferences(rows).map((r) => [r.car_id, r]));
  return {
    merged: toMap([...asecRows, ...a9Rows]),
    asec: asecRows.length ? toMap(asecRows) : {},
    a9: a9Rows.length ? toMap(a9Rows) : {},
  };
}

export function selectCatalog(defaultCatalog, catalogViews, policy = 'merged_strict') {
  if (!CATALOG_POLICIES.includes(policy)) {
    throw new Error('Unknown catalog policy: ' + policy);
  }
  if (policy === 'merged_strict') return defaultCatalog || catalogViews?.merged || {};
  if (policy === 'asec_only') return catalogViews?.asec || {};
  return catalogViews?.a9 || {};
}

export function catalogPolicyProvenance(ref, policy) {
  if (!ref) return {policy, provider: null, release_id: null, calculation_blocked: false};
  return {
    policy,
    provider: ref.provider ?? ref.raw?.provider ?? null,
    release_id: ref.release_id ?? null,
    calculation_blocked: !!ref.raw?.calculation_blocked,
    conflicts: ref.raw?.conflicts?.length ?? 0,
    source_releases: ref.raw?.source_releases ?? null,
  };
}

/** Measured batch eligibility under an explicit policy (does not mutate workspace). */
export function measureBatchEligibility(cars, catalog) {
  const plan = planBatch(cars, catalog);
  const eligible = plan.filter((r) => !r.reason);
  const reasons = {};
  for (const row of plan) {
    const key = row.reason || 'eligible';
    reasons[key] = (reasons[key] || 0) + 1;
  }
  return {
    total: plan.length,
    eligible: eligible.length,
    reasons,
    rows: plan,
  };
}
