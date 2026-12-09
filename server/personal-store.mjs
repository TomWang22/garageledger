/**
 * Normalized personal garage persistence (v0.9.0).
 * Dual-writes with workspaces JSONB; never destroys snapshot rows.
 */
import {empty, ingest, metrics} from '../src/model.js';
import {createHash} from 'node:crypto';

export const STORE_MODES = ['jsonb', 'dual', 'normalized'];
export const METRICS = metrics.map(([k]) => k);

const clone = (x) => JSON.parse(JSON.stringify(x));

export function resolveStoreMode(env = process.env) {
  const mode = (env.GL_PERSONAL_STORE || 'dual').toLowerCase();
  if (!STORE_MODES.includes(mode)) throw new Error('Invalid GL_PERSONAL_STORE: ' + mode);
  return mode;
}

function provenanceFromCurrent(current, status) {
  const src = (current?.source || '').toLowerCase();
  if (src.includes('screenshot')) return 'game_screenshot_observation';
  if (src.includes('tracker') || src.includes('website')) return 'tracker_displayed_value';
  if (src.includes('reference') || src.includes('candidate')) return 'calculated_candidate';
  if (src.includes('manual') || status === 'verified' || status === 'draft') return 'manual_observation';
  return 'unknown';
}

function confirmationFromStatus(status) {
  if (status === 'verified') return 'verified';
  if (status === 'draft') return 'draft';
  if (status === 'stale') return 'stale';
  return 'missing';
}

function identityStatus(car) {
  if (!car?.raw?.carId) return 'unresolved';
  if (car.identityConflict) return 'conflict';
  if (car.identityProvisional) return 'provisional';
  return 'resolved';
}

export function vehicleSyncKey(carOrPlan) {
  const carId = carOrPlan?.car_id ?? carOrPlan?.raw?.carId ?? null;
  if (carId) return String(carId);
  const name = carOrPlan?.display_name || carOrPlan?.raw?.car || 'unknown';
  const prior = carOrPlan?.sync_key || carOrPlan?.legacy_payload?.sync_key;
  if (prior) return String(prior);
  return 'unresolved:' + createHash('sha256').update(String(name)).digest('hex').slice(0, 24);
}

/** Per-metric provenance rows from a current/history observation blob. */
export function metricRowsFromObservation(observation, fallbackStatus) {
  const data = observation?.data || null;
  const status = observation?.status || fallbackStatus || 'missing';
  const sharedKind = provenanceFromCurrent(data || {}, status);
  const sharedConf = confirmationFromStatus(status);
  const sources = data?.metricSources || data?.sources || {};
  const confirmations = data?.metricConfirmations || data?.confirmations || {};
  const recordedMap = data?.metricRecorded || {};
  const rows = [];
  for (const [metric, , precision] of metrics) {
    const override = sources[metric];
    let kind = sharedKind;
    let sourceDetail = data?.source || null;
    if (override && typeof override === 'object') {
      kind = override.kind || override.provenance_kind || kind;
      sourceDetail = override.detail || override.source_detail || sourceDetail;
    } else if (typeof override === 'string') {
      kind = override;
    }
    const conf = confirmations[metric] || sharedConf;
    rows.push({
      metric,
      value: data ? (data[metric] ?? null) : null,
      unit: metric === 'top_speed_mph' ? 'mph' : null,
      display_precision: precision,
      provenance_kind: kind,
      confirmation_status: conf,
      source_detail: sourceDetail,
      recorded_at: recordedMap[metric] || data?.recorded || null,
    });
  }
  return rows;
}

