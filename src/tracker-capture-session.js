/** Pure helpers for cumulative A9Garage display-capture sessions (no Chrome APIs). */

import {requestedPageUnitFromUrl, normalizeUnitLabel} from './speed-units.js';

export function emptySession(doc) {
  const unlocked = (doc.cars || []).filter((c) => !c.locked);
  return {
    schema: 'garageledger-display-capture-session-1',
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ownership_exported_at: doc.exported_at,
    expected_unlocked: unlocked.length,
    expected_ids: unlocked.map((c) => c.carId),
    records_by_id: {},
    conflicts: [],
    passes: [],
    live: {active: false, paused: false, started_at: null, stopped_at: null, last_scan_at: null, scans: 0},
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
  return {
    schema: 'garageledger-display-capture-1',
    session_schema: 'garageledger-display-capture-session-1',
    captured_at: new Date().toISOString(),
    source_url: session.passes.at(-1)?.source_url || 'https://a9garage.pages.dev/cars',
    exported_at: session.ownership_exported_at,
    records,
    missing_car_ids: session.expected_ids.filter((id) => !captured.has(id)),
    unmatched_controls: session.passes.reduce((n, p) => n + (p.unmatched_controls || 0), 0),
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
