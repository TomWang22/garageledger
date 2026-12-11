import {parseBpString, reconcileSchedules, scheduleFromPatterns} from './blueprint-schedule.js';
import {buildCatalogViews} from './catalog-policy.js';
import {parseTrackerCardText} from './tracker-display-parse.js';

// Only select BP inputs. Neither schedule refresh nor its compatibility check needs the
// potentially large cost and performance datasets in a private normalized release.
function blueprintDoc(doc, providers) {
  if (!doc) return null;
  if (!providers.includes(doc.provider) || !doc.version || !Array.isArray(doc.cars)) {
    throw new Error(`Expected versioned provider document: ${providers.join(' or ')}`);
  }
  return {
    provider: doc.provider, version: doc.version,
    cars: doc.cars.map(({car_id, max_stars, blueprint_schedule, raw_provider, raw_lite}) => ({
      car_id, max_stars, blueprint_schedule, raw_lite,
      raw_provider: {bp_patterns: raw_provider?.bp_patterns},
    })),
  };
}

// Compare each observation separately: agreement elsewhere must not mask a lost slot.
function* evidencePaths(fields, prefix, keyUnlock) {
  for (const [field, value] of Object.entries(fields ?? {})) {
    if (value == null) continue;
    const path = `${prefix}.${field}`;
    yield path;
    if (field === 'alternates') {
      for (const [release, alternate] of Object.entries(value)) {
        yield* evidencePaths(alternate, `${path}.${release}`, keyUnlock);
      }
      continue;
    }
    let observation;
    if (field === 'bp_string') observation = parseBpString(value);
    else if (field === 'bp_patterns') observation = scheduleFromPatterns(value, {keyUnlock});
    else continue;
    if (observation.unlock.kind !== 'unknown') yield `${path}.unlock`;
    for (const [star, cost] of Object.entries(observation.transitions)) {
      if (cost != null) yield `${path}.star${star}`;
    }
  }
}

function* catalogEvidencePaths(raw) {
  // A zero in a pattern counts as KEY only when a catalog text observation says so.
  const a9Inputs = [raw.a9, ...Object.values(raw.a9?.alternates ?? {})];
  const keyUnlock = a9Inputs.some(input => input?.bp_string && parseBpString(input.bp_string).unlock.kind === 'key');
  yield* evidencePaths(raw.asec, 'asec', keyUnlock);
  yield* evidencePaths(raw.a9, 'a9', keyUnlock);
}

/**
 * Overlay BP evidence on existing references only. The new release IDs belong to the
 * schedule, NOT the reference's cost/performance release or the car's candidates.
 * The default catalog is the strict view; tracker captures never enter a provider-only view.
 */
export function refreshCatalogBlueprints(state, {asecDoc, a9Doc}) {
  if (state?.schema !== 'garageledger-1' || !state.catalog || !Array.isArray(state.cars)) {
    throw new Error('Expected a saved GarageLedger workspace');
  }
  const views = buildCatalogViews(
    blueprintDoc(asecDoc, ['asec']),
    blueprintDoc(a9Doc, ['a9garage-details', 'a9garage-lite', 'a9garage', 'a9']),
  );
  for (const [view, doc] of [['asec', asecDoc], ['a9', a9Doc]]) {
    if (doc && !Object.values(views[view]).some(ref => ref.raw.blueprint_schedule)) {
      throw new Error(`No blueprint evidence in ${doc.provider}; regenerate from the acquired payloads`);
    }
  }
  const captures = new Map();
  for (const car of state.cars) {
    if (!car.displayCapture?.raw) continue;
    const text = parseTrackerCardText(car.displayCapture.raw).bps;
    if (text) captures.set(car.raw.carId, {scheduleText: text});
  }
  function overlay(catalog, view) {
    return Object.fromEntries(Object.entries(catalog).map(([id, ref]) => {
      const incoming = views[view][id];
      let schedule = incoming?.raw?.blueprint_schedule;
      if (!schedule) return [id, ref];
      if (ref.car_id != null && ref.car_id !== id) throw new Error(`Mismatched catalog identity: ${id}`);
      const savedMax = ref.max_stars ?? ref.raw?.max_stars;
      if (ref.raw?.conflicts?.some(c => c.path === 'max_stars')
        || incoming.raw.conflicts.some(c => c.path === 'max_stars')
        || (savedMax != null && schedule.maxStars != null && schedule.maxStars !== savedMax)) {
        throw new Error(`Incompatible max stars for ${id} (${view})`);
      }
      const previous = ref.raw?.blueprint_schedule;
      if (previous?.raw) {
        const retained = new Set(catalogEvidencePaths(schedule.raw));
        for (const path of catalogEvidencePaths(previous.raw)) {
          if (!retained.has(path)) throw new Error(`Missing previous ${path} evidence for ${id} (${view})`);
        }
      }
      const tracker = view === 'merged' && (captures.get(id) ?? previous?.raw?.tracker);
      if (tracker || (savedMax != null && schedule.maxStars == null)) {
        const {releaseIds} = schedule.provenance;
        schedule = reconcileSchedules({...schedule.raw, maxStars: savedMax ?? schedule.maxStars, tracker});
        schedule.provenance.releaseIds = releaseIds;
      }
      return [id, {...ref, raw: {...ref.raw, blueprint_schedule: schedule}}];
    }));
  }
  const next = {...state, catalog: overlay(state.catalog, 'merged')};
  if (state.catalogViews) {
    next.catalogViews = {...state.catalogViews};
    for (const view of ['merged', 'asec', 'a9']) {
      if (state.catalogViews[view]) next.catalogViews[view] = overlay(state.catalogViews[view], view);
    }
  }
  return next;
}