function slotRowsFromParts(parts, kindDefault = 'other') {
  const rows = [];
  if (!parts || typeof parts !== 'object') return rows;
  for (const [attr, value] of Object.entries(parts)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [kind, slots] of Object.entries(value)) {
        const list = Array.isArray(slots) ? slots : (typeof slots === 'number' ? Array.from({length: slots}, (_, i) => i + 1) : []);
        for (const slot of list) {
          const n = Number(slot);
          if (Number.isInteger(n) && n > 0) {
            rows.push({
              attribute: ['top_speed', 'acceleration', 'handling', 'nitro'].includes(attr) ? attr : 'unknown',
              kind: ['stage', 'common', 'rare', 'epic', 'evo'].includes(kind) ? kind : kindDefault,
              slot: n,
              state: 'installed',
            });
          }
        }
      }
    } else if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
      for (let slot = 1; slot <= value; slot++) {
        rows.push({
          attribute: ['top_speed', 'acceleration', 'handling', 'nitro'].includes(attr) ? attr : 'unknown',
          kind: kindDefault,
          slot,
          state: 'installed',
        });
      }
    } else if (value === true) {
      rows.push({attribute: 'unknown', kind: kindDefault, slot: 1, state: 'installed'});
    } else if (value === false || value == null) {
      rows.push({attribute: ['top_speed', 'acceleration', 'handling', 'nitro'].includes(attr) ? attr : 'unknown', kind: kindDefault, slot: 1, state: 'missing'});
    } else {
      rows.push({attribute: 'unknown', kind: kindDefault, slot: 1, state: 'unknown'});
    }
  }
  return rows;
}

function candidateIdempotency(carId, cand) {
  const body = JSON.stringify({
    carId,
    source: cand?.source,
    kind: cand?.kind,
    revision: cand?.revision,
    stats: cand?.stats,
    missing: cand?.missing,
    release: cand?.release ?? cand?.releaseId,
  });
  return createHash('sha256').update(body).digest('hex').slice(0, 40);
}

function collectCandidates(car) {
  const out = [];
  const push = (cand, fallbackSource) => {
    if (!cand) return;
    out.push({
      source: cand.source || fallbackSource,
      kind: cand.kind || 'calculated_candidate',
      status: 'pending',
      stats: cand.stats || {},
      field_status: cand.fieldStatus || cand.field_status || {},
      missing: cand.missing || {},
      issues: cand.issues || [],
      release_key: cand.release || cand.releaseId || null,
      target_revision: cand.revision ?? car.revision,
      recorded_at: cand.recorded || null,
      legacy_payload: cand,
    });
  };
  push(car.quickCandidate, 'quick_config');
  push(car.importCandidate, 'json_import');
  push(car.acquisitionCandidate, car.acquisitionCandidate?.source || 'manual');
  if (car.displayCapture?.parsed) {
    push({
      source: 'display_capture',
      kind: 'tracker_displayed_value',
      stats: car.displayCapture.parsed,
      revision: car.displayCapture.revision,
      recorded: car.displayCapture.captured_at,
    }, 'display_capture');
  }
  return out;
}

