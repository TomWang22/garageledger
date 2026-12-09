/**
 * Trusted extension context — owns chrome.storage for live capture.
 * Page-injected collectors must never touch chrome.storage; they message here.
 */
const STORAGE_KEY = 'garageledger_capture_session_v1';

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
    mode: pass.mode || 'live',
    added,
    refreshed,
    conflicted,
  });
  return {session: next, added, refreshed, conflicted};
}

async function getSession() {
  if (!chrome?.storage?.local) {
    throw new Error('Extension storage unavailable in service worker — reload the unpacked extension');
  }
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY] || null;
}

async function setSession(session) {
  await chrome.storage.local.set({[STORAGE_KEY]: session});
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (!msg || typeof msg !== 'object') {
        sendResponse({ok: false, error: 'invalid_message'});
        return;
      }
      if (msg.type === 'ping') {
        sendResponse({
          ok: true,
          hasStorage: !!(chrome.storage && chrome.storage.local),
          context: 'service_worker',
        });
        return;
      }
      if (msg.type === 'get-live-state') {
        const session = await getSession();
        sendResponse({ok: true, live: session?.live || {active: false, paused: false}});
        return;
      }
      if (msg.type === 'merge-pass') {
        const session = await getSession();
        if (!session) {
          sendResponse({ok: false, error: 'no_session'});
          return;
        }
        if (!session.live?.active) {
          sendResponse({ok: false, error: 'live_inactive'});
          return;
        }
        if (session.live.paused) {
          sendResponse({ok: true, skipped: 'paused', live: session.live});
          return;
        }
        const {session: next, added, refreshed, conflicted} = mergePass(session, msg.pass || {});
        next._ownership = session._ownership;
        next.live = {
          ...(session.live || {}),
          active: true,
          last_scan_at: new Date().toISOString(),
          scans: (session.live?.scans || 0) + 1,
        };
        await setSession(next);
        sendResponse({
          ok: true,
          added,
          refreshed,
          conflicted,
          captured: Object.keys(next.records_by_id).length,
          expected: next.expected_unlocked,
          conflicts: next.conflicts.length,
          live: next.live,
        });
        return;
      }
      if (msg.type === 'set-live') {
        const session = await getSession();
        if (!session) {
          sendResponse({ok: false, error: 'no_session'});
          return;
        }
        session.live = {
          ...(session.live || {}),
          ...(msg.patch || {}),
          updated_at: new Date().toISOString(),
        };
        if (msg.patch?.active === false) {
          session.live.stopped_at = new Date().toISOString();
        }
        await setSession(session);
        sendResponse({ok: true, live: session.live});
        return;
      }
      sendResponse({ok: false, error: 'unknown_type'});
    } catch (e) {
      sendResponse({ok: false, error: e.message || String(e)});
    }
  })();
  return true;
});
