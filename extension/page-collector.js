/**
 * Injected into the A9Garage tab (isolated world).
 * DOM-only collector — MUST NOT reference extension storage APIs.
 *
 * Identity matching uses the FULL ownership list (locked + unlocked).
 * LEGO Technic / edition cards must not substring-bind to regular counterparts.
 * Locked matches are reported but not emitted as unlocked capture records.
 *
 * Keep behavior aligned with src/tracker-identity-match.js.
 */
(function pageCollector(global) {
  const norm = (s) => String(s || '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  const STATUS_TOKENS = ['elite', 'expired'];
  const stripStatus = (s) => {
    let n = norm(s);
    for (const token of STATUS_TOKENS) n = n.replace(new RegExp(`\\b${token}\\b`, 'g'), ' ');
    return n.replace(/\s+/g, ' ').trim();
  };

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

  function editionMarkers(text) {
    const tokens = new Set(norm(text).split(' ').filter(Boolean));
    const out = [];
    if (tokens.has('lego')) out.push('lego');
    if (tokens.has('tekken')) out.push('tekken');
    return out;
  }

  function editionOk(cardMarks, carName) {
    const carMarks = editionMarkers(carName);
    const cardLego = cardMarks.includes('lego');
    const carLego = carMarks.includes('lego');
    if (cardLego !== carLego) return false;
    const cardTekken = cardMarks.includes('tekken');
    const carTekken = carMarks.includes('tekken');
    if (cardTekken !== carTekken) return false;
    return true;
  }

  function matchCard(rawText, hrefs, cars) {
    const n = stripStatus(rawText);
    const marks = editionMarkers(rawText);
    const statusPresent = STATUS_TOKENS.filter((t) => norm(rawText).split(' ').includes(t));
    const linkIds = [];
    for (const href of hrefs || []) {
      try {
        const id = new URL(href, 'https://a9garage.pages.dev').pathname.match(/^\/car\/([a-z0-9-]+)\/?$/)?.[1];
        if (id) linkIds.push(id);
      } catch { /* ignore */ }
    }
    const byId = Object.fromEntries((cars || []).map((c) => [c.carId, c]));
    const linked = [...new Set(linkIds)].map((id) => byId[id]).filter(Boolean);
    if (linked.length === 1) {
      return {car: linked[0], method: 'public-car-link', reason: null, candidates: linked.map((c) => c.carId)};
    }
    if (linked.length > 1) {
      return {car: null, method: null, reason: 'multiple_car_links', candidates: linked.map((c) => c.carId)};
    }

    // Strip ELITE/EXPIRED status labels so ownership names match card titles.
    const contained = (cars || []).filter((c) => {
      const cn = stripStatus(c.car);
      return cn && (` ${n} `).includes(` ${cn} `) && editionOk(marks, c.car);
    });
    const lines = String(rawText || '').split(/\n/).map((l) => stripStatus(l));
    const exact = contained.filter((c) => lines.includes(stripStatus(c.car)));
    let pool = exact.length ? exact : contained;
    pool = pool.filter((c) => !pool.some((o) => o !== c && stripStatus(o.car).includes(stripStatus(c.car)) && stripStatus(o.car) !== stripStatus(c.car)));
    if (pool.length === 1) {
      return {car: pool[0], method: 'name-heuristic', reason: null, candidates: contained.map((c) => c.carId)};
    }
    if (pool.length === 0) {
      const naiveRaw = (cars || []).filter((c) => {
        const cn = norm(c.car);
        return cn && (` ${norm(rawText)} `).includes(` ${cn} `);
      });
      const naiveStripped = (cars || []).filter((c) => {
        const cn = stripStatus(c.car);
        return cn && (` ${n} `).includes(` ${cn} `);
      });
      const naive = naiveStripped.length ? naiveStripped : naiveRaw;
      let reason = 'no_name_candidate';
      if (!naiveRaw.length && naiveStripped.length) reason = 'status_token_required_elite_or_expired';
      else if (naive.length) reason = 'edition_or_name_rejected';
      return {
        car: null,
        method: null,
        reason,
        candidates: naive.map((c) => c.carId),
        status_tokens_present: statusPresent,
      };
    }
    return {car: null, method: null, reason: 'multiple_name_candidates', candidates: pool.map((c) => c.carId)};
  }

  function collectVisibleCards(ownership, mode) {
    if (location.origin !== 'https://a9garage.pages.dev') {
      throw new Error('Open A9Garage first');
    }
    const doc = ownership || global.__garageledgerOwnership;
    if (!doc?.cars) throw new Error('Ownership not available in page collector');
    // Full ownership for identity; unlocked expectation is enforced by caller/session.
    const cars = doc.cars;
    const buttons = [...document.querySelectorAll('button,[role=button]')].filter(
      (b) => norm(b.innerText || '') === 'edit' && b.getClientRects().length,
    );
    const records = [];
    const unmatched = [];
    for (const b of buttons) {
      let handled = false;
      for (let el = b.parentElement, i = 0; el && i < 12; el = el.parentElement, i++) {
        const t = el.innerText || '';
        const n = norm(t);
        if (!['top speed', 'acceleration', 'handling', 'nitro'].every((k) => n.includes(k))) continue;
        if (buttons.filter((x) => el.contains(x)).length !== 1) break;
        const hrefs = [...el.querySelectorAll('a[href]')].map((a) => a.href);
        const result = matchCard(t, hrefs, cars);
        const classMatch = t.trim().split(/\n/)[0];
        const base = {
          raw_visible_text: t,
          page_class_guess: /^[DCBAS]$/.test(classMatch) ? classMatch : null,
          captured_at: new Date().toISOString(),
          source_url: location.href,
          requested_page_unit: requestedPageUnit(location.href),
          displayed_speed_unit: displayedSpeedUnit(t),
          resolved_numerical_unit: null,
          candidate_ids: result.candidates || [],
          manufacturer: (t.split(/\n/).map((l) => l.trim()).filter(Boolean)[1]) || null,
          model: (t.split(/\n/).map((l) => l.trim()).filter(Boolean)[2]) || null,
          lock_indicators: [/no\s*key/i.test(t) ? 'NO_KEY' : null].filter(Boolean),
          edition_markers: editionMarkers(t),
        };
        if (result.car && !result.car.locked) {
          records.push({
            ...base,
            carId: result.car.carId,
            match_method: result.method,
          });
        } else {
          unmatched.push({
            ...base,
            rejection_reason: result.car?.locked
              ? (base.lock_indicators.includes('NO_KEY') ? 'key_locked_excluded' : 'ownership_locked_excluded')
              : (result.reason || 'unmatched'),
            matched_locked_id: result.car?.locked ? result.car.carId : null,
            status_tokens_present: result.status_tokens_present
              || STATUS_TOKENS.filter((t) => norm(base.raw_visible_text).split(' ').includes(t)),
          });
        }
        handled = true;
        break;
      }
      if (!handled) {
        unmatched.push({
          raw_visible_text: b.innerText || '',
          rejection_reason: 'edit_control_without_card',
          candidate_ids: [],
          source_url: location.href,
          captured_at: new Date().toISOString(),
        });
      }
    }
    return {
      records,
      unmatched_controls: unmatched.length,
      unmatched_details: unmatched,
      source_url: location.href,
      scanned_edit_buttons: buttons.length,
      mode: mode || 'manual',
    };
  }

  global.__garageledgerCollectVisible = collectVisibleCards;
})(globalThis);