/** Map a garageledger-1 state into relational upserts (pure). */
export function planNormalizedWrite(ownerKey, state) {
  if (!ownerKey) throw new Error('ownerKey required');
  const doc = ingest(empty(), state);
  const vehicles = [];
  const unsupported = [];

  for (const car of doc.cars) {
    const carId = car.raw?.carId || null;
    const knownKeys = new Set([
      'raw', 'revision', 'current', 'status', 'history', 'class', 'maxStars', 'build',
      'parts', 'evoParts', 'active', 'quickCandidate', 'importCandidate', 'acquisitionCandidate',
      'displayCapture', 'onboarding', 'legacyModes', 'identityConflict', 'identityProvisional',
    ]);
    const legacy = {};
    for (const [k, v] of Object.entries(car)) {
      if (!knownKeys.has(k)) {
        legacy[k] = v;
        unsupported.push({carId, field: k});
      }
    }
    if (car.onboarding) legacy.onboarding = car.onboarding;
    if (car.legacyModes) legacy.legacyModes = car.legacyModes;
    if (car.displayCapture) legacy.displayCapture = car.displayCapture;

    const revisions = [];
    // Historical entries first (older → newer), then active tip.
    for (const h of car.history || []) {
      revisions.push({
        revision_number: h.revision ?? 0,
        owned_stars: h.configuration?.raw?.star ?? car.raw.star,
        upgrade_profile: h.configuration?.raw?.upgStar ?? null,
        evo: !!(h.configuration?.raw?.evo),
        overclock: !!(h.configuration?.raw?.oc),
        no_eip: !!(h.configuration?.raw?.noEip),
        build: h.configuration?.build ?? car.build,
        parts: h.configuration?.parts || {},
        evo_parts: h.configuration?.evoParts || {},
        is_active: false,
        recorded_at: h.data?.recorded || null,
        observation: h.data ? {data: h.data, status: h.status || 'stale'} : null,
        legacy_payload: {historyEntry: true},
      });
    }
    revisions.push({
      revision_number: car.revision,
      owned_stars: car.raw.star,
      upgrade_profile: car.raw.upgStar ?? null,
      evo: !!car.raw.evo,
      overclock: !!car.raw.oc,
      no_eip: !!car.raw.noEip,
      build: car.build,
      parts: car.parts || {},
      evo_parts: car.evoParts || {},
      is_active: true,
      recorded_at: car.current?.recorded || null,
      observation: car.current ? {data: car.current, status: car.status} : {data: null, status: car.status},
      legacy_payload: {},
      release_key: car.quickCandidate?.release || null,
    });

    // Deduplicate revision_number collisions by keeping last write.
    const byRev = new Map();
    for (const r of revisions) byRev.set(r.revision_number, r);

    vehicles.push({
      car_id: carId,
      sync_key: vehicleSyncKey(car),
      display_name: car.raw.car || carId || 'Unknown',
      active: !!car.active,
      locked: !!car.raw.locked,
      owned_stars: car.raw.star,
      upgrade_profile: car.raw.upgStar ?? null,
      max_stars: car.maxStars ?? null,
      class: car.class ?? null,
      build: car.build ?? null,
      evo: !!car.raw.evo,
      overclock: !!car.raw.oc,
      no_eip: !!car.raw.noEip,
      manual_rank: car.raw.manualRank ?? null,
      identity_status: identityStatus(car),
      status: car.status,
      active_revision: car.revision,
      legacy_payload: legacy,
      revisions: [...byRev.values()],
      candidates: collectCandidates(car),
      slots_hint: [
        ...slotRowsFromParts(car.parts, 'other'),
        ...slotRowsFromParts(car.evoParts, 'evo'),
      ],
    });
  }

  return {
    owner_key: ownerKey,
    revision: null, // filled by caller from workspace revision
    imports: doc.imports || [],
    catalog_cache: doc.catalog || {},
    legacy_payload: {
      schema: doc.schema,
      unsupportedFields: unsupported,
    },
    vehicles,
    unsupported,
    checksum: createHash('sha256').update(JSON.stringify(doc)).digest('hex'),
  };
}

/** Reconstruct garageledger-1 from a plan-shaped relational dump. */
export function exportGarageledgerState(dump) {
  const cars = (dump.vehicles || []).map((v) => {
    const active = (v.revisions || []).find((r) => r.is_active) || (v.revisions || []).at(-1);
    const hist = (v.revisions || [])
      .filter((r) => !r.is_active)
      .map((r) => ({
        data: observationsToCurrent(r.observations, r.observation_status),
        status: r.observation_status || 'stale',
        revision: r.revision_number,
        configuration: {
          raw: {
            carId: v.car_id,
            car: v.display_name,
            locked: v.locked,
            star: r.owned_stars,
            upgStar: r.upgrade_profile,
            evo: r.evo,
            oc: r.overclock,
            noEip: r.no_eip,
            manualRank: v.manual_rank,
          },
          parts: r.parts || {},
          evoParts: r.evo_parts || {},
          build: r.build,
        },
      }));
    const current = active ? observationsToCurrent(active.observations, active.observation_status || v.status) : null;
    const car = {
      raw: {
        carId: v.car_id || `unresolved:${v.id}`,
        car: v.display_name,
        locked: v.locked,
        star: active?.owned_stars ?? v.owned_stars,
        upgStar: active?.upgrade_profile ?? v.upgrade_profile,
        evo: active?.evo ?? v.evo,
        oc: active?.overclock ?? v.overclock,
        noEip: active?.no_eip ?? v.no_eip,
        manualRank: v.manual_rank,
      },
      revision: v.active_revision,
      current,
      status: v.status,
      history: hist,
      class: v.class,
      maxStars: v.max_stars,
      build: v.build || 'Unknown',
      parts: active?.parts || {},
      evoParts: active?.evo_parts || {},
      active: v.active,
      ...(v.legacy_payload || {}),
    };
    // Restore pending candidates into familiar fields when present.
    for (const c of v.candidates || []) {
      if (c.source === 'quick_config' || c.kind === 'calculated_candidate') {
        car.quickCandidate = {
          stats: c.stats,
          missing: c.missing,
          fieldStatus: c.field_status,
          issues: c.issues,
          kind: c.kind,
          source: c.source,
          revision: c.target_revision,
          release: c.release_key,
          recorded: c.recorded_at,
        };
      } else if (c.source === 'json_import') {
        car.importCandidate = {
          stats: c.stats,
          kind: c.kind,
          source: c.source,
          revision: c.target_revision,
          recorded: c.recorded_at,
        };
      } else {
        car.acquisitionCandidate = {
          stats: c.stats,
          kind: c.kind,
          source: c.source,
          revision: c.target_revision,
          releaseId: c.release_key,
          recorded: c.recorded_at,
          fieldStatus: c.field_status,
          missing: c.missing,
          issues: c.issues,
        };
      }
    }
    return car;
  });

  const state = {
    schema: 'garageledger-1',
    cars,
    imports: dump.imports || [],
    catalog: dump.catalog_cache || {},
  };
  return ingest(empty(), state);
}

