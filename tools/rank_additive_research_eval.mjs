/**
 * READ-ONLY research CLI. Evaluates one rank-validation evidence JSON
 * (docs/superpowers/specs/2026-12-12-rank-validation-evidence-schema.md)
 * against the private A9 rank table and details, and prints predicted vs
 * actual. Writes nothing and never sets rank_validated or any production flag.
 *
 * Usage:
 *   node tools/rank_additive_research_eval.mjs --evidence=<file> \
 *     [--private-dir=private] [--rank=/tmp/a9-rank-backup.json] \
 *     [--details=<private-dir>/a9-details-normalized.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compareEvidence, compareSingleComponentDelta, withholdReasonText} from '../src/rank-additive-research.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EVIDENCE_SCHEMA = 'garageledger.rank_validation_evidence.v1';

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function main() {
  const evidencePath = arg('evidence', null);
  if (!evidencePath) throw new Error('--evidence=<file> is required');
  const privateDir = path.resolve(arg('private-dir', path.join(root, 'private')));
  const rankPath = path.resolve(arg('rank', '/tmp/a9-rank-backup.json'));
  const detailsPath = path.resolve(arg('details', path.join(privateDir, 'a9-details-normalized.json')));

  const evidence = readJson(path.resolve(evidencePath));
  if (evidence.schema !== EVIDENCE_SCHEMA) throw new Error(`expected schema ${EVIDENCE_SCHEMA}, got ${evidence.schema}`);
  const records = Array.isArray(evidence.records) ? evidence.records : [];

  const haveRank = fs.existsSync(rankPath);
  const haveDetails = fs.existsSync(detailsPath);
  const rankDoc = haveRank ? readJson(rankPath) : null;
  const details = haveDetails ? readJson(detailsPath) : null;
  const detailsById = new Map((details?.cars ?? []).map((c) => [c.car_id, c]));
  const release = {
    provider: rankDoc ? 'a9garage' : null,
    rank_table_version: rankDoc?.v ?? null,
    details_version: details?.version ?? null,
    details_acquired_at: details?.acquired_at ?? null,
    game_version: details?.game_version ?? null,
    game_version_compatible: details?.game_version_compatible === true,
  };

  const rows = records.map((record) => {
    const car = detailsById.get(record?.car_id) ?? null;
    const rec = car && rankDoc ? rankDoc.d?.[String(car.provider_car_id)] : null;
    const rankReference = rec ? {rk: rec.rk, pr: rec.pr, reference_release: release} : null;
    const cmp = compareEvidence({record, catalogEntry: car, rankReference});
    const delta = record?.single_component_delta
      ? compareSingleComponentDelta({delta: record.single_component_delta, rankReference, carId: record.car_id})
      : null;
    return {
      car_id: record?.car_id ?? null,
      game_version: record?.game_version ?? null,
      independent: cmp.independent,
      independence_issues: cmp.independence_issues,
      prediction_status: cmp.prediction.status,
      withheld: cmp.prediction.withheld_reasons.map((r) => `${r}: ${withholdReasonText(r)}`),
      predicted_rank: cmp.prediction.predicted_rank,
      actual_in_game_rank: cmp.actual_in_game_rank,
      residual_actual_minus_predicted: cmp.residual,
      endpoint_reconciliation: cmp.prediction.provenance.endpoint_reconciliation.status,
      single_component_delta: delta && {
        usable: delta.usable,
        issues: delta.issues,
        change: delta.change,
        predicted_delta: delta.predicted_delta,
        observed_delta: delta.observed_delta,
        residual: delta.residual,
      },
      validation: cmp.validation,
    };
  });

  console.log(JSON.stringify({
    mode: 'offline_research_eval',
    writes: 'none',
    inputs: {evidence: path.resolve(evidencePath), rank_table_present: haveRank, details_present: haveDetails},
    reference_release: release,
    records: rows.length,
    independent_records: rows.filter((r) => r.independent).length,
    usable_single_component_deltas: rows.filter((r) => r.single_component_delta?.usable).length,
    results: rows,
    note: 'Residuals are research output only. validation.status stays unset; rank_validated stays false.',
  }, null, 2));
}

main();
