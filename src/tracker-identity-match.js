/**
 * Edition-aware A9Garage card → ownership identity matching.
 *
 * Match against the full ownership set (locked + unlocked). Prefer /car/{id} links.
 * Never bind LEGO Technic (or other edition) cards to the regular counterpart via
 * substring similarity alone. Locked matches are excluded from unlocked capture targets.
 */

export function normName(s) {
  return String(s || '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
}

/** Site status labels inserted into card titles; not ownership-name editions. */
export const CARD_STATUS_TOKENS = ['elite', 'expired'];

/**
 * Remove A9Garage card status words (ELITE / EXPIRED) so ownership names like
 * "Lotus E-R9" match visible text "Lotus ELITE E-R9".
 */
export function stripStatusTokens(s) {
  let n = normName(s);
  for (const token of CARD_STATUS_TOKENS) {
    n = n.replace(new RegExp(`\\b${token}\\b`, 'g'), ' ');
  }
  return n.replace(/\s+/g, ' ').trim();
}

const EDITION_MARKERS = [
  {id: 'lego_technic', tokens: ['lego', 'technic']},
  {id: 'tekken', tokens: ['tekken']},
  {id: 'asphalt_edition', tokens: ['asphalt', 'edition']},
  {id: 'time_attack', tokens: ['time', 'attack']},
  {id: 'pur_sport', tokens: ['pur', 'sport']},
  {id: 'super_sport', tokens: ['super', 'sport']},
  {id: 'edizione', tokens: ['edizione']},
  {id: 'amr_pro', tokens: ['amr', 'pro']},
  {id: 'clubsport', tokens: ['clubsport']},
  {id: 'black_series', tokens: ['black', 'series']},
];

export function detectEditionMarkers(text) {
  const n = normName(text);
  const tokens = new Set(n.split(' ').filter(Boolean));
  const present = [];
  for (const m of EDITION_MARKERS) {
    if (m.tokens.every((t) => tokens.has(t) || n.includes(m.tokens.join(' ')))) {
      // require all tokens present as words
      if (m.tokens.every((t) => tokens.has(t))) present.push(m.id);
    }
  }
  // LEGO alone is enough to mark lego edition cards
  if (tokens.has('lego') && !present.includes('lego_technic')) present.push('lego_technic');
  return present;
}

export function parseCardIdentityHints(rawText) {
  const lines = String(rawText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const classLine = /^[DCBAS]$/.test(lines[0] || '') ? lines[0] : null;
  const brand = classLine ? (lines[1] || null) : (lines[0] || null);
  const model = classLine ? (lines[2] || null) : (lines[1] || null);
  const text = String(rawText || '');
  const lockIndicators = [];
  if (/no\s*key/i.test(text)) lockIndicators.push('NO_KEY');
  if (/\blocked\b/i.test(text)) lockIndicators.push('LOCKED');
  return {
    class: classLine,
    manufacturer: brand,
    model,
    edition_markers: detectEditionMarkers(text),
    lock_indicators: lockIndicators,
    raw_visible_text: text,
  };
}

export function extractCarLinkIds(hrefs = []) {
  const ids = [];
  for (const href of hrefs) {
    try {
      const id = new URL(href, 'https://a9garage.pages.dev').pathname.match(/^\/car\/([a-z0-9-]+)\/?$/)?.[1];
      if (id) ids.push(id);
    } catch {
      /* ignore */
    }
  }
  return [...new Set(ids)];
}

function editionCompatible(cardMarkers, carName) {
  const carMarkers = detectEditionMarkers(carName);
  // LEGO exclusivity: card LEGO ↔ car LEGO
  const cardLego = cardMarkers.includes('lego_technic');
  const carLego = carMarkers.includes('lego_technic');
  if (cardLego !== carLego) return false;
  // If card has tekken, car must have tekken; if car has tekken, card must have tekken
  const cardTekken = cardMarkers.includes('tekken');
  const carTekken = carMarkers.includes('tekken');
  if (cardTekken !== carTekken) return false;
  return true;
}

/**
 * @param {object} args
 * @param {string} args.rawText
 * @param {string[]} [args.hrefs]
 * @param {Array<{carId:string,car:string,locked:boolean}>} args.cars full ownership (locked+unlocked)
 */
export function matchOwnershipCard({rawText, hrefs = [], cars}) {
  const hints = parseCardIdentityHints(rawText);
  const n = stripStatusTokens(rawText);
  const linkIds = extractCarLinkIds(hrefs);
  const byId = Object.fromEntries((cars || []).map((c) => [c.carId, c]));

  if (linkIds.length) {
    const linked = linkIds.map((id) => byId[id]).filter(Boolean);
    if (linked.length === 1) {
      const c = linked[0];
      return finalize(c, hints, linkIds.length ? 'public-car-link' : 'name-heuristic', []);
    }
    if (linked.length > 1) {
      return {
        status: 'ambiguous',
        reason: 'multiple_car_links',
        hints,
        candidate_ids: linked.map((c) => c.carId),
        match: null,
      };
    }
  }

  // Name candidates from FULL ownership with edition exclusivity.
  // Compare after stripping ELITE/EXPIRED status tokens from card text.
  const contained = (cars || []).filter((c) => {
    const cn = stripStatusTokens(c.car);
    if (!cn) return false;
    if (!(` ${n} `).includes(` ${cn} `)) return false;
    return editionCompatible(hints.edition_markers, c.car);
  });

  // Prefer exact line equality with car name (status-stripped)
  const lines = String(rawText || '').split(/\r?\n/).map((l) => stripStatusTokens(l));
  const exact = contained.filter((c) => lines.includes(stripStatusTokens(c.car)));
  let pool = exact.length ? exact : contained;

  // Longest-name wins among remaining
  pool = pool.filter((c) => !pool.some((o) => o !== c && stripStatusTokens(o.car).includes(stripStatusTokens(c.car)) && stripStatusTokens(o.car) !== stripStatusTokens(c.car)));

  if (pool.length === 1) {
    return finalize(pool[0], hints, 'name-heuristic', contained.map((c) => c.carId));
  }
  if (pool.length === 0) {
    // Diagnose: would substring have matched without edition rules / status strip?
    const naiveRaw = (cars || []).filter((c) => {
      const cn = normName(c.car);
      return cn && (` ${normName(rawText)} `).includes(` ${cn} `);
    });
    const naiveStripped = (cars || []).filter((c) => {
      const cn = stripStatusTokens(c.car);
      return cn && (` ${n} `).includes(` ${cn} `);
    });
    const naive = naiveStripped.length ? naiveStripped : naiveRaw;
    const naiveLongest = naive.filter((c) => !naive.some((o) => o !== c && stripStatusTokens(o.car).includes(stripStatusTokens(c.car)) && stripStatusTokens(o.car) !== stripStatusTokens(c.car)));
    let reason = 'no_name_candidate';
    if (!naiveRaw.length && naiveStripped.length) reason = 'status_token_required_elite_or_expired';
    else if (naiveLongest.length === 1 && !editionCompatible(hints.edition_markers, naiveLongest[0].car)) reason = 'edition_mismatch_rejected';
    else if (naive.length) reason = 'ambiguous_or_filtered_name_candidates';
    return {
      status: 'unmatched',
      reason,
      hints: {
        ...hints,
        status_tokens_present: CARD_STATUS_TOKENS.filter((t) => normName(rawText).split(' ').includes(t)),
      },
      candidate_ids: naive.map((c) => c.carId),
      match: null,
    };
  }
  return {
    status: 'ambiguous',
    reason: 'multiple_name_candidates',
    hints,
    candidate_ids: pool.map((c) => c.carId),
    match: null,
  };
}

function finalize(car, hints, method, candidateIds) {
  if (car.locked) {
    return {
      status: 'locked_excluded',
      reason: hints.lock_indicators.includes('NO_KEY') ? 'key_locked_no_key_label' : 'ownership_locked',
      hints,
      candidate_ids: candidateIds.length ? candidateIds : [car.carId],
      match: {
        carId: car.carId,
        car: car.car,
        locked: true,
        match_method: method,
        capture_eligible: false,
      },
    };
  }
  return {
    status: 'matched',
    reason: null,
    hints,
    candidate_ids: candidateIds.length ? candidateIds : [car.carId],
    match: {
      carId: car.carId,
      car: car.car,
      locked: false,
      match_method: method,
      capture_eligible: true,
    },
  };
}

/**
 * Recover unlocked observations wrongly overwritten by locked edition cards,
 * using conflict history (previous vs next raw text).
 */
export function recoverFromConflictHistory(conflicts = [], cars = []) {
  const recovered = [];
  const byId = {};
  for (const ev of conflicts) {
    const id = ev.carId;
    if (!byId[id]) byId[id] = [];
    byId[id].push(ev);
  }
  for (const [carId, events] of Object.entries(byId)) {
    const texts = new Map();
    for (const ev of events) {
      for (const side of [ev.previous, ev.next]) {
        if (!side?.raw_visible_text) continue;
        const key = side.raw_visible_text;
        if (!texts.has(key)) texts.set(key, {count: 0, record: side});
        texts.get(key).count++;
      }
    }
    const variants = [...texts.values()].map((v) => {
      const rematch = matchOwnershipCard({rawText: v.record.raw_visible_text, cars});
      return {...v, rematch};
    });
    const eligible = variants.filter((v) => v.rematch.status === 'matched' && v.rematch.match.carId === carId);
    const lockedIntrusions = variants.filter((v) =>
      v.rematch.status === 'locked_excluded'
      || (v.rematch.match && v.rematch.match.carId !== carId)
      || v.rematch.hints?.edition_markers?.includes('lego_technic'));
    if (eligible.length && lockedIntrusions.length) {
      // Prefer the eligible variant whose rematch is the unlocked target id
      const best = eligible.sort((a, b) => b.count - a.count)[0];
      recovered.push({
        carId,
        recovered_from_conflicts: events.length,
        distinct_texts: variants.length,
        occurrence_count: best.count,
        record: {
          ...best.record,
          carId,
          match_method: best.rematch.match.match_method,
          prior_conflict: true,
          recovered_from_conflict_history: true,
        },
        rejected_intrusions: lockedIntrusions.map((v) => ({
          count: v.count,
          matched_as: v.rematch.match?.carId || null,
          status: v.rematch.status,
          reason: v.rematch.reason,
          edition_markers: v.rematch.hints?.edition_markers,
        })),
      });
    }
  }
  return recovered;
}

export function dedupeConflictPairs(conflicts = []) {
  const map = new Map();
  for (const ev of conflicts) {
    const prev = ev.previous?.raw_visible_text || '';
    const next = ev.next?.raw_visible_text || '';
    const key = `${ev.carId}::${prev}::${next}`;
    if (!map.has(key)) {
      map.set(key, {
        carId: ev.carId,
        previous_text: prev,
        next_text: next,
        occurrences: 0,
        first_flagged_at: ev.flagged_at || null,
        last_flagged_at: ev.flagged_at || null,
      });
    }
    const row = map.get(key);
    row.occurrences++;
    row.last_flagged_at = ev.flagged_at || row.last_flagged_at;
  }
  return [...map.values()].sort((a, b) => b.occurrences - a.occurrences);
}