function observationsToCurrent(observations, status) {
  if (!observations || !observations.length) return null;
  const out = {recorded: null, source: 'normalized', mode: 'Normal', metricSources: {}, metricConfirmations: {}};
  let any = false;
  const kinds = new Set();
  for (const o of observations) {
    out[o.metric] = o.value == null ? null : Number(o.value);
    if (o.value != null) any = true;
    if (o.recorded_at) out.recorded = o.recorded_at;
    if (o.source_detail) out.source = o.source_detail;
    out.metricSources[o.metric] = {kind: o.provenance_kind, detail: o.source_detail || null};
    out.metricConfirmations[o.metric] = o.confirmation_status;
    if (o.provenance_kind) kinds.add(o.provenance_kind);
  }
  if (!any && status === 'missing') return null;
  for (const m of METRICS) if (!(m in out)) out[m] = null;
  if (kinds.size === 1) out.source = [...kinds][0];
  return out;
}

export function exportParityReport(original, restored) {
  const a = ingest(empty(), original);
  const b = ingest(empty(), restored);
  const issues = [];
  const intentional = [];
  if (a.cars.length !== b.cars.length) issues.push(`car count ${a.cars.length}→${b.cars.length}`);
  const byId = new Map(b.cars.map((c) => [c.raw.carId, c]));
  for (const c of a.cars) {
    const d = byId.get(c.raw.carId);
    if (!d) {
      issues.push(`missing car ${c.raw.carId}`);
      continue;
    }
    if (c.revision !== d.revision) issues.push(`${c.raw.carId} revision ${c.revision}→${d.revision}`);
    if (c.status !== d.status) issues.push(`${c.raw.carId} status ${c.status}→${d.status}`);
    if (!!c.active !== !!d.active) issues.push(`${c.raw.carId} active ${c.active}→${d.active}`);
    if (!!c.raw.evo !== !!d.raw.evo) issues.push(`${c.raw.carId} evo mismatch`);
    if (!!c.raw.oc !== !!d.raw.oc) issues.push(`${c.raw.carId} oc mismatch`);
    if ((c.raw.manualRank ?? null) !== (d.raw.manualRank ?? null)) issues.push(`${c.raw.carId} manualRank mismatch`);
    if ((c.raw.upgStar ?? null) !== (d.raw.upgStar ?? null)) issues.push(`${c.raw.carId} upgStar mismatch`);
    if ((c.history || []).length !== (d.history || []).length) {
      intentional.push(`${c.raw.carId} history length ${ (c.history||[]).length }→${ (d.history||[]).length } (revision collisions may collapse)`);
    }
    for (const [k] of metrics) {
      const x = c.current?.[k] ?? null;
      const y = d.current?.[k] ?? null;
      if (x !== y) issues.push(`${c.raw.carId}.${k} ${x}→${y}`);
    }
    const srcA = c.current?.metricSources || c.current?.sources;
    const srcB = d.current?.metricSources || d.current?.sources;
    if (srcA && srcB) {
      for (const [k] of metrics) {
        const sa = typeof srcA[k] === 'object' ? srcA[k]?.kind : srcA[k];
        const sb = typeof srcB[k] === 'object' ? srcB[k]?.kind : srcB[k];
        if ((sa || null) !== (sb || null)) issues.push(`${c.raw.carId}.${k} provenance ${sa}→${sb}`);
      }
    }
  }
  return {
    ok: issues.length === 0,
    issues,
    intentional,
    originalCars: a.cars.length,
    restoredCars: b.cars.length,
    unlockedOriginal: a.cars.filter((c) => c.active).length,
    unlockedRestored: b.cars.filter((c) => c.active).length,
    originalChecksum: createHash('sha256').update(JSON.stringify(a)).digest('hex'),
    restoredChecksum: createHash('sha256').update(JSON.stringify(b)).digest('hex'),
  };
}

