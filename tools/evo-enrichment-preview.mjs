/**
 * Stage A — read-only personal EVO enrichment preview.
 *
 * Compares the latest persisted personal workspace (PostgreSQL) against a
 * normalized EVO reference document. Never mutates PostgreSQL, browser
 * working-copy state, or personal configuration. Does not persist inferred
 * installed standard or EVO parts.
 *
 * Usage:
 *   node --env-file=... tools/evo-enrichment-preview.mjs \
 *     --reference=$HOME/GarageLedger-Backups/evo-reference/evo-reference-normalized.json \
 *     [--workspace-id=account:<uuid>] \
 *     [--username=tw5126] \
 *     [--out=$HOME/GarageLedger-Backups/evo-reference/preview]
 *
 * Requires GL_DB_* for disposable PG 5556. Refuses GL_DB_PORT other than 5556.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {stableStringify} from '../src/shell-chrome.js';
import {
  A9_ONLY_ELIGIBILITY_GATES,
  EVO_SOURCE_CATEGORIES,
  parseEvoReferenceDocument,
  reconcileEligibility,
  resolveEvoBundle,
} from '../src/evo-reference.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback = null) {
  const hit = process.argv.find((entry) => entry.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
}

function writePrivate(file, body) {
  fs.writeFileSync(file, body, {mode: 0o600});
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* ignore */
  }
}

function stateFingerprint(state) {
  return createHash('sha256').update(stableStringify(state ?? null) ?? 'null').digest('hex');
}

function truthyEvo(value) {
  return value === true || value === 'true';
}

function goldMaxPartsPresent(car) {
  const parts = car?.parts;
  if (!parts || typeof parts !== 'object') return false;
  const attrs = ['top_speed', 'acceleration', 'handling', 'nitro'];
  return attrs.every((attr) => {
    const slot = parts[attr];
    if (!slot || typeof slot !== 'object') return false;
    return ['stage', 'common', 'rare', 'epic'].every((kind) => Number.isInteger(slot[kind]));
  });
}

function componentCoverage(bundle) {
  if (!bundle?.parts) {
    return {categories: 0, parts: 0, stock_parts: 0, by_category: {}};
  }
  const byCategory = {};
  let parts = 0;
  let stock = 0;
  for (const category of EVO_SOURCE_CATEGORIES) {
    const list = bundle.parts[category] ?? [];
    byCategory[category] = {
      count: list.length,
      stock_id: list.find((part) => part.stock)?.id ?? null,
      ids: list.map((part) => part.id),
    };
    parts += list.length;
    stock += list.filter((part) => part.stock).length;
  }
  return {
    categories: EVO_SOURCE_CATEGORIES.length,
    parts,
    stock_parts: stock,
    by_category: byCategory,
  };
}

function equippedEvoParts(car) {
  const ep = car?.evoParts ?? car?.evo_parts ?? {};
  if (!ep || typeof ep !== 'object') return {present: false, keys: [], non_empty: false};
  const keys = Object.keys(ep);
  const nonEmpty = keys.some((key) => {
    const value = ep[key];
    return value != null && value !== '' && !(typeof value === 'object' && !Object.keys(value).length);
  });
  return {present: keys.length > 0, keys, non_empty: nonEmpty, value: ep};
}

async function resolveWorkspaceId(client, {workspaceId, username}) {
  if (workspaceId) return workspaceId;
  if (!username) throw new Error('Provide --workspace-id or --username');
  const {rows} = await client.query(
    `SELECT id FROM accounts WHERE lower(username) = lower($1)`,
    [username],
  );
  if (!rows.length) throw new Error(`Account not found: ${username}`);
  return `account:${rows[0].id}`;
}

