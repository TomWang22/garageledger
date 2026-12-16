#!/usr/bin/env node
/**
 * Dry-run surgical A9Garage Venom F5 5★ nitro overlay (41.77 → 41.09).
 * READ-ONLY against PG 5556. Never writes the workspace.
 *
 *   GL_DB_PASSWORD=… GL_DB_PORT=5556 node tools/venom-f5-a9-star5-nitro-overlay-dry-run.mjs
 */
import {createHash} from 'node:crypto';
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import pg from 'pg';
import {expandDurableWorkspaceFromClient} from '../server/expand-durable-workspace.mjs';
import {estimateCustomBuildStats} from '../src/custom-build-estimate.js';
import {
  applyStarMetricOverlay,
  VENOM_F5_A9_STAR5_NITRO_OVERLAY,
} from '../src/reference-star-metric-overlay.js';

const DB_PORT = Number(process.env.GL_DB_PORT || 5556);
const password = process.env.GL_DB_PASSWORD;
const OWNER = process.env.GL_AUDIT_OWNER_KEY || 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
const OUT_DIR = process.env.GL_OVERLAY_OUT
  || 'docs/superpowers/evidence/venom-f5-nitro-freshness/overlay-dry-run';

if (DB_PORT !== 5556) throw new Error('Dry-run requires GL_DB_PORT=5556');
if (!password) throw new Error('GL_DB_PASSWORD required');

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonical(value[key])]),
    );
  }
  return value;
}

function sha16(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex').slice(0, 16);
}

