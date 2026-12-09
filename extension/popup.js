const STORAGE_KEY = 'garageledger_capture_session_v1';
const LIVE_FLAG = '__garageledger_live_capture_v1';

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

/** Injected into the A9Garage tab — visible Edit buttons only (viewport / laid-out nodes). */
function collectVisible(doc) {
  const norm = (s) => s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  const requestedPageUnit = (url) => {
    try {
      const q = new URL(url).searchParams.get('unit');
      if (!q) return null;
      const u = String(q).trim().toLowerCase().replace('kmh', 'km/h');
      return u === 'mph' || u === 'km/h' ? u : null;
    } catch {
      return null;
    }
  };
  const displayedSpeedUnit = (text) => {
    const m = String(text || '').match(/TOP\s*SPEED\s*\((MPH|KM\/H)\)/i);
    if (!m) return null;
    return m[1].toUpperCase() === 'MPH' ? 'mph' : 'km/h';
  };
  if (location.origin !== 'https://a9garage.pages.dev') throw new Error('Open A9Garage first');
  const buttons = [...document.querySelectorAll('button,[role=button]')].filter(
    (b) => norm(b.innerText || '') === 'edit' && b.getClientRects().length,
  );
  const records = [];
  let unmatched = 0;
  for (const b of buttons) {
    let matched = false;
    for (let el = b.parentElement, i = 0; el && i < 12; el = el.parentElement, i++) {
      const t = el.innerText || '';
      const n = norm(t);
      if (!['top speed', 'acceleration', 'handling', 'nitro'].every((k) => n.includes(k))) continue;
      if (buttons.filter((x) => el.contains(x)).length !== 1) break;
      const ids = [...el.querySelectorAll('a[href]')]
        .map((a) => {
          try {
            return new URL(a.href).pathname.match(/^\/car\/([a-z0-9-]+)\/?$/)?.[1];
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      const linked = doc.cars.filter((c) => !c.locked && ids.includes(c.carId));
      const names = doc.cars.filter((c) => !c.locked && (` ${n} `).includes(` ${norm(c.car)} `));
      const longest = names.filter((c) => !names.some((o) => o !== c && (` ${norm(o.car)} `).includes(` ${norm(c.car)} `)));
      const candidates = linked.length ? linked : longest;
      if (candidates.length !== 1) continue;
      const classMatch = t.trim().split(/\n/)[0];
      records.push({
        carId: candidates[0].carId,
        raw_visible_text: t,
        match_method: linked.length ? 'public-car-link' : 'name-heuristic',
        page_class_guess: /^[DCBAS]$/.test(classMatch) ? classMatch : null,
        captured_at: new Date().toISOString(),
        source_url: location.href,
        requested_page_unit: requestedPageUnit(location.href),
        displayed_speed_unit: displayedSpeedUnit(t),
        resolved_numerical_unit: null,
      });
      matched = true;
      break;
    }
    if (!matched) unmatched++;
  }
  return {
    records,
    unmatched_controls: unmatched,
    source_url: location.href,
    scanned_edit_buttons: buttons.length,
    mode: 'manual',
  };
}

/**
 * Long-running isolated-world installer. Survives popup close.
 * Uses chrome.storage only; reads visible DOM; no network/cookie access.
 */
function installLiveCapture(ownership) {
  const STORAGE_KEY = 'garageledger_capture_session_v1';
  const LIVE_FLAG = '__garageledger_live_capture_v1';
  const norm = (s) => s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  const requestedPageUnit = (url) => {
    try {
      const q = new URL(url).searchParams.get('unit');
      if (!q) return null;
      const u = String(q).trim().toLowerCase().replace('kmh', 'km/h');
      return u === 'mph' || u === 'km/h' ? u : null;
    } catch {
      return null;
    }
  };
  const displayedSpeedUnit = (text) => {
    const m = String(text || '').match(/TOP\s*SPEED\s*\((MPH|KM\/H)\)/i);
    if (!m) return null;
    return m[1].toUpperCase() === 'MPH' ? 'mph' : 'km/h';
  };

  function scanOnce() {
    if (location.origin !== 'https://a9garage.pages.dev') return {records: [], unmatched_controls: 0, scanned_edit_buttons: 0, source_url: location.href};
    const buttons = [...document.querySelectorAll('button,[role=button]')].filter(
      (b) => norm(b.innerText || '') === 'edit' && b.getClientRects().length,
    );
    const records = [];
    let unmatched = 0;
    for (const b of buttons) {
      let matched = false;
      for (let el = b.parentElement, i = 0; el && i < 12; el = el.parentElement, i++) {
        const t = el.innerText || '';
        const n = norm(t);
        if (!['top speed', 'acceleration', 'handling', 'nitro'].every((k) => n.includes(k))) continue;
        if (buttons.filter((x) => el.contains(x)).length !== 1) break;
        const ids = [...el.querySelectorAll('a[href]')]
          .map((a) => {
            try {
              return new URL(a.href).pathname.match(/^\/car\/([a-z0-9-]+)\/?$/)?.[1];
            } catch {
              return null;
            }
          })
          .filter(Boolean);
        const linked = ownership.cars.filter((c) => !c.locked && ids.includes(c.carId));
        const names = ownership.cars.filter((c) => !c.locked && (` ${n} `).includes(` ${norm(c.car)} `));
        const longest = names.filter((c) => !names.some((o) => o !== c && (` ${norm(o.car)} `).includes(` ${norm(c.car)} `)));
        const candidates = linked.length ? linked : longest;
        if (candidates.length !== 1) continue;
        const classMatch = t.trim().split(/\n/)[0];
        records.push({
          carId: candidates[0].carId,
          raw_visible_text: t,
          match_method: linked.length ? 'public-car-link' : 'name-heuristic',
          page_class_guess: /^[DCBAS]$/.test(classMatch) ? classMatch : null,
          captured_at: new Date().toISOString(),
          source_url: location.href,
          requested_page_unit: requestedPageUnit(location.href),
          displayed_speed_unit: displayedSpeedUnit(t),
          resolved_numerical_unit: null,
        });
        matched = true;
        break;
      }
      if (!matched) unmatched++;
    }
    return {records, unmatched_controls: unmatched, scanned_edit_buttons: buttons.length, source_url: location.href, mode: 'live'};
  }

  function mergePass(session, pass) {
    const next = structuredClone(session);
    next.updated_at = new Date().toISOString();
    let added = 0;
    let refreshed = 0;
    let conflicted = 0;
    for (const rec of pass.records || []) {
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
      next.conflicts.push({carId: rec.carId, previous: prev, next: rec, flagged_at: new Date().toISOString()});
      next.records_by_id[rec.carId] = {...rec, prior_conflict: true};
    }
    next.passes.push({
      at: new Date().toISOString(),
      source_url: pass.source_url,
      scanned_edit_buttons: pass.scanned_edit_buttons,
      unmatched_controls: pass.unmatched_controls,
      batch_records: (pass.records || []).length,
      mode: pass.mode || 'live',
      added,
      refreshed,
      conflicted,
    });
    return {session: next, added, refreshed, conflicted};
  }

  async function tick() {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const session = data[STORAGE_KEY];
    if (!session?.live?.active) {
      teardown();
      return;
    }
    if (session.live.paused) return;
    const pass = scanOnce();
    // Skip empty no-op scans that add nothing new
    if (!pass.records.length) {
      session.live.last_scan_at = new Date().toISOString();
      session.live.scans = (session.live.scans || 0) + 1;
      await chrome.storage.local.set({[STORAGE_KEY]: session});
      return;
    }
    const {session: next} = mergePass(session, pass);
    next._ownership = session._ownership || ownership;
    next.live = {
      ...(session.live || {}),
      active: true,
      last_scan_at: new Date().toISOString(),
      scans: (session.live?.scans || 0) + 1,
    };
    await chrome.storage.local.set({[STORAGE_KEY]: next});
  }

  function teardown() {
    const live = window[LIVE_FLAG];
    if (!live) return;
    if (live.observer) live.observer.disconnect();
    if (live.onScroll) window.removeEventListener('scroll', live.onScroll, true);
    if (live.timer) clearInterval(live.timer);
    delete window[LIVE_FLAG];
  }

  if (window[LIVE_FLAG]?.active) {
    window[LIVE_FLAG].active = true;
    return {already: true};
  }
  teardown();
  let debounce = null;
  const onScroll = () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { tick().catch(() => {}); }, 250);
  };
  const observer = new MutationObserver(() => {
    clearTimeout(debounce);
    debounce = setTimeout(() => { tick().catch(() => {}); }, 300);
  });
  observer.observe(document.body, {childList: true, subtree: true});
  window.addEventListener('scroll', onScroll, true);
  const timer = setInterval(() => { tick().catch(() => {}); }, 1500);
  window[LIVE_FLAG] = {active: true, observer, onScroll, timer};
  tick().catch(() => {});
  return {installed: true};
}

/** Injected with args: [patch]. Closures are not serialized by executeScript. */
async function applyLiveFlags(patch) {
  const STORAGE_KEY = 'garageledger_capture_session_v1';
  const LIVE_FLAG = '__garageledger_live_capture_v1';
  const data = await chrome.storage.local.get(STORAGE_KEY);
  const session = data[STORAGE_KEY];
  if (!session) return {ok: false, reason: 'no_session'};
  session.live = {...(session.live || {}), ...patch, updated_at: new Date().toISOString()};
  if (patch.active === false) {
    const live = window[LIVE_FLAG];
    if (live) {
      if (live.observer) live.observer.disconnect();
      if (live.onScroll) window.removeEventListener('scroll', live.onScroll, true);
      if (live.timer) clearInterval(live.timer);
      delete window[LIVE_FLAG];
    }
    session.live.stopped_at = new Date().toISOString();
  }
  await chrome.storage.local.set({[STORAGE_KEY]: session});
  return {ok: true, live: session.live};
}

function emptySession(doc) {
  const unlocked = doc.cars.filter((c) => !c.locked);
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

function mergePass(session, pass) {
  const next = structuredClone(session);
  next.updated_at = new Date().toISOString();
  let added = 0;
  let refreshed = 0;
  let conflicted = 0;
  for (const rec of pass.records) {
    const enriched = {
      ...rec,
      requested_page_unit: rec.requested_page_unit ?? requestedPageUnit(rec.source_url),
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
    batch_records: pass.records.length,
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

function renderProgress(session) {
  const el = document.getElementById('progress');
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
  if (!file) throw new Error('Choose the matching ownership file');
  const doc = JSON.parse(await file.text());
  if (
    doc.a9garage_export !== 1
    || typeof doc.exported_at !== 'string'
    || !Array.isArray(doc.cars)
    || doc.cars.some((c) => typeof c.car !== 'string' || typeof c.carId !== 'string' || typeof c.locked !== 'boolean')
  ) throw new Error('Invalid export');
  return doc;
}

async function getSession() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY] || null;
}

async function setSession(session) {
  await chrome.storage.local.set({[STORAGE_KEY]: session});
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
    throw new Error('Open A9Garage garage tab first');
  }
  return tab;
}

async function ensureSession() {
  let session = await getSession();
  if (!session) {
    const doc = await loadOwnershipFile();
    session = emptySession(doc);
    session._ownership = doc;
    await setSession(session);
  }
  if (!session._ownership) {
    const doc = await loadOwnershipFile();
    session._ownership = doc;
    await setSession(session);
  }
  return session;
}

document.getElementById('load').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const existing = await getSession();
    if (existing?.expected_ids?.length) {
      renderProgress(existing);
      status.textContent = `Resumed session (${existing.expected_unlocked} expected). Start Capture or Add visible.`;
      return;
    }
    const doc = await loadOwnershipFile();
    const session = emptySession(doc);
    session._ownership = doc;
    await setSession(session);
    renderProgress(session);
    status.textContent = `Session started for ${session.expected_unlocked} unlocked cars.`;
  } catch (e) {
    status.textContent = e.message;
  }
};

