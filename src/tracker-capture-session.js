/** Pure helpers for cumulative A9Garage display-capture sessions (no Chrome APIs). */

import {createHash} from 'node:crypto';
import {requestedPageUnitFromUrl, normalizeUnitLabel} from './speed-units.js';

/**
 * Stable identity for an ownership export that ignores exported_at drift when
 * car rows are identical. Prefer this over timestamp equality for resume checks.
 */
export function ownershipContentHash(doc) {
  const rows = (doc.cars || [])
    .map((c) => `${c.carId}\t${c.car}\t${c.locked ? 1 : 0}\t${c.star ?? ''}\t${c.rank ?? ''}`)
    .sort();
  return createHash('sha256').update(rows.join('\n')).digest('hex');
}

export function emptySession(doc) {
  const unlocked = (doc.cars || []).filter((c) => !c.locked);
  return {
    schema: 'garageledger-display-capture-session-1',
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ownership_exported_at: doc.exported_at,
    ownership_content_hash: ownershipContentHash(doc),
    expected_unlocked: unlocked.length,
    expected_ids: unlocked.map((c) => c.carId),
    records_by_id: {},
    conflicts: [],
    passes: [],
    live: {active: false, paused: false, started_at: null, stopped_at: null, last_scan_at: null, scans: 0},
  };
}

/**
 * Deduplicate unmatched card signatures across passes for session export.
 * Separates expected locked exclusions from unresolved unlocked/unknown cards.
 */
export function aggregateUnmatchedSignatures(session) {
  const map = new Map();
  for (const pass of session.passes || []) {
    for (const u of pass.unmatched_details || []) {
      const textKey = String(u.raw_visible_text || '')
        .normalize('NFKC')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .toLowerCase()
        .slice(0, 240);
      const key = [u.rejection_reason || '', u.matched_locked_id || '', textKey].join('|');
      const prev = map.get(key);
      if (prev) {
        prev.occurrence_count += 1;
        continue;
      }
      const locked = /locked_excluded|key_locked/.test(u.rejection_reason || '');
      map.set(key, {
        manufacturer: u.manufacturer ?? null,
        model: u.model ?? null,
        page_class_guess: u.page_class_guess ?? null,
        lock_state: locked ? 'locked' : ((u.lock_indicators || []).length ? 'key_indicated' : 'unlocked_or_unknown'),
        raw_visible_text: u.raw_visible_text || '',
        candidate_ids: [...(u.candidate_ids || [])],
        rejection_reason: u.rejection_reason || 'unmatched',
        matched_locked_id: u.matched_locked_id ?? null,
        status_tokens_present: u.status_tokens_present || null,
        occurrence_count: 1,
      });
    }
  }
  const signatures = [...map.values()].sort((a, b) => b.occurrence_count - a.occurrence_count);
  const locked_exclusions = signatures.filter((s) => /locked_excluded|key_locked/.test(s.rejection_reason));
  const edit_control_noise = signatures.filter((s) => s.rejection_reason === 'edit_control_without_card');
  const unresolved = signatures.filter(
    (s) => !/locked_excluded|key_locked|edit_control_without_card/.test(s.rejection_reason),
  );
  return {
    unmatched_signature_count: signatures.length,
    locked_exclusions,
    unresolved_unlocked_or_unknown: unresolved,
    edit_control_noise,
    signatures,
  };
}

export function displayedSpeedUnitFromText(text) {
  const m = String(text || '').match(/TOP\s*SPEED\s*\((MPH|KM\/H)\)/i);
  if (!m) return null;
  return normalizeUnitLabel(m[1]);
}

export function enrichRecordUnits(rec) {
  const requested = requestedPageUnitFromUrl(rec.source_url);
  const displayed = displayedSpeedUnitFromText(rec.raw_visible_text);
  return {
    ...rec,
    requested_page_unit: requested,
    displayed_speed_unit: displayed,
    // Numerical resolution deferred to compare (dual interpret when suspicious).
    resolved_numerical_unit: null,
  };
}