/** Apply a planned write inside an existing transaction client (incremental, stable IDs). */
export async function upsertNormalizedGarage(client, ownerKey, state, workspaceRevision) {
  const plan = planNormalizedWrite(ownerKey, state);
  const {rows: [garage]} = await client.query(
    `INSERT INTO personal_garages(owner_key, revision, imports, catalog_cache, legacy_payload, updated_at)
     VALUES ($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,now())
     ON CONFLICT(owner_key) DO UPDATE SET
       revision = EXCLUDED.revision,
       imports = EXCLUDED.imports,
       catalog_cache = EXCLUDED.catalog_cache,
       legacy_payload = EXCLUDED.legacy_payload,
       updated_at = now()
     RETURNING id, revision`,
    [
      ownerKey,
      workspaceRevision,
      JSON.stringify(plan.imports),
      JSON.stringify(plan.catalog_cache),
      JSON.stringify(plan.legacy_payload),
    ],
  );

  const {rows: existingVehicles} = await client.query(
    `SELECT id, sync_key, created_at FROM owned_vehicles WHERE garage_id = $1`,
    [garage.id],
  );
  const bySync = new Map(existingVehicles.map((r) => [r.sync_key, r]));
  const seenSync = new Set();
  const stableIds = {vehicles: {}, revisions: {}, createdAtPreserved: 0};

  let vehicleCount = 0;
  let observationCount = 0;
  let candidateCount = 0;
  let revisionCount = 0;

  for (const v of plan.vehicles) {
    const syncKey = v.sync_key || vehicleSyncKey(v);
    seenSync.add(syncKey);
    let vehicle;
    const prior = bySync.get(syncKey);
    if (prior) {
      const {rows} = await client.query(
        `UPDATE owned_vehicles SET
           car_id=$2, display_name=$3, active=$4, locked=$5, owned_stars=$6, upgrade_profile=$7,
           max_stars=$8, class=$9, build=$10, evo=$11, overclock=$12, no_eip=$13, manual_rank=$14,
           identity_status=$15, status=$16, active_revision=$17, legacy_payload=$18::jsonb,
           sync_key=$19, removed_at=NULL, updated_at=now()
         WHERE id=$1
         RETURNING id, created_at`,
        [
          prior.id, v.car_id, v.display_name, v.active, v.locked, v.owned_stars, v.upgrade_profile,
          v.max_stars, v.class, v.build, v.evo, v.overclock, v.no_eip, v.manual_rank, v.identity_status,
          v.status, v.active_revision, JSON.stringify(v.legacy_payload), syncKey,
        ],
      );
      vehicle = rows[0];
      stableIds.createdAtPreserved++;
    } else {
      const {rows} = await client.query(
        `INSERT INTO owned_vehicles(
           garage_id, car_id, display_name, active, locked, owned_stars, upgrade_profile,
           max_stars, class, build, evo, overclock, no_eip, manual_rank, identity_status,
           status, active_revision, legacy_payload, sync_key, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,now())
         RETURNING id, created_at`,
        [
          garage.id, v.car_id, v.display_name, v.active, v.locked, v.owned_stars, v.upgrade_profile,
          v.max_stars, v.class, v.build, v.evo, v.overclock, v.no_eip, v.manual_rank, v.identity_status,
          v.status, v.active_revision, JSON.stringify(v.legacy_payload), syncKey,
        ],
      );
      vehicle = rows[0];
    }
    stableIds.vehicles[syncKey] = vehicle.id;
    vehicleCount++;

    // Deactivate all revisions, then upsert planned ones without deleting history.
    await client.query(`UPDATE configuration_revisions SET is_active=false WHERE vehicle_id=$1`, [vehicle.id]);

    let activeRevId = null;
    for (const r of v.revisions) {
      const {rows: [rev]} = await client.query(
        `INSERT INTO configuration_revisions(
           vehicle_id, revision_number, owned_stars, upgrade_profile, evo, overclock, no_eip,
           build, parts, evo_parts, is_active, recorded_at, legacy_payload
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,COALESCE($12::timestamptz,now()),$13::jsonb)
         ON CONFLICT (vehicle_id, revision_number) DO UPDATE SET
           owned_stars=EXCLUDED.owned_stars,
           upgrade_profile=EXCLUDED.upgrade_profile,
           evo=EXCLUDED.evo,
           overclock=EXCLUDED.overclock,
           no_eip=EXCLUDED.no_eip,
           build=EXCLUDED.build,
           parts=EXCLUDED.parts,
           evo_parts=EXCLUDED.evo_parts,
           is_active=EXCLUDED.is_active,
           recorded_at=COALESCE(EXCLUDED.recorded_at, configuration_revisions.recorded_at),
           legacy_payload=EXCLUDED.legacy_payload
         RETURNING id`,
        [
          vehicle.id, r.revision_number, r.owned_stars, r.upgrade_profile, r.evo, r.overclock, r.no_eip,
          r.build, JSON.stringify(r.parts || {}), JSON.stringify(r.evo_parts || {}), r.is_active,
          r.recorded_at, JSON.stringify(r.legacy_payload || {}),
        ],
      );
      revisionCount++;
      stableIds.revisions[`${syncKey}:${r.revision_number}`] = rev.id;
      if (r.is_active) activeRevId = rev.id;

      if (r.release_key) {
        await client.query(
          `INSERT INTO reference_release_links(revision_id, release_key)
           VALUES ($1,$2) ON CONFLICT (revision_id, release_key) DO NOTHING`,
          [rev.id, String(r.release_key)],
        );
      }

      const metricRows = metricRowsFromObservation(r.observation, r.observation?.status || v.status);
      for (const row of metricRows) {
        await client.query(
          `INSERT INTO metric_observations(
             revision_id, metric, value, unit, display_precision, provenance_kind,
             confirmation_status, source_detail, recorded_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::timestamptz,now()))
           ON CONFLICT (revision_id, metric) DO UPDATE SET
             value = EXCLUDED.value,
             unit = EXCLUDED.unit,
             display_precision = EXCLUDED.display_precision,
             provenance_kind = EXCLUDED.provenance_kind,
             confirmation_status = EXCLUDED.confirmation_status,
             source_detail = EXCLUDED.source_detail,
             recorded_at = EXCLUDED.recorded_at`,
          [
            rev.id, row.metric, row.value, row.unit, row.display_precision,
            row.provenance_kind, row.confirmation_status, row.source_detail, row.recorded_at,
          ],
        );
        observationCount++;
      }

      if (r.is_active) {
        for (const slot of v.slots_hint || []) {
          await client.query(
            `INSERT INTO upgrade_slot_states(revision_id, attribute, kind, slot, state)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (revision_id, attribute, kind, slot) DO UPDATE SET state = EXCLUDED.state`,
            [rev.id, slot.attribute, slot.kind, slot.slot, slot.state],
          );
        }
      }
    }

    const seenCand = new Set();
    for (const c of v.candidates) {
      const key = candidateIdempotency(syncKey, c);
      seenCand.add(key);
      await client.query(
        `INSERT INTO acquisition_candidates(
           vehicle_id, target_revision, source, kind, status, stats, field_status, missing,
           issues, release_key, idempotency_key, recorded_at, legacy_payload
         ) VALUES ($1,$2,$3,$4,'pending',$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,COALESCE($11::timestamptz,now()),$12::jsonb)
         ON CONFLICT (vehicle_id, idempotency_key) DO UPDATE SET
           status = 'pending',
           stats = EXCLUDED.stats,
           field_status = EXCLUDED.field_status,
           missing = EXCLUDED.missing,
           issues = EXCLUDED.issues,
           target_revision = EXCLUDED.target_revision,
           recorded_at = EXCLUDED.recorded_at`,
        [
          vehicle.id, c.target_revision, c.source, c.kind,
          JSON.stringify(c.stats || {}), JSON.stringify(c.field_status || {}),
          JSON.stringify(c.missing || {}), JSON.stringify(c.issues || []),
          c.release_key, key, c.recorded_at, JSON.stringify(c.legacy_payload || {}),
        ],
      );
      candidateCount++;
    }
    // Candidates no longer present become stale — identities preserved.
    if (seenCand.size) {
      await client.query(
        `UPDATE acquisition_candidates SET status='stale'
         WHERE vehicle_id=$1 AND NOT (idempotency_key = ANY($2::text[])) AND status='pending'`,
        [vehicle.id, [...seenCand]],
      );
    } else {
      await client.query(
        `UPDATE acquisition_candidates SET status='stale' WHERE vehicle_id=$1 AND status='pending'`,
        [vehicle.id],
      );
    }
  }

  // Soft-remove vehicles absent from the plan (preserve history / evidence via FK retention).
  const removed = await client.query(
    `UPDATE owned_vehicles
     SET active=false, removed_at=COALESCE(removed_at, now()), updated_at=now()
     WHERE garage_id=$1 AND NOT (sync_key = ANY($2::text[])) AND removed_at IS NULL
     RETURNING id, sync_key`,
    [garage.id, [...seenSync]],
  );

  return {
    garageId: garage.id,
    garageStableId: garage.id,
    vehicleCount,
    revisionCount,
    observationCount,
    candidateCount,
    softRemoved: removed.rows.length,
    stableIds,
    unsupported: plan.unsupported,
    checksum: plan.checksum,
  };
}