async function main() {
  const port = Number(process.env.GL_DB_PORT || 0);
  if (port !== 5556) {
    throw new Error('Refusing preview against non-disposable DB; set GL_DB_PORT=5556');
  }
  if (!process.env.GL_DB_PASSWORD) throw new Error('GL_DB_PASSWORD required');

  const referencePath = path.resolve(arg('reference'));
  if (!referencePath || !fs.existsSync(referencePath)) {
    throw new Error('--reference=path to evo-reference-normalized.json required');
  }
  const outDir = path.resolve(
    arg('out', path.join(process.env.HOME || root, 'GarageLedger-Backups', 'evo-reference', 'preview')),
  );
  if (outDir.startsWith(root) && !outDir.includes(`${path.sep}private${path.sep}`)) {
    throw new Error('Refusing to write preview artifacts into the public tree');
  }

  const reference = parseEvoReferenceDocument(fs.readFileSync(referencePath, 'utf8'));
  const byCar = new Map((reference.vehicles ?? []).map((vehicle) => [vehicle.car_id, vehicle]));

  const pool = new pg.Pool({
    host: process.env.GL_DB_HOST || '127.0.0.1',
    port,
    database: process.env.GL_DB_NAME || 'garageledger',
    user: process.env.GL_DB_USER || 'garageledger',
    password: process.env.GL_DB_PASSWORD,
  });

  let preview;
  const client = await pool.connect();
  try {
    // READ ONLY — no BEGIN that writes; explicit transaction read-only.
    await client.query('BEGIN READ ONLY');
    const workspaceId = await resolveWorkspaceId(client, {
      workspaceId: arg('workspace-id'),
      username: arg('username', 'tw5126'),
    });
    const {rows} = await client.query(
      `SELECT revision::text AS revision, state, updated_at
       FROM workspaces WHERE id = $1`,
      [workspaceId],
    );
    if (!rows.length) throw new Error(`Workspace not found: ${workspaceId}`);
    const revision = rows[0].revision;
    const state = rows[0].state;
    const fingerprint = stateFingerprint(state);
    const cars = Array.isArray(state?.cars) ? state.cars : [];
    const evoCohort = cars.filter((car) => truthyEvo(car?.raw?.evo));

    const vehicleReports = evoCohort.map((car) => {
      const carId = car?.raw?.carId ?? null;
      const ref = carId ? byCar.get(carId) : null;
      const eligibility = reconcileEligibility({
        carId,
        cohortEvoSupported: ref?.bundles?.asec != null,
        hasAsecEvoBundle: ref?.bundles?.asec != null,
        hasA9EvoBundle: ref?.bundles?.a9garage != null,
        personalRawEvo: car?.raw?.evo,
      });
      // Cohort capability for ASEC-capable cars is true when ASEC bundle exists;
      // for A9-only gates, retained catalog capability stays false unless cohort says otherwise.
      if (A9_ONLY_ELIGIBILITY_GATES.some((gate) => gate.car_id === carId)) {
        Object.assign(eligibility, reconcileEligibility({
          carId,
          cohortEvoSupported: false,
          hasAsecEvoBundle: false,
          hasA9EvoBundle: ref?.bundles?.a9garage != null,
          personalRawEvo: car?.raw?.evo,
        }));
      }

      const resolved = ref ? resolveEvoBundle(ref, 'merged_strict') : null;
      const asecCoverage = componentCoverage(ref?.bundles?.asec);
      const a9Coverage = componentCoverage(ref?.bundles?.a9garage);
      const equipped = equippedEvoParts(car);
      const goldMax = goldMaxPartsPresent(car);
      const compatibleBaseline = goldMax && (ref?.bundles?.asec != null || ref?.bundles?.a9garage != null);
      // A9-only eligibility gates require operator policy before counting as calculable.
      const a9OnlyPolicyBlocked = eligibility.unresolved_conflict != null
        || eligibility.status === 'source_supported_a9_only_catalog_capability_false'
        || eligibility.status === 'source_supported_a9_only';
      const calculableReference = resolved?.status === 'ok'
        && compatibleBaseline
        && !a9OnlyPolicyBlocked;
      const missingEquipped = !equipped.non_empty;

      return {
        car_id: carId,
        name: car?.raw?.car ?? ref?.name ?? null,
        identity: {
          personal_car_id: carId,
          reference_car_id: ref?.car_id ?? null,
          asec_id: ref?.asec_id ?? null,
          mapped: ref != null,
        },
        existing: {
          raw_evo: car?.raw?.evo ?? null,
          manual_rank: car?.raw?.manualRank ?? null,
          evo_parts: equipped,
          standard_parts_gold_max_shape: goldMax,
        },
        proposed_reference: ref
          ? {
            has_asec_bundle: ref.bundles.asec != null,
            has_a9_bundle: ref.bundles.a9garage != null,
            compatibility: ref.compatibility,
            named_splits: ref.splits,
            asec_component_coverage: asecCoverage,
            a9_component_coverage: a9Coverage,
            merged_strict: {
              status: resolved.status,
              note: resolved.note ?? null,
            },
          }
          : null,
        eligibility,
        compatible_gold_max_baseline_available: compatibleBaseline,
        calculable_reference_coverage: calculableReference,
        missing_personal_equipped_components: missingEquipped,
        notes: [
          'reference coverage ≠ personal configuration completeness',
          'raw.evo is not overwritten',
          'no inferred equipped parts persisted',
        ],
      };
    });

    const proposedCatalogIncrease = {
      vehicles_with_any_bundle: vehicleReports.filter((row) => row.proposed_reference).length,
      vehicles_with_asec_bundle: vehicleReports.filter((row) => row.proposed_reference?.has_asec_bundle).length,
      vehicles_with_a9_only: vehicleReports.filter((row) => row.proposed_reference?.has_a9_bundle && !row.proposed_reference?.has_asec_bundle).length,
      merged_strict_ok: vehicleReports.filter((row) => row.proposed_reference?.merged_strict?.status === 'ok').length,
      merged_strict_incompatible: vehicleReports.filter((row) => row.proposed_reference?.merged_strict?.status === 'incompatible').length,
    };

    const beforeAfter = {
      before: {
        catalog_evo_parts_rows: 'unchanged / empty in Stage A apply (not executed)',
        personal_raw_evo: 'preserved',
        personal_evoParts: 'preserved (typically empty)',
        personal_equipped_components: 'none inferred',
      },
      after_reference_only_if_authorized: {
        private_normalized_reference_document: 'available off-repo',
        personal_workspace: 'unchanged',
        browser_working_copy: 'unchanged',
        note: 'Stage A does not apply enrichment',
      },
      rollback: {
        strategy: 'No apply performed — nothing to roll back. Future apply must be transactional, revision-gated, fingerprint-checked, and reversible by restoring the pre-apply workspace revision + catalog release link.',
        current_revision: revision,
        current_fingerprint: fingerprint,
      },
    };

    preview = {
      generated_at: new Date().toISOString(),
      mode: 'read_only_personal_enrichment_preview',
      mutations: {
        postgresql: false,
        browser_working_copy: false,
        personal_configuration: false,
        inferred_parts_persisted: false,
      },
      workspace: {
        id: workspaceId,
        revision,
        fingerprint,
        updated_at: rows[0].updated_at,
        car_count: cars.length,
        personal_evo_cohort_count: evoCohort.length,
        personal_evo_cohort: evoCohort.map((car) => car?.raw?.carId).filter(Boolean).sort(),
      },
      reference: {
        schema: reference.schema,
        acquired_at: reference.acquired_at,
        path: referencePath,
        coverage: reference.coverage,
      },
      vehicles: vehicleReports.sort((a, b) => String(a.car_id).localeCompare(String(b.car_id))),
      eligibility_summary: vehicleReports.map((row) => ({
        car_id: row.car_id,
        status: row.eligibility.status,
        unresolved_conflict: row.eligibility.unresolved_conflict,
      })),
      proposed_catalog_size_increase: proposedCatalogIncrease,
      source_conflicts: vehicleReports
        .filter((row) => row.proposed_reference?.compatibility?.status === 'incompatible'
          || (row.proposed_reference?.named_splits?.length ?? 0) > 0)
        .map((row) => ({
          car_id: row.car_id,
          compatibility: row.proposed_reference?.compatibility,
          splits: row.proposed_reference?.named_splits,
        })),
      proposed_reference_only_apply_procedure: {
        authorized: false,
        steps_when_separately_authorized: [
          'Re-run this preview against the latest workspace revision/fingerprint',
          'Confirm reuse_authorized on the reference document',
          'Operator attestation for P1/Porsche/C11 policy if enabling A9-only',
          'Apply normalized reference into a new catalog release only (not personal evoParts)',
          'Keep raw.evo untouched; do not invent equipped components',
          'Verify fingerprint/revision unchanged for personal workspace after reference publish',
          'Retain pre-apply catalog release id for rollback',
        ],
        stop: 'Stage A stops before personal enrichment apply',
      },
      before_after_reference_only: beforeAfter,
    };

    await client.query('ROLLBACK');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }

  ensureDir(outDir);
  const stamp = preview.generated_at.replace(/[:.]/g, '-');
  const outFile = path.join(outDir, `enrichment-preview-${stamp}.json`);
  const latest = path.join(outDir, 'enrichment-preview-latest.json');
  writePrivate(outFile, `${JSON.stringify(preview, null, 2)}\n`);
  writePrivate(latest, `${JSON.stringify(preview, null, 2)}\n`);

  console.log(JSON.stringify({
    ok: true,
    out_file: outFile,
    latest,
    workspace: preview.workspace,
    cohort: preview.workspace.personal_evo_cohort_count,
    proposed_catalog_size_increase: preview.proposed_catalog_size_increase,
    mutations: preview.mutations,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
