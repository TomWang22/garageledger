// Slots are destination stars: slot 1 is the unlock, slot 2 is 1→2, etc.
const stars = [1, 2, 3, 4, 5, 6];
const slotPath = star => star === 1 ? 'unlock' : `star${star}`;

function bp(value) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

function unlockSlot(value, keyUnlock) {
  if (value === 'KEY') return 'KEY';
  const cost = bp(value);
  return cost === 0 ? (keyUnlock ? 'KEY' : undefined) : cost;
}

function textObservation(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const totalSuffix = /\(\s*(\d+)\s*\)\s*$/;
  const reportedTotal = bp(text.match(totalSuffix)?.[1]);
  const tokens = text.replace(totalSuffix, '').split('/').map(s => s.trim());
  if (tokens.length > 6) return null;
  return {
    maxStars: tokens.length, reportedTotal,
    slots: tokens.map((token, i) => i === 0 ? unlockSlot(token, false) : bp(token)),
  };
}

function patternObservation(patterns, keyUnlock) {
  if (!patterns || typeof patterns !== 'object') return null;
  const tokens = stars.map(star => patterns[slotPath(star)]);
  return {
    maxStars: tokens.findLastIndex(value => value != null) + 1,
    slots: tokens.map((token, i) => i === 0 ? unlockSlot(token, keyUnlock) : bp(token)),
  };
}

function conflict(path, evidence) {
  return {
    path,
    sources: [...new Set(evidence.map(e => e.source))],
    values: Object.fromEntries(evidence.map(e => [e.field, e.value])),
  };
}

/** Reconcile policy-selected raw envelopes, in the same shape as schedule.raw:
 * {asec: {bp_patterns}, a9: {bp_patterns, bp_string, bp_total}, tracker: {scheduleText, total}}.
 * Supply the catalog's maxStars when available; missing trailing costs cannot imply max.
 * Tracker can disagree with a catalog slot but never supplies a missing cost.
 */
export function reconcileSchedules({asec, a9, tracker, maxStars, keyUnlock = false} = {}) {
  const observations = [];
  const totals = [];
  const raw = {};
  // A separately published lite release and the lite copy joined to details can differ.
  const a9Inputs = a9 ? [['', a9], ...Object.entries(a9.alternates ?? {}).map(([id, fields]) => [`${id}.`, fields])] : [];
  const liteInputs = a9Inputs.map(([, fields]) => textObservation(fields.bp_string));
  const trackerLine = textObservation(tracker?.scheduleText);
  const hasKey = keyUnlock || liteInputs.some(lite => lite?.slots[0] === 'KEY');

  function observe(source, field, observation) {
    if (observation) observations.push({source, field: `${source}.${field}`, ...observation});
  }
  function reportTotal(source, field, value) {
    if (bp(value) !== undefined) totals.push({source, field: `${source}.${field}`, value: bp(value)});
  }

  if (asec?.bp_patterns != null) {
    raw.asec = {bp_patterns: asec.bp_patterns};
    observe('asec', 'bp_patterns', patternObservation(asec.bp_patterns, hasKey));
  }
  if (a9?.bp_patterns != null || a9?.bp_string != null || a9?.bp_total != null) {
    raw.a9 = {...a9};
    for (const [i, [prefix, fields]] of a9Inputs.entries()) {
      observe('a9', `${prefix}bp_string`, liteInputs[i]);
      observe('a9', `${prefix}bp_patterns`, patternObservation(fields.bp_patterns, hasKey));
      reportTotal('a9', `${prefix}bp_string`, liteInputs[i]?.reportedTotal);
      reportTotal('a9', `${prefix}bp_total`, fields.bp_total);
    }
  }
  if (tracker?.scheduleText != null || tracker?.total != null) {
    raw.tracker = {...tracker};
    if (tracker.total == null && trackerLine?.reportedTotal != null) raw.tracker.total = trackerLine.reportedTotal;
    observe('tracker', 'scheduleText', trackerLine);
    reportTotal('tracker', 'scheduleText', trackerLine?.reportedTotal);
    reportTotal('tracker', 'total', tracker.total);
  }

  const catalog = observations.filter(o => o.source !== 'tracker');
  const limit = stars.includes(maxStars) ? maxStars : Math.max(0, ...catalog.map(o => o.maxStars)) || null;
  const transitions = {};
  const conflicts = [];
  let unlock = {kind: 'unknown'};
  let totalBp = limit == null ? null : 0;
  for (const star of stars) {
    if (limit == null) break;
    if (star > limit) {
      transitions[star] = null;
      continue;
    }
    const evidence = observations.filter(o => o.slots[star - 1] !== undefined)
      .map(o => ({source: o.source, field: o.field, value: o.slots[star - 1]}));
    const first = evidence.find(e => e.source !== 'tracker');
    let value = first?.value;
    if (first && evidence.some(e => e.value !== value)) {
      conflicts.push(conflict(slotPath(star), evidence));
      value = undefined;
    }
    if (value === undefined) {
      totalBp = null;
      continue;
    }
    if (star > 1) transitions[star] = value;
    else unlock = value === 'KEY' ? {kind: 'key'} : {kind: 'bp', cost: value};
    if (totalBp !== null && value !== 'KEY') totalBp += value;
  }
  if (totalBp !== null && totals.some(e => e.value !== totalBp)) {
    conflicts.push({...conflict('totalBp', totals), computed: totalBp});
    totalBp = null;
  }
  return {maxStars: limit, unlock, transitions, totalBp, raw, conflicts, provenance: {sources: Object.keys(raw)}};
}

/** Normalize a standalone lite/tracker-format string as a single reference. */
export function parseBpString(text, {maxStars} = {}) {
  return reconcileSchedules({a9: {bp_string: text}, maxStars});
}

/** Normalize a standalone structured reference; zero unlock is not evidence of a free unlock. */
export function scheduleFromPatterns(patterns, {maxStars, keyUnlock = false} = {}) {
  return reconcileSchedules({asec: {bp_patterns: patterns}, maxStars, keyUnlock});
}

/** Complete = catalog evidence on every applicable slot (even disputed); conflictFree
 * counts catalog schedules without applicable slot disputes, including incomplete ones. Unresolved
 * counts both disputed and missing slots, never above-max stars.
 */
export function summarizeScheduleCoverage(schedules) {
  const counts = {cars: 0, sourceAvailability: {asec: 0, a9: 0, tracker: 0}, complete: 0, conflictFree: 0, unresolved: {}};
  for (const schedule of schedules) {
    counts.cars++;
    const sources = schedule?.provenance.sources ?? [];
    for (const source of sources) counts.sourceAvailability[source]++;
    const hasCatalog = sources.includes('asec') || sources.includes('a9');
    const disputes = new Set(schedule?.conflicts.map(c => c.path));
    let conflictFree = hasCatalog;
    let complete = hasCatalog && stars.includes(schedule?.maxStars);
    for (const star of stars.filter(n => n <= schedule?.maxStars)) {
      const path = slotPath(star);
      if (disputes.has(path)) conflictFree = false;
      if (star === 1 ? schedule.unlock.kind === 'unknown' : schedule.transitions[star] == null) {
        counts.unresolved[path] = (counts.unresolved[path] ?? 0) + 1;
        if (!disputes.has(path)) complete = false;
      }
    }
    if (complete) counts.complete++;
    if (conflictFree) counts.conflictFree++;
  }
  return counts;
}
