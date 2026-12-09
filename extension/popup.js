const STORAGE_KEY = 'garageledger_capture_session_v1';

const CAPTURE_BUTTONS = ['start', 'pause', 'resume', 'stop', 'add', 'export'];

function statusEl() {
  return document.getElementById('status');
}

function setStatus(msg) {
  statusEl().textContent = msg;
}

function requireExtensionStorage() {
  // Popup / extension page only. Page-injected scripts must not call this.
  if (typeof chrome === 'undefined') {
    throw new Error('chrome API missing — open this UI from the extension action, not a normal tab');
  }
  if (!chrome.storage) {
    throw new Error(
      "chrome.storage is undefined in the popup (reading 'local' would fail). Reload the unpacked extension at chrome://extensions after updating files.",
    );
  }
  if (!chrome.storage.local) {
    throw new Error("chrome.storage.local is unavailable — ensure the 'storage' permission is granted and reload the extension");
  }
  return chrome.storage.local;
}

function requestedPageUnit(url) {
  try {
    const q = new URL(url).searchParams.get('unit');
    if (!q) return null;
    const u = String(q).trim().toLowerCase().replace('kmh', 'km/h');
    return u === 'mph' || u === 'km/h' ? u : null;
  } catch {
    return null;
  }
}

function displayedSpeedUnit(text) {
  const m = String(text || '').match(/TOP\s*SPEED\s*\((MPH|KM\/H)\)/i);
  if (!m) return null;
  return m[1].toUpperCase() === 'MPH' ? 'mph' : 'km/h';
}

async function ownershipContentHash(doc) {
  const rows = (doc.cars || [])
    .map((c) => `${c.carId}\t${c.car}\t${c.locked ? 1 : 0}\t${c.star ?? ''}\t${c.rank ?? ''}`)
    .sort();
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rows.join('\n')));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function emptySession(doc) {
  const unlocked = doc.cars.filter((c) => !c.locked);
  return {
    schema: 'garageledger-display-capture-session-1',
    started_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ownership_exported_at: doc.exported_at,
    ownership_content_hash: await ownershipContentHash(doc),
    expected_unlocked: unlocked.length,
    expected_ids: unlocked.map((c) => c.carId),
    records_by_id: {},
    conflicts: [],
    passes: [],
    live: {active: false, paused: false, started_at: null, stopped_at: null, last_scan_at: null, scans: 0},
  };
}

function aggregateUnmatchedSignatures(session) {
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
  return {
    signature_count: signatures.length,
    locked_exclusions: signatures.filter((s) => /locked_excluded|key_locked/.test(s.rejection_reason)),
    unresolved_unlocked_or_unknown: signatures.filter(
      (s) => !/locked_excluded|key_locked|edit_control_without_card/.test(s.rejection_reason),
    ),
    edit_control_noise: signatures.filter((s) => s.rejection_reason === 'edit_control_without_card'),
  };
}