export async function loadNormalizedDump(client, ownerKey) {
  const {rows: [garage]} = await client.query(
    `SELECT * FROM personal_garages WHERE owner_key = $1`,
    [ownerKey],
  );
  if (!garage) return null;

  const {rows: vehicles} = await client.query(
    `SELECT * FROM owned_vehicles WHERE garage_id = $1 AND removed_at IS NULL ORDER BY display_name`,
    [garage.id],
  );

  const dumpVehicles = [];
  for (const v of vehicles) {
    const {rows: revisions} = await client.query(
      `SELECT * FROM configuration_revisions WHERE vehicle_id = $1 ORDER BY revision_number`,
      [v.id],
    );
    const enriched = [];
    for (const r of revisions) {
      const {rows: observations} = await client.query(
        `SELECT * FROM metric_observations WHERE revision_id = $1`,
        [r.id],
      );
      enriched.push({
        ...r,
        observations,
        observation_status: observations.find((o) => o.confirmation_status === 'verified')
          ? 'verified'
          : observations.find((o) => o.confirmation_status === 'draft')
            ? 'draft'
            : observations.find((o) => o.confirmation_status === 'stale')
              ? 'stale'
              : v.status,
      });
    }
    const {rows: candidates} = await client.query(
      `SELECT * FROM acquisition_candidates WHERE vehicle_id = $1`,
      [v.id],
    );
    dumpVehicles.push({
      ...v,
      revisions: enriched,
      candidates,
    });
  }

  return {
    id: garage.id,
    owner_key: garage.owner_key,
    revision: garage.revision,
    imports: garage.imports,
    catalog_cache: garage.catalog_cache,
    legacy_payload: garage.legacy_payload,
    vehicles: dumpVehicles,
  };
}

