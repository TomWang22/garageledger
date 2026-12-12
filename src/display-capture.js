import {
  dualInterpretSpeed,
  resolveSpeedEndpoints,
  requestedPageUnitFromUrl,
  KMH_PER_MPH,
} from './speed-units.js';

/**
 * Conservative parser for visible A9Garage cards. Candidates are NOT observations.
 * Extra numeric fragments on a metric (e.g. a fourth speed value) mark that field
 * ambiguous but still preserve the leading stock / displayed / additional values.
 */
export function parseCard(text) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const labels = [
    ['top_speed', 'TOP SPEED\\s*\\((MPH|KM/H)\\)'],
    ['acceleration', 'ACCELERATION'],
    ['handling', 'HANDLING'],
    ['nitro', 'NITRO'],
  ];
  const regex = new RegExp(labels.map(([k, l]) => `(?<${k}>${l})`).join('|'), 'gi');
  const hits = [...flat.matchAll(regex)];
  if (hits.length !== 4 || hits.some((h, i) => !h.groups[labels[i][0]])) {
    throw Error('Unexpected metric order');
  }
  const metrics = {};
  const field_issues = {};
  for (let i = 0; i < 4; i++) {
    const key = labels[i][0];
    const h = hits[i];
    const segment = flat.slice(h.index + h[0].length, hits[i + 1]?.index ?? flat.length).trim();
    const values = (segment.match(/\d+(?:\.\d+)?/g) || []).map(Number);
    if (values.length < 2 || values.some((v) => !Number.isFinite(v) || v <= 0)) {
      throw Error('Invalid metric ' + key + ': ' + segment);
    }
    if (values.length > 3) {
      field_issues[key] = {
        code: 'extra_numeric_fragments',
        extras: values.slice(3),
        note: 'Leading stock/displayed/additional preserved; extras unresolved',
      };
    } else if (!/^\d+(?:\.\d+)?(?:\s*(?:[›→▸»]|\s)\s*\d+(?:\.\d+)?){1,2}$/.test(segment)) {
      throw Error('Ambiguous ' + key + ': ' + segment);
    }
    metrics[key] = {
      stock: values[0],
      displayed: values[1],
      additional: values[2] ?? null,
      ambiguous: values.length > 3,
      extras: values.length > 3 ? values.slice(3) : [],
    };
  }
  return {
    speed_unit: hits[0][0].toUpperCase().includes('KM/H') ? 'km/h' : 'mph',
    metrics,
    field_issues,
  };
}

export function attachCapture(state, doc) {
  if (
    doc.schema !== 'garageledger-display-capture-1'
    || !Array.isArray(doc.records)
    || doc.records.length > 1000
    || typeof doc.exported_at !== 'string'
    || !state.imports.some((x) => x.source?.a9garage_export === 1 && x.source.exported_at === doc.exported_at)
  ) {
    throw Error('Import the matching original ownership export first');
  }
  const last = state.imports.filter((x) => x.source?.a9garage_export === 1).at(-1)?.source;
  if (last?.exported_at !== doc.exported_at) throw Error('Capture does not match latest ownership import');
  const next = JSON.parse(JSON.stringify(state));
  const ids = new Set();
  let accepted = 0;
  let rejected = 0;
  let accepted_with_field_ambiguity = 0;
  for (const r of doc.records) {
    if (
      typeof r.carId !== 'string'
      || ids.has(r.carId)
      || typeof r.raw_visible_text !== 'string'
      || r.raw_visible_text.length > 20000
    ) {
      throw Error('Malformed or duplicate capture record');
    }
    ids.add(r.carId);
    const c = next.cars.find((car) => car.active && car.raw.carId === r.carId);
    if (!c) {
      rejected++;
      continue;
    }
    let parsed = null;
    let error = null;
    try {
      parsed = parseCard(r.raw_visible_text);
      accepted++;
      if (parsed.field_issues && Object.keys(parsed.field_issues).length) accepted_with_field_ambiguity++;
    } catch (e) {
      error = e.message;
      rejected++;
    }
    c.displayCapture = {
      raw: r.raw_visible_text,
      parsed,
      error,
      source: 'website_display_unverified',
      captured_at: doc.captured_at ?? null,
      exported_at: doc.exported_at,
      revision: c.revision,
      source_url: r.source_url ?? doc.source_url ?? null,
      requested_speed_unit: r.requested_speed_unit ?? doc.requested_speed_unit ?? null,
    };
  }
  return {state: next, accepted, rejected, accepted_with_field_ambiguity};
}

/** Catalog stock/max mph references for tracker corroboration (nulls omitted). */
export function referenceMphFromCatalog(ref) {
  const out = {};
  const stock = ref?.stock_stats?.top_speed_mph ?? ref?.raw?.stock_stats?.top_speed_mph;
  const max = ref?.max_stats?.top_speed_mph ?? ref?.raw?.max_stats?.top_speed_mph;
  if (typeof stock === 'number' && Number.isFinite(stock)) out.stock = stock;
  if (typeof max === 'number' && Number.isFinite(max)) out.max = max;
  return out;
}

/**
 * Resolve ordinary displayed top speed for tracker UI.
 * Uses dualInterpretSpeed / resolveSpeedEndpoints. Never uses additional/modifier
 * as ordinary top speed. Does not mutate captures. Leaves ambiguous values null.
 */
