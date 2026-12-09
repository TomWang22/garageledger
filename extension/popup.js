const STORAGE_KEY = 'garageledger_capture_session_v1';

function norm(s) {
  return s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
}

function classOfCar(car) {
  // Ownership export may omit class; leave unknown for progress buckets filled from page text later.
  return car.class || car.carClass || 'unknown';
}

/** Injected into the A9Garage tab — visible Edit buttons only (viewport / non-virtualized nodes). */
function collectVisible(doc) {
  const norm = (s) => s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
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
  };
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
  };
}

function mergePass(session, pass) {
  const next = structuredClone(session);
  next.updated_at = new Date().toISOString();
  let added = 0;
  let refreshed = 0;
  let conflicted = 0;
  for (const rec of pass.records) {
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
    // Keep latest visible text but preserve prior under conflicts
    next.records_by_id[rec.carId] = {...rec, prior_conflict: true};
  }
  next.passes.push({
    at: new Date().toISOString(),
    source_url: pass.source_url,
    scanned_edit_buttons: pass.scanned_edit_buttons,
    unmatched_controls: pass.unmatched_controls,
    batch_records: pass.records.length,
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
  };
}

function renderProgress(session) {
  const el = document.getElementById('progress');
  if (!session) {
    el.hidden = true;
    return;
  }
  const p = progressView(session);
  el.hidden = false;
  el.textContent =
    `Captured ${p.captured} / ${p.expected} (missing ${p.missing})\n` +
    `Passes ${p.passes} · Conflicts ${p.conflicts}\n` +
    `Class D:${p.byClass.D||0} C:${p.byClass.C||0} B:${p.byClass.B||0} A:${p.byClass.A||0} S:${p.byClass.S||0} ?:${p.byClass.unknown||0}`;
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

document.getElementById('load').onclick = async () => {
  const status = document.getElementById('status');
  try {
    const existing = await getSession();
    if (existing?.expected_ids?.length) {
      renderProgress(existing);
      status.textContent = `Resumed session (${existing.expected_unlocked} expected). Scroll and Add visible.`;
      return;
    }
    const doc = await loadOwnershipFile();
    const session = emptySession(doc);
    session._ownership = doc; // kept in extension storage only; not exported as credentials
    await setSession(session);
    renderProgress(session);
    status.textContent = `Session started for ${session.expected_unlocked} unlocked cars.`;
  } catch (e) {
    status.textContent = e.message;
  }
};

document.getElementById('add').onclick = async () => {
  const status = document.getElementById('status');
  try {
    let session = await getSession();
    if (!session) {
      const doc = await loadOwnershipFile();
      session = emptySession(doc);
      session._ownership = doc;
    }
    if (!session._ownership) {
      const doc = await loadOwnershipFile();
      session._ownership = doc;
    }
    const tab = await activeA9Tab();
    const [{result}] = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: collectVisible,
      args: [session._ownership],
    });
    const {session: next, added, refreshed, conflicted} = mergePass(session, result);
    next._ownership = session._ownership;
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
    status.textContent = `Exported ${payload.records.length} cars; missing ${payload.missing_car_ids.length}.`;
  } catch (e) {
    status.textContent = e.message;
  }
};

document.getElementById('reset').onclick = async () => {
  const status = document.getElementById('status');
  await chrome.storage.local.remove(STORAGE_KEY);
  document.getElementById('progress').hidden = true;
  status.textContent = 'Session cleared.';
};

// Show resume state when popup opens
getSession().then((s) => {
  if (s) {
    renderProgress(s);
    document.getElementById('status').textContent = 'Existing session loaded — scroll and Add visible, or Export.';
  }
});