function mergePass(session, pass) {
  const next = structuredClone(session);
  next.updated_at = new Date().toISOString();
  let added = 0;
  let refreshed = 0;
  let conflicted = 0;
  for (const rec of pass.records || []) {
    const enriched = {
      ...rec,
      requested_page_unit: rec.requested_page_unit ?? requestedPageUnit(rec.source_url || pass.source_url),
      displayed_speed_unit: rec.displayed_speed_unit ?? displayedSpeedUnit(rec.raw_visible_text),
      resolved_numerical_unit: rec.resolved_numerical_unit ?? null,
    };
    const prev = next.records_by_id[enriched.carId];
    if (!prev) {
      next.records_by_id[enriched.carId] = enriched;
      added++;
      continue;
    }
    if (prev.raw_visible_text === enriched.raw_visible_text) {
      refreshed++;
      next.records_by_id[enriched.carId] = {...prev, ...enriched, observation_unchanged: true};
      continue;
    }
    conflicted++;
    next.conflicts.push({
      carId: enriched.carId,
      previous: prev,
      next: enriched,
      flagged_at: new Date().toISOString(),
    });
    next.records_by_id[enriched.carId] = {...enriched, prior_conflict: true};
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

function progressView(session) {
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

function exportPayload(session) {
  const records = Object.values(session.records_by_id).map((r) => ({
    carId: r.carId,
    raw_visible_text: r.raw_visible_text,
    match_method: r.match_method,
    captured_at: r.captured_at,
    source_url: r.source_url,
    page_class_guess: r.page_class_guess ?? null,
    prior_conflict: !!r.prior_conflict,
    requested_page_unit: r.requested_page_unit ?? requestedPageUnit(r.source_url),
    displayed_speed_unit: r.displayed_speed_unit ?? displayedSpeedUnit(r.raw_visible_text),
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
    unmatched_details: unmatched,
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

function sessionReady(session) {
  return !!(session?.expected_ids?.length && session?._ownership?.cars);
}

function updateControls(session) {
  const ready = sessionReady(session);
  const live = !!session?.live?.active;
  const paused = !!session?.live?.paused;
  document.getElementById('start').disabled = !ready || live;
  document.getElementById('pause').disabled = !ready || !live || paused;
  document.getElementById('resume').disabled = !ready || !live || !paused;
  document.getElementById('stop').disabled = !ready || !live;
  document.getElementById('add').disabled = !ready;
  document.getElementById('export').disabled = !session?.expected_ids?.length;
}

function renderProgress(session) {
  const el = document.getElementById('progress');
  updateControls(session);
  if (!session) {
    el.hidden = true;
    return;
  }
  const p = progressView(session);
  const live = p.live;
  const liveLine = live?.active
    ? `Live: ${live.paused ? 'PAUSED' : 'RUNNING'} · scans ${live.scans || 0}`
    : 'Live: stopped';
  el.hidden = false;
  el.textContent =
    `Captured ${p.captured} / ${p.expected} (missing ${p.missing})\n` +
    `Passes ${p.passes} · Conflicts ${p.conflicts}\n` +
    `${liveLine}\n` +
    `Class D:${p.byClass.D || 0} C:${p.byClass.C || 0} B:${p.byClass.B || 0} A:${p.byClass.A || 0} S:${p.byClass.S || 0} ?:${p.byClass.unknown || 0}`;
}

async function loadOwnershipFile() {
  const file = document.getElementById('file').files[0];
  if (!file) throw new Error('Choose the matching ownership file, then click Load / resume');
  const doc = JSON.parse(await file.text());
  if (
    doc.a9garage_export !== 1
    || typeof doc.exported_at !== 'string'
    || !Array.isArray(doc.cars)
    || doc.cars.some((c) => typeof c.car !== 'string' || typeof c.carId !== 'string' || typeof c.locked !== 'boolean')
  ) throw new Error('Invalid ownership export');
  return doc;
}

async function getSession() {
  const local = requireExtensionStorage();
  const data = await local.get(STORAGE_KEY);
  return data[STORAGE_KEY] || null;
}

async function setSession(session) {
  const local = requireExtensionStorage();
  await local.set({[STORAGE_KEY]: session});
}

function downloadJson(obj, name) {
  const u = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], {type: 'application/json'}));
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

async function activeA9Tab() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab?.id || !tab.url || new URL(tab.url).origin !== 'https://a9garage.pages.dev') {
    throw new Error('Open the A9Garage garage tab first (a9garage.pages.dev)');
  }
  return tab;
}

async function injectCollector(tabId, ownership) {
  await chrome.scripting.executeScript({
    target: {tabId},
    func: (doc) => { globalThis.__garageledgerOwnership = doc; },
    args: [ownership],
  });
  await chrome.scripting.executeScript({
    target: {tabId},
    files: ['page-collector.js'],
  });
}

async function injectLiveRunner(tabId) {
  await chrome.scripting.executeScript({
    target: {tabId},
    files: ['live-runner.js'],
  });
  const [{result}] = await chrome.scripting.executeScript({
    target: {tabId},
    func: () => globalThis.__garageledgerLiveInstall?.(),
  });
  return result;
}

async function stopLiveRunner(tabId) {
  await chrome.scripting.executeScript({
    target: {tabId},
    files: ['live-runner.js'],
  }).catch(() => {});
  await chrome.scripting.executeScript({
    target: {tabId},
    func: () => globalThis.__garageledgerLiveStop?.(),
  }).catch(() => {});
}

async function pingBackground() {
  try {
    const res = await chrome.runtime.sendMessage({type: 'ping'});
    return res;
  } catch (e) {
    return {ok: false, error: e.message};
  }
}

document.getElementById('load').onclick = async () => {
  try {
    requireExtensionStorage();
    const existing = await getSession();
    if (existing?.expected_ids?.length) {
      if (!existing._ownership) {
        const doc = await loadOwnershipFile();
        existing._ownership = doc;
        await setSession(existing);
      }
      renderProgress(existing);
      setStatus(`Session ready — ${existing.expected_unlocked} expected, ${Object.keys(existing.records_by_id).length} already captured. Start Capture or Add visible.`);
      return;
    }
    const doc = await loadOwnershipFile();
    const session = await emptySession(doc);
    session._ownership = doc;
    await setSession(session);
    renderProgress(session);
    setStatus(`Initialization OK — session started for ${session.expected_unlocked} unlocked cars. Capture controls enabled.`);
  } catch (e) {
    updateControls(null);
    setStatus(`Load failed: ${e.message}`);
  }
};

document.getElementById('start').onclick = async () => {
  try {
    requireExtensionStorage();
    const session = await getSession();
    if (!sessionReady(session)) {
      throw new Error('Session not ready — select ownership JSON and click Load / resume first');
    }
    const bg = await pingBackground();
    if (!bg?.ok || !bg.hasStorage) {
      throw new Error(`Service worker storage not ready (${bg?.error || 'no ping'}). Reload the unpacked extension.`);
    }
    const tab = await activeA9Tab();
    session.live = {
      active: true,
      paused: false,
      started_at: new Date().toISOString(),
      stopped_at: null,
      last_scan_at: null,
      scans: session.live?.scans || 0,
    };
    await setSession(session);
    await injectCollector(tab.id, session._ownership);
    const installed = await injectLiveRunner(tab.id);
    if (!installed?.installed && !installed?.already) {
      session.live.active = false;
      await setSession(session);
      throw new Error(`Live runner failed to install: ${JSON.stringify(installed)}`);
    }
    renderProgress(session);
    setStatus('Start Capture OK — live runner active. Scroll the garage; popup may close. Stop when done, then Export.');
  } catch (e) {
    setStatus(`Start Capture failed: ${e.message}`);
    const session = await getSession().catch(() => null);
    renderProgress(session);
  }
};

document.getElementById('pause').onclick = async () => {
  try {
    const res = await chrome.runtime.sendMessage({type: 'set-live', patch: {active: true, paused: true}});
    if (!res?.ok) throw new Error(res?.error || 'pause failed');
    const session = await getSession();
    renderProgress(session);
    setStatus('Paused.');
  } catch (e) {
    setStatus(`Pause failed: ${e.message}`);
  }
};

document.getElementById('resume').onclick = async () => {
  try {
    const session = await getSession();
    if (!sessionReady(session)) throw new Error('Session not ready');
    const tab = await activeA9Tab();
    const res = await chrome.runtime.sendMessage({type: 'set-live', patch: {active: true, paused: false}});
    if (!res?.ok) throw new Error(res?.error || 'resume failed');
    await injectCollector(tab.id, session._ownership);
    await injectLiveRunner(tab.id);
    renderProgress(await getSession());
    setStatus('Resumed.');
  } catch (e) {
    setStatus(`Resume failed: ${e.message}`);
  }
};

document.getElementById('stop').onclick = async () => {
  try {
    const tab = await activeA9Tab().catch(() => null);
    if (tab) await stopLiveRunner(tab.id);
    const res = await chrome.runtime.sendMessage({type: 'set-live', patch: {active: false, paused: false}});
    if (!res?.ok) {
      const session = await getSession();
      if (session) {
        session.live = {...(session.live || {}), active: false, paused: false, stopped_at: new Date().toISOString()};
        await setSession(session);
      }
    }
    renderProgress(await getSession());
    setStatus('Stopped. Export session when ready.');
  } catch (e) {
    setStatus(`Stop failed: ${e.message}`);
  }
};

document.getElementById('add').onclick = async () => {
  try {
    requireExtensionStorage();
    const session = await getSession();
    if (!sessionReady(session)) {
      throw new Error('Session not ready — Load / resume first');
    }
    const tab = await activeA9Tab();
    await injectCollector(tab.id, session._ownership);
    const [{result}] = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: () => globalThis.__garageledgerCollectVisible?.(globalThis.__garageledgerOwnership, 'manual'),
    });
    if (!result) throw new Error('Collector returned no result');
    const {session: next, added, refreshed, conflicted} = mergePass(session, result);
    next._ownership = session._ownership;
    next.live = session.live;
    await setSession(next);
    renderProgress(next);
    setStatus(
      `Pass OK: +${added} new, ${refreshed} unchanged, ${conflicted} conflicts · ` +
      `visible edits ${result.scanned_edit_buttons}, unmatched ${result.unmatched_controls}`,
    );
  } catch (e) {
    setStatus(`Add visible failed: ${e.message}`);
  }
};

document.getElementById('export').onclick = async () => {
  try {
    const session = await getSession();
    if (!session) throw new Error('No session — Load ownership first');
    const payload = exportPayload(session);
    downloadJson(payload, 'garageledger-display-capture.json');
    setStatus(`Exported ${payload.records.length} cars; missing ${payload.missing_car_ids.length} enumerated.`);
  } catch (e) {
    setStatus(`Export failed: ${e.message}`);
  }
};

document.getElementById('reset').onclick = async () => {
  try {
    const tab = await activeA9Tab().catch(() => null);
    if (tab) await stopLiveRunner(tab.id);
    await chrome.runtime.sendMessage({type: 'set-live', patch: {active: false, paused: false}}).catch(() => {});
    requireExtensionStorage();
    await chrome.storage.local.remove(STORAGE_KEY);
    document.getElementById('progress').hidden = true;
    updateControls(null);
    setStatus('Session cleared.');
  } catch (e) {
    setStatus(`Reset failed: ${e.message}`);
  }
};

let poll = null;
function startPoll() {
  if (poll) return;
  poll = setInterval(async () => {
    try {
      const s = await getSession();
      if (s) renderProgress(s);
    } catch {
      /* ignore transient */
    }
  }, 1000);
}

(async function boot() {
  updateControls(null);
  try {
    requireExtensionStorage();
    const bg = await pingBackground();
    const session = await getSession();
    if (session) {
      renderProgress(session);
      setStatus(
        sessionReady(session)
          ? `Existing session loaded (${Object.keys(session.records_by_id).length} captured). Storage OK; background ${bg?.ok ? 'OK' : 'needs reload'}.`
          : 'Session found but ownership missing — choose the ownership file and Load / resume.',
      );
      startPoll();
    } else {
      setStatus(
        `Storage OK${bg?.ok ? '; background OK' : '; background not ready — reload extension'}. Select ownership JSON and click Load / resume before Start Capture.`,
      );
    }
  } catch (e) {
    updateControls(null);
    setStatus(`Initialization failed: ${e.message}`);
  }
})();

['load', 'start', 'resume', 'add'].forEach((id) => {
  document.getElementById(id).addEventListener('click', startPoll);
});

// Exported for harness tests (ignored in extension CSP).
globalThis.__garageledgerPopupTest = {
  requireExtensionStorage,
  sessionReady,
  CAPTURE_BUTTONS,
  STORAGE_KEY,
};