document.getElementById('start').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const session = await ensureSession();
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
    await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: installLiveCapture,
      args: [session._ownership],
    });
    renderProgress(session);
    status.textContent = 'Live capture running — scroll the garage; popup may close. Stop when done, then Export.';
  } catch (e) {
    status.textContent = e.message;
  }
};

document.getElementById('pause').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const tab = await activeA9Tab();
    const [{result}] = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: applyLiveFlags,
      args: [{active: true, paused: true}],
    });
    const session = await getSession();
    renderProgress(session);
    status.textContent = result?.ok ? 'Paused.' : (result?.reason || 'Pause failed');
  } catch (e) {
    status.textContent = e.message;
  }
};

document.getElementById('resume').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const session = await ensureSession();
    const tab = await activeA9Tab();
    session.live = {...(session.live || {}), active: true, paused: false};
    await setSession(session);
    await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: installLiveCapture,
      args: [session._ownership],
    });
    await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: applyLiveFlags,
      args: [{active: true, paused: false}],
    });
    renderProgress(session);
    status.textContent = 'Resumed.';
  } catch (e) {
    status.textContent = e.message;
  }
};

document.getElementById('stop').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const tab = await activeA9Tab();
    await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: applyLiveFlags,
      args: [{active: false, paused: false}],
    });
    const session = await getSession();
    renderProgress(session);
    status.textContent = 'Stopped. Export session when ready.';
  } catch (e) {
    // Still mark stopped in storage if tab missing
    const session = await getSession();
    if (session) {
      session.live = {...(session.live || {}), active: false, paused: false, stopped_at: new Date().toISOString()};
      await setSession(session);
      renderProgress(session);
    }
    status.textContent = e.message;
  }
};