export async function readPersonalState(client, ownerKey, mode = resolveStoreMode()) {
  await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
  if (mode === 'normalized') {
    const dump = await loadNormalizedDump(client, ownerKey);
    if (!dump) return {revision: '0', state: null, store: mode};
    return {
      revision: String(garageRevision(dump)),
      state: exportGarageledgerState(dump),
      store: mode,
    };
  }
  const {rows} = await client.query(
    `SELECT revision::text, state FROM workspaces WHERE id = $1`,
    [ownerKey],
  );
  return {revision: rows[0]?.revision ?? '0', state: rows[0]?.state ?? null, store: mode};
}

function garageRevision(dump) {
  return dump.revision ?? 0;
}

/**
 * Transactional workspace save with optional dual-write.
 * Returns {revision} or throws conflict / validation errors.
 */
export async function deletePersonalData(client, ownerKey) {
  if (!ownerKey) throw new Error('Missing tenant context');
  await client.query(`DELETE FROM personal_garages WHERE owner_key = $1`, [ownerKey]);
  await client.query(`DELETE FROM workspaces WHERE id = $1`, [ownerKey]);
  return {deletedOwner: ownerKey};
}

export async function savePersonalState(pool, ownerKey, revision, state, mode = resolveStoreMode()) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
    const {rows} = await client.query(
      `INSERT INTO workspaces(id,revision,state)
       SELECT $3,1,$2::jsonb
       WHERE $1::bigint=0 OR EXISTS(SELECT 1 FROM workspaces WHERE id=$3)
       ON CONFLICT(id) DO UPDATE SET
         revision = workspaces.revision + 1,
         state = excluded.state,
         updated_at = now()
       WHERE workspaces.revision = $1::bigint
       RETURNING revision::text`,
      [revision, JSON.stringify(state), ownerKey],
    );
    if (!rows.length) {
      await client.query('ROLLBACK');
      const err = new Error('Revision conflict; reload before saving');
      err.code = 'REVISION_CONFLICT';
      throw err;
    }
    const nextRev = rows[0].revision;
    let normalized = null;
    if (mode === 'dual' || mode === 'normalized') {
      normalized = await upsertNormalizedGarage(client, ownerKey, state, Number(nextRev));
    }
    await client.query('COMMIT');
    return {revision: nextRev, normalized, store: mode};
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw e;
  } finally {
    client.release();
  }
}

