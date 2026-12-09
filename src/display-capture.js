import {toCanonicalMph} from './speed-units.js';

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
    };
  }
  return {state: next, accepted, rejected, accepted_with_field_ambiguity};
}

export function candidateFields(c) {
  const cap = c.displayCapture;
  if (!cap?.parsed || cap.revision !== c.revision) return null;
  const {speed_unit, metrics: m} = cap.parsed;
  const speed = toCanonicalMph(m.top_speed.displayed, speed_unit);
  // Accel / handling / nitro: never apply mph/km/h conversion.
  return {
    top_speed_mph: speed.ambiguous ? null : Number(speed.mph.toFixed(1)),
    acceleration: m.acceleration.displayed,
    handling: m.handling.displayed,
    nitro: m.nitro.displayed,
    field_ambiguity: Object.keys(cap.parsed.field_issues || {}).length ? cap.parsed.field_issues : null,
    source: 'tracker_displayed_unverified',
  };
}