export function mergePass(session, pass) {
  const next = structuredClone(session);
  next.updated_at = new Date().toISOString();
  let added = 0;
  let refreshed = 0;
  let conflicted = 0;
  for (const raw of pass.records || []) {
    const rec = enrichRecordUnits({
      ...raw,
      source_url: raw.source_url || pass.source_url,
    });
    const prev = next.records_by_id[rec.carId];
    if (!prev) {
      next.records_by_id[rec.carId] = rec;
      added++;
      continue;
    }
    if (prev.raw_visible_text === rec.raw_visible_text) {
      refreshed++;
      next.records_by_id[rec.carId] = {...prev, ...rec, observation_unchanged: true};
      continue;
    }
    conflicted++;
    next.conflicts.push({
      carId: rec.carId,
      previous: prev,
      next: rec,
      flagged_at: new Date().toISOString(),
    });
    next.records_by_id[rec.carId] = {...rec, prior_conflict: true};
  }
  next.passes.push({
    at: new Date().toISOString(),
    source_url: pass.source_url,
    scanned_edit_buttons: pass.scanned_edit_buttons,
    unmatched_controls: pass.unmatched_controls,
    unmatched_details: Array.isArray(pass.unmatched_details) ? pass.unmatched_details : undefined,
    batch_records: (pass.records || []).length,
    mode: pass.mode || 'manual',
    added,
    refreshed,
    conflicted,
  });
  return {session: next, added, refreshed, conflicted};
}

export function progressView(session) {
  const ids = Object.keys(session.records_by_id);
  const missing = session.expected_ids.filter((id) => !session.records_by_id[id]);
  const byClass = {D: 0, C: 0, B: 0, A: 0, S: 0, unknown: 0};
  for (const id of ids) {
    const g = session.records_by_id[id].page_class_guess || 'unknown';
    byClass[g] = (byClass[g] || 0) + 1;
  }
  return {
    captured: ids.length,
    expected: session.expected_unlocked,
    missing: missing.length,
    conflicts: session.conflicts.length,
    passes: session.passes.length,
    byClass,
    missing_sample: missing.slice(0, 12),
    live: session.live || null,
  };
}

export function exportPayload(session) {
  const records = Object.values(session.records_by_id).map((r) => ({
    carId: r.carId,
    raw_visible_text: r.raw_visible_text,
    match_method: r.match_method,
    captured_at: r.captured_at,
    source_url: r.source_url,
    page_class_guess: r.page_class_guess ?? null,
    prior_conflict: !!r.prior_conflict,
    requested_page_unit: r.requested_page_unit ?? requestedPageUnitFromUrl(r.source_url),
    displayed_speed_unit: r.displayed_speed_unit ?? displayedSpeedUnitFromText(r.raw_visible_text),
    resolved_numerical_unit: r.resolved_numerical_unit ?? null,
  }));
  const captured = new Set(records.map((r) => r.carId));
  const unmatched = aggregateUnmatchedSignatures(session);
  return {
    schema: 'garageledger-display-capture-1',
    session_schema: 'garageledger-display-capture-session-1',
    captured_at: new Date().toISOString(),
    source_url: session.passes.at(-1)?.source_url || 'https://a9garage.pages.dev/cars',
    exported_at: session.ownership_exported_at,
    ownership_content_hash: session.ownership_content_hash ?? null,
    records,
    missing_car_ids: session.expected_ids.filter((id) => !captured.has(id)),
    unmatched_controls: session.passes.reduce((n, p) => n + (p.unmatched_controls || 0), 0),
    unmatched_details: {
      signature_count: unmatched.unmatched_signature_count,
      locked_exclusions: unmatched.locked_exclusions,
      unresolved_unlocked_or_unknown: unmatched.unresolved_unlocked_or_unknown,
      edit_control_noise: unmatched.edit_control_noise,
    },
    duplicate_ids: [],
    conflicts: session.conflicts,
    progress: progressView(session),
    unit_policy: {
      display_preference: 'mph',
      canonical_storage: 'top_speed_mph',
      note: 'Acceleration/handling/nitro are never speed-converted. Ambiguous speeds stay unresolved.',
    },
  };
}
