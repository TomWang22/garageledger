/**
 * Injected isolated-world live runner.
 * Reads visible DOM; persists only via chrome.runtime.sendMessage → service worker.
 * MUST NOT call extension storage APIs from this file (untrusted / undefined in some page contexts).
 */
(function liveRunner(global) {
  const LIVE_FLAG = '__garageledger_live_capture_v1';

  function teardown() {
    const live = global[LIVE_FLAG];
    if (!live) return;
    if (live.observer) live.observer.disconnect();
    if (live.onScroll) window.removeEventListener('scroll', live.onScroll, true);
    if (live.timer) clearInterval(live.timer);
    delete global[LIVE_FLAG];
  }

  async function tick() {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      teardown();
      return {ok: false, error: 'runtime_messaging_unavailable'};
    }
    let state;
    try {
      state = await chrome.runtime.sendMessage({type: 'get-live-state'});
    } catch (e) {
      teardown();
      return {ok: false, error: e.message || 'get-live-state_failed'};
    }
    if (!state?.ok || !state.live?.active) {
      teardown();
      return {ok: false, error: state?.error || 'live_inactive'};
    }
    if (state.live.paused) return {ok: true, skipped: 'paused'};

    const collect = global.__garageledgerCollectVisible;
    if (typeof collect !== 'function') {
      return {ok: false, error: 'collector_missing'};
    }
    const pass = collect(global.__garageledgerOwnership, 'live');
    if (!pass.records?.length) {
      await chrome.runtime.sendMessage({
        type: 'merge-pass',
        pass: {...pass, records: []},
      }).catch(() => {});
      return {ok: true, empty: true};
    }
    return chrome.runtime.sendMessage({type: 'merge-pass', pass});
  }

  function install() {
    if (global[LIVE_FLAG]?.active) {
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
    global[LIVE_FLAG] = {active: true, observer, onScroll, timer};
    tick().catch(() => {});
    return {installed: true};
  }

  function stop() {
    teardown();
    return {stopped: true};
  }

  global.__garageledgerLiveInstall = install;
  global.__garageledgerLiveStop = stop;
  global.__garageledgerLiveTick = tick;
})(globalThis);
