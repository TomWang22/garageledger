/**
 * Injected into the A9Garage tab (isolated world).
 * DOM-only collector — MUST NOT reference extension storage APIs.
 * Ownership list is provided by the installer via globalThis.__garageledgerOwnership.
 */
(function pageCollector(global) {
  const norm = (s) => s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();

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

  function collectVisibleCards(ownership, mode) {
    if (location.origin !== 'https://a9garage.pages.dev') {
      throw new Error('Open A9Garage first');
    }
    const doc = ownership || global.__garageledgerOwnership;
    if (!doc?.cars) throw new Error('Ownership not available in page collector');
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
      mode: mode || 'manual',
    };
  }

  global.__garageledgerCollectVisible = collectVisibleCards;
})(globalThis);