export function resolveTrackerDisplayedMph(cap, referenceMphValues = {}) {
  const parsed = cap?.parsed;
  if (!parsed?.metrics?.top_speed) {
    return {
      mph: null,
      ambiguous: true,
      reason: 'missing_parsed_top_speed',
      displayed_label: null,
      requested_unit: null,
      numerical_unit: null,
      endpoints: null,
    };
  }
  const top = parsed.metrics.top_speed;
  const displayedLabel = parsed.speed_unit ?? null;
  const requested = normalizeRequestedUnit(cap);
  // Ordinary endpoints only — exclude additional / perfect-nitro / modifier.
  const natives = [top.stock, top.displayed].filter((v) => v != null && Number.isFinite(Number(v)));
  const endpoints = resolveSpeedEndpoints({
    nativeEndpoints: natives,
    displayedUnit: displayedLabel,
    requestedPageUnit: requested,
    referenceMphValues,
    forceDual: Object.keys(referenceMphValues).length > 0,
  });

  const displayedIndex = natives.length > 1 ? 1 : 0;
  const displayedNative = Number(top.displayed);
  // Tracker display tolerates small catalog rounding drift (e.g. 194.8 vs 195.36).
  const dualDisplayed = dualInterpretSpeed(displayedNative, referenceMphValues, {tolerance: 0.75});
  const dualStock = top.stock != null
    ? dualInterpretSpeed(top.stock, referenceMphValues, {tolerance: 0.75})
    : {status: 'unresolved'};

  let mph = null;
  let numericalUnit = null;
  let provenance = null;
  let ambiguous = true;
  let reason = null;

  if (dualDisplayed.status === 'prefer_native_as_mph') {
    mph = displayedNative;
    numericalUnit = 'mph';
    provenance = 'identity_mph';
    ambiguous = false;
  } else if (dualDisplayed.status === 'prefer_native_as_kmh') {
    mph = displayedNative / KMH_PER_MPH;
    numericalUnit = 'km/h';
    provenance = `convert_once_div_${KMH_PER_MPH}`;
    ambiguous = false;
  } else if (
    dualDisplayed.status === 'ambiguous_both_interpretations_match'
  ) {
    reason = 'ambiguous_both_interpretations_match';
  } else if (
    // Contradictory KM/H label: stock independently corroborates as mph.
    displayedLabel === 'km/h'
    && dualStock.status === 'prefer_native_as_mph'
    && dualDisplayed.status === 'unresolved_no_reference_match'
  ) {
    // Do not invent — leave unresolved unless displayed is near a ref as mph with wider band.
    const nearMph = Object.values(referenceMphValues).some(
      (v) => v != null && Math.abs(displayedNative - v) <= 1.0,
    );
    if (nearMph) {
      mph = displayedNative;
      numericalUnit = 'mph';
      provenance = 'contradictory_label_identity_mph';
      ambiguous = false;
      reason = 'displayed_label_contradicts_catalog_mph';
    } else {
      reason = 'contradictory_label_displayed_unresolved';
    }
  } else if (displayedLabel === 'mph') {
    // Explicit MPH labels are trusted; catalog corroboration is optional.
    mph = displayedNative;
    numericalUnit = 'mph';
    provenance = 'identity_mph';
    ambiguous = false;
    reason = Object.keys(referenceMphValues).length
      ? 'label_mph_uncorroborated'
      : 'label_mph_no_catalog_reference';
  } else if (!Object.keys(referenceMphValues).length) {
    // Do not label-only-convert KM/H without corroboration (false labels understate speeds).
    reason = 'no_catalog_reference_for_non_mph_label';
  } else {
    reason = dualDisplayed.status || 'unresolved';
  }

  return {
    mph: ambiguous || mph == null ? null : Number(Number(mph).toFixed(1)),
    ambiguous: ambiguous || mph == null,
    reason,
    provenance,
    displayed_label: displayedLabel,
    requested_unit: requested,
    numerical_unit: numericalUnit,
    native_displayed: displayedNative,
    native_stock: top.stock ?? null,
    native_additional: top.additional ?? null,
    additional_excluded_from_ordinary_top_speed: true,
    endpoints,
    dual_displayed: dualDisplayed,
    dual_stock: dualStock,
  };
}

function normalizeRequestedUnit(cap) {
  if (cap?.requested_speed_unit) {
    const u = String(cap.requested_speed_unit).trim().toLowerCase();
    if (u === 'mph' || u === 'km/h') return u;
  }
  if (cap?.source_url) return requestedPageUnitFromUrl(cap.source_url);
  return null;
}

export function candidateFields(c, {catalog} = {}) {
  const cap = c.displayCapture;
  if (!cap?.parsed || cap.revision !== c.revision) return null;
  const {metrics: m} = cap.parsed;
  const ref = catalog?.[c.raw?.carId];
  const referenceMphValues = referenceMphFromCatalog(ref);
  const speed = resolveTrackerDisplayedMph(cap, referenceMphValues);
  // Accel / handling / nitro: never apply mph/km/h conversion.
  return {
    top_speed_mph: speed.ambiguous ? null : speed.mph,
    acceleration: m.acceleration.displayed,
    handling: m.handling.displayed,
    nitro: m.nitro.displayed,
    field_ambiguity: Object.keys(cap.parsed.field_issues || {}).length ? cap.parsed.field_issues : null,
    source: 'tracker_displayed_unverified',
    capturedAt: cap.captured_at ?? cap.capturedAt ?? null,
    captured_at: cap.captured_at ?? cap.capturedAt ?? null,
    speed_resolution: {
      displayed_label: speed.displayed_label,
      requested_unit: speed.requested_unit,
      numerical_unit: speed.numerical_unit,
      provenance: speed.provenance,
      reason: speed.reason,
      ambiguous: speed.ambiguous,
      native_displayed: speed.native_displayed,
      native_additional: speed.native_additional,
      additional_excluded_from_ordinary_top_speed: true,
    },
  };
}