export async function backfillWorkspace(client, ownerKey, {dryRun = true} = {}) {
  const started = new Date().toISOString();
  const {rows: [ws]} = await client.query(
    `SELECT revision, state FROM workspaces WHERE id = $1`,
    [ownerKey],
  );
  if (!ws?.state) {
    return {
      status: 'failed',
      dryRun,
      report: {error: 'workspace missing', ownerKey, started},
    };
  }

  const plan = planNormalizedWrite(ownerKey, ws.state);
  const parityPreview = exportParityReport(ws.state, exportGarageledgerState({
    imports: plan.imports,
    catalog_cache: plan.catalog_cache,
    vehicles: plan.vehicles.map((v, i) => ({
      id: `preview-${i}`,
      ...v,
      revisions: v.revisions.map((r) => ({
        ...r,
        observations: r.observation?.data
          ? METRICS.map((m) => ({
            metric: m,
            value: r.observation.data[m],
            recorded_at: r.observation.data.recorded,
            source_detail: r.observation.data.source,
            confirmation_status: confirmationFromStatus(r.observation.status),
          }))
          : [],
        observation_status: r.observation?.status,
      })),
      candidates: v.candidates,
    })),
  }));

  const report = {
    ownerKey,
    dryRun,
    started,
    workspaceRevision: Number(ws.revision),
    vehicleCount: plan.vehicles.length,
    revisionCount: plan.vehicles.reduce((n, v) => n + v.revisions.length, 0),
    candidateCount: plan.vehicles.reduce((n, v) => n + v.candidates.length, 0),
    unsupported: plan.unsupported,
    unresolvedIdentities: plan.vehicles.filter((v) => v.identity_status === 'unresolved' || !v.car_id).map((v) => v.display_name),
    parity: parityPreview,
  };

  if (dryRun) {
    return {status: 'succeeded', dryRun: true, report};
  }

  await client.query('BEGIN');
  try {
    const result = await upsertNormalizedGarage(client, ownerKey, ws.state, Number(ws.revision));
    const dump = await loadNormalizedDump(client, ownerKey);
    const restored = exportGarageledgerState(dump);
    const parity = exportParityReport(ws.state, restored);
    await client.query(
      `INSERT INTO personal_migration_runs(garage_id, owner_key, dry_run, status, report, finished_at)
       VALUES ($1,$2,false,'succeeded',$3::jsonb,now())`,
      [result.garageId, ownerKey, JSON.stringify({...report, result, parity})],
    );
    await client.query('COMMIT');
    return {status: 'succeeded', dryRun: false, report: {...report, result, parity}};
  } catch (e) {
    await client.query('ROLLBACK');
    await client.query(
      `INSERT INTO personal_migration_runs(owner_key, dry_run, status, report, finished_at)
       VALUES ($1,false,'failed',$2::jsonb,now())`,
      [ownerKey, JSON.stringify({...report, error: e.message})],
    );
    throw e;
  }
}