async function main() {
  const pool = new pg.Pool({
    host: process.env.GL_DB_HOST || '127.0.0.1',
    port: DB_PORT,
    database: process.env.GL_DB_NAME || 'garageledger',
    user: process.env.GL_DB_USER || 'garageledger',
    password,
  });
  try {
    const client = await pool.connect();
    let id;
    let revision;
    let state;
    try {
      const {rows} = await client.query(
        'SELECT id, revision, state FROM workspaces WHERE id = $1',
        [OWNER],
      );
      if (!rows.length) throw new Error(`Workspace not found: ${OWNER}`);
      id = rows[0].id;
      revision = rows[0].revision;
      state = await expandDurableWorkspaceFromClient(client, rows[0].state);
    } finally {
      client.release();
    }
    const car = (state.cars || []).find((c) => c?.raw?.carId === 'hennessey-venom-f5');
    const beforeA9 = state.catalogViews?.a9?.['hennessey-venom-f5']?.raw?.star_profiles?.[5]?.stats?.nitro
      ?? state.catalogViews?.a9?.['hennessey-venom-f5']?.raw?.star_profiles?.['5']?.stats?.nitro;
    const beforeAsec = state.catalogViews?.asec?.['hennessey-venom-f5']?.raw?.star_profiles?.[5]?.stats?.nitro
      ?? state.catalogViews?.asec?.['hennessey-venom-f5']?.raw?.star_profiles?.['5']?.stats?.nitro;

    const provenance = {
      observed_at: process.env.GL_OVERLAY_OBSERVED_AT || new Date().toISOString(),
      source_url: 'https://pub-17b83e02b03a4406bf13accc3041b480.r2.dev/api_cars_details.json',
      source_format: 'packed_v1',
      source_provider: 'a9garage',
      source_car_id: 301,
      source_fingerprint: process.env.GL_OVERLAY_SOURCE_FP || 'live-r2-packed-v1-venom-star5-nitro-41.09',
      note: 'Operator-confirmed live A9Garage full 5★ nitro; retained dump was 41.77 (= no-EIP).',
    };

    const {state: nextState, diff, rollback} = applyStarMetricOverlay(state, {
      ...VENOM_F5_A9_STAR5_NITRO_OVERLAY,
      provenance,
    });

    const mergedRef = nextState.catalog['hennessey-venom-f5'];
    const estimates = {};
    for (const [label, selectedProvider] of [
      ['a9garage', 'a9garage'],
      ['asec', 'asec'],
      ['withhold', null],
    ]) {
      estimates[label] = estimateCustomBuildStats({
        reference: mergedRef,
        ownedStars: 5,
        installedEpics: {
          top_speed: car?.parts?.top_speed?.epic ?? 0,
          acceleration: car?.parts?.acceleration?.epic ?? 0,
          handling: car?.parts?.handling?.epic ?? 0,
          nitro: car?.parts?.nitro?.epic ?? 0,
        },
        enabled: true,
        modifiers: {regularsComplete: true},
        selectedProvider,
      });
    }

    const artifact = {
      mode: 'dry-run',
      wrote_workspace: false,
      workspace_id: id,
      authoritative_revision: revision,
      save_semantics: {
        required: 'PUT /workspaces with If-Match / revision check against authoritative_revision',
        omit_unchanged_references: false,
        note: 'Explicit full reference save required so an older browser WC cannot resurrect stale A9 star_5 nitro via fingerprint omit.',
      },
      before: {
        a9_star5_nitro: beforeA9,
        asec_star5_nitro: beforeAsec,
        catalog_fingerprint: sha16({
          a9: state.catalogViews?.a9?.['hennessey-venom-f5'],
          asec: state.catalogViews?.asec?.['hennessey-venom-f5'],
          merged: state.catalogViews?.merged?.['hennessey-venom-f5'],
          catalog: state.catalog?.['hennessey-venom-f5'],
        }),
      },
      diff,
      estimates: {
        a9garage: {
          ok: estimates.a9garage.ok,
          nitro: estimates.a9garage.attributes?.nitro?.estimatedStat ?? null,
          per_eip: estimates.a9garage.attributes?.nitro?.estimatedPerEip ?? null,
          reason: estimates.a9garage.reason ?? null,
        },
        asec: {
          ok: estimates.asec.ok,
          nitro: estimates.asec.attributes?.nitro?.estimatedStat ?? null,
          per_eip: estimates.asec.attributes?.nitro?.estimatedPerEip ?? null,
          reason: estimates.asec.reason ?? null,
        },
        withhold: {
          ok: estimates.withhold.ok,
          reason: estimates.withhold.reason ?? null,
        },
      },
      rollback_procedure: [
        '1. Load rollback.restoreA9Row into catalogViews.a9[hennessey-venom-f5] (and a9garage alias if present).',
        '2. Restore catalogViews.merged[hennessey-venom-f5] from rollback.restoreMerged.',
        '3. Restore state.catalog[hennessey-venom-f5] from rollback.restoreCatalog.',
        '4. Durable save with revision check against the post-overlay revision (or re-read authoritative head).',
        '5. Confirm Prefer A9Garage nitro estimate returns 39.85 again at 0/2 EIP.',
      ],
      rollback,
      personal_write_authorized: false,
    };

    mkdirSync(OUT_DIR, {recursive: true});
    const afterFingerprint = sha16({
      a9: nextState.catalogViews?.a9?.['hennessey-venom-f5'],
      asec: nextState.catalogViews?.asec?.['hennessey-venom-f5'],
      merged: nextState.catalogViews?.merged?.['hennessey-venom-f5'],
      catalog: nextState.catalog?.['hennessey-venom-f5'],
    });
    artifact.after = {
      catalog_fingerprint: afterFingerprint,
      a9_star5_nitro: diff.a9.after,
      asec_star5_nitro: diff.asec.after,
      merged_star5_nitro: diff.merged.after,
    };
    artifact.rollback.after_fingerprint = afterFingerprint;
    artifact.rollback_procedure = [
      '1. Re-read authoritative workspace revision and require it to match the post-overlay revision (or re-run dry-run).',
      `2. Verify current Venom catalog fingerprint equals after.catalog_fingerprint (${afterFingerprint}) before restoring.`,
      '3. Load rollback.restoreA9Row into catalogViews.a9[hennessey-venom-f5] (and a9garage alias if present).',
      '4. Restore catalogViews.merged[hennessey-venom-f5] from rollback.restoreMerged.',
      '5. Restore state.catalog[hennessey-venom-f5] from rollback.restoreCatalog.',
      '6. Durable save with revision check; do not omit reference blobs.',
      '7. Confirm Prefer A9Garage nitro estimate returns 39.85 again at 0/2 EIP.',
    ];
    const outPath = join(OUT_DIR, `rev-${revision}-dry-run.json`);
    writeFileSync(outPath, `${JSON.stringify(artifact, null, 2)}\n`);
    writeFileSync(join(OUT_DIR, `rev-${revision}-rollback-artifact.json`), `${JSON.stringify({
      authoritative_revision_at_dry_run: revision,
      after_fingerprint: afterFingerprint,
      rollback,
      procedure: artifact.rollback_procedure,
    }, null, 2)}\n`);

    console.log(JSON.stringify({
      out: outPath,
      revision,
      diff: {
        a9: diff.a9,
        asec: diff.asec.after,
        merged_after: diff.merged.after,
        conflict: diff.merged.conflict_path,
      },
      estimates: artifact.estimates,
      wrote_workspace: false,
    }, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