document.getElementById('add').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const session = await ensureSession();
    const tab = await activeA9Tab();
    const [{result}] = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: collectVisible,
      args: [session._ownership],
    });
    const {session: next, added, refreshed, conflicted} = mergePass(session, result);
    next._ownership = session._ownership;
    next.live = session.live;
    await setSession(next);
    renderProgress(next);
    status.textContent =
      `Pass: +${added} new, ${refreshed} unchanged, ${conflicted} conflicts · ` +
      `visible edits scanned ${result.scanned_edit_buttons}, unmatched ${result.unmatched_controls}`;
  } catch (e) {
    status.textContent = e.message;
  }
};

document.getElementById('export').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const session = await getSession();
    if (!session) throw new Error('No session — Load ownership first');
    const payload = exportPayload(session);
    downloadJson(payload, 'garageledger-display-capture.json');
    status.textContent = `Exported ${payload.records.length} cars; missing ${payload.missing_car_ids.length} enumerated.`;
  } catch (e) {
    status.textContent = e.message;
  }
};

document.getElementById('reset').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const tab = await activeA9Tab().catch(() => null);
    if (tab) {
      await chrome.scripting.executeScript({
        target: {tabId: tab.id},
        func: applyLiveFlags,
        args: [{active: false, paused: false}],
      }).catch(() => {});
    }
  } catch { /* ignore */ }
  await chrome.storage.local.remove(STORAGE_KEY);
  document.getElementById('progress').hidden = true;
  status.textContent = 'Session cleared.';
};

let poll = null;
function startPoll() {
  if (poll) return;
  poll = setInterval(async () => {
    const s = await getSession();
    if (s) renderProgress(s);
  }, 1000);
}

getSession().then((s) => {
  if (s) {
    renderProgress(s);
    document.getElementById('status').textContent = 'Existing session loaded — Start Capture, scroll, then Export.';
    startPoll();
  }
});

['start', 'resume', 'add', 'load'].forEach((id) => {
  document.getElementById(id).addEventListener('click', startPoll);
});
