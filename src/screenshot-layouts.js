/**
 * Supported screenshot layouts and OCR text parsers.
 *
 * Evidenced from private A9Garage screenshots (2026-11):
 * - Single vehicle card: name, RANK, TOP SPEED, ACCEL, HANDLING, NITRO
 * - Compare view: two cards side-by-side; star profile may appear in URL as c=<id>:<stars>
 *
 * In-game vehicle detail: parser supported for labeled layouts; real in-game samples
 * were not available in the local private set — unsupported layouts fall back to manual.
 */

import {KMH_PER_MPH} from './speed-units.js';

export const SUPPORTED_LAYOUTS = {
  a9garage_vehicle_card: {
    category: 'a9garage_vehicle_card',
    observationKind: 'tracker_displayed_value',
    fields: ['displayName', 'rank', 'top_speed', 'acceleration', 'handling', 'nitro'],
    notes: 'A9Garage detail/compare cards. Values are tracker-displayed references, not verified in-game observations.',
    evidenced: true,
  },
  in_game_vehicle_detail: {
    category: 'in_game_vehicle_detail',
    observationKind: 'game_screenshot_observation',
    fields: ['displayName', 'rank', 'top_speed', 'acceleration', 'handling', 'nitro', 'ownedStars'],
    notes: 'In-game detail with name/rank/stars/stats. Requires representative capture validation.',
    evidenced: false,
  },
};

const finite = (x) => typeof x === 'number' && Number.isFinite(x);

function field(value, {confidence = null, raw = null, unit = null, ambiguous = false} = {}) {
  return {value, confidence, raw, unit, ambiguous, source: 'ocr'};
}

/** Detect layout from OCR text + selected category. */
export function detectLayout(text, category) {
  const t = String(text || '');
  const hasPerf = /TOP\s*SPEED/i.test(t) && /ACCEL/i.test(t) && /HANDLING/i.test(t) && /NITRO/i.test(t);
  const hasRank = /\bRANK\b/i.test(t);
  if (!hasPerf || !hasRank) {
    return {layout: null, supported: false, reason: 'Unsupported or unrecognized layout — use manual intake'};
  }
  if (category === 'a9garage_vehicle_card' || /A9Garage|COMPARE|UPGRADE\s*COST|BEST\s*NITRO\s*SPEED/i.test(t)) {
    return {layout: 'a9garage_vehicle_card', supported: true, reason: null};
  }
  if (category === 'in_game_vehicle_detail') {
    return {layout: 'in_game_vehicle_detail', supported: true, reason: null};
  }
  // Default: treat labeled perf blocks as A9Garage-style tracker cards when category matches card/overview.
  if (category === 'a9garage_garage_overview') {
    return {layout: 'a9garage_vehicle_card', supported: true, reason: null};
  }
  return {layout: null, supported: false, reason: 'Layout not in supported set for category ' + category};
}

function valuesAfterLabels(text, labelRe, {pick = 'last', minIntDigits = 1} = {}) {
  const out = [];
  for (const m of String(text).matchAll(labelRe)) {
    const start = m.index + m[0].length;
    const window = String(text).slice(start, start + 48);
    // Stop early if another major label begins.
    const cut = window.search(/\b(?:RANK|TOP\s*SPEED|ACCEL|HANDLING|NITRO|BEST|UPGRADE)\b/i);
    const span = cut >= 0 ? window.slice(0, cut) : window;
    const nums = [...span.matchAll(/(\d+(?:\.\d+)?)/g)].map((x) => x[1]);
    const filtered = nums.filter((n) => {
      if (!n.includes('.')) return n.length >= minIntDigits;
      return true;
    });
    if (!filtered.length) {
      out.push(null);
      continue;
    }
    const chosen = pick === 'first' ? filtered[0] : filtered[filtered.length - 1];
    out.push(Number(chosen));
  }
  return out;
}

function parseMetricBlock(text) {
  // RANK windows may include OCR noise like "(+33 | 5223" or "(es | 5190".
  const ranks = valuesAfterLabels(text, /\bRANK\b/gi, {pick: 'last', minIntDigits: 3});
  const tops = valuesAfterLabels(text, /\bTOP\s*SPEED\b/gi, {pick: 'first'});
  const accels = valuesAfterLabels(text, /\bACCEL(?:ERATION)?\b/gi, {pick: 'first'});
  const hands = valuesAfterLabels(text, /\bHANDLING\b/gi, {pick: 'first'});
  const nitros = valuesAfterLabels(text, /\bNITRO\b(?!\s*SPEED)/gi, {pick: 'first'});
  const n = Math.max(ranks.length, tops.length, accels.length, hands.length, nitros.length, 0);
  if (!n) {
    return [{rank: null, top_speed: null, acceleration: null, handling: null, nitro: null}];
  }
  return Array.from({length: n}, (_, i) => ({
    rank: ranks[i] ?? null,
    top_speed: tops[i] ?? null,
    acceleration: accels[i] ?? null,
    handling: hands[i] ?? null,
    nitro: nitros[i] ?? null,
  }));
}

function extractNames(text) {
  const names = [];
  // Compare header pattern: "Koenigsegg Jesko Absolut x Bugatti Bolide x"
  const paired = String(text).match(/([A-Za-z][A-Za-z0-9 .'-]{2,50})\s+x\s+([A-Za-z][A-Za-z0-9 .'-]{2,50})\s*x\b/i);
  if (paired) {
    names.push(paired[1].trim(), paired[2].trim());
  }
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (/^(RANK|TOP SPEED|ACCEL|HANDLING|NITRO|BEST|UPGRADE|DRAG|COMPARE|DATABASE|A9Garage)/i.test(line)) continue;
    if (/https?:\/\//i.test(line) || /a9garage\.pages\.dev/i.test(line)) continue;
    if (/^[\W\d_]+$/.test(line) || line.length < 3) continue;
    if (/^(BACK|LEGEND|ACCEL ON|OC OFF|SNAPSHOT)/i.test(line)) continue;
    const m = line.match(/^([A-Za-z][A-Za-z0-9 .'-]{2,60}?)\s*x?\s*$/);
    if (m) {
      const n = m[1].replace(/\s+x$/i, '').trim();
      if (!names.includes(n) && !/^(RANK|TOP|L J)$/i.test(n)) names.push(n);
    }
  }
  return names;
}

function starsFromUrl(text) {
  const m = String(text).match(/[?&#]c=([0-9:,]+)/i) || String(text).match(/c=(\d+:\d+(?:,\d+:\d+)*)/i);
  if (!m) return [];
  return m[1].split(',').map((pair) => {
    const [id, stars] = pair.split(':').map(Number);
    return {asecOrProviderId: id, stars: Number.isInteger(stars) ? stars : null};
  });
}

/**
 * Parse A9Garage card / compare OCR text into vehicle field candidates.
 * Does not invent owned stars from unreliable glyph OCR.
 */
function buildVehicleFromMetrics(metrics, name, starHint, speedUnit, conf) {
  return {
    displayName: name ? field(name, {confidence: conf, raw: name}) : field(null, {ambiguous: true}),
    ownedStars: starHint != null
      ? field(starHint, {confidence: 0.4, raw: 'url:' + starHint, ambiguous: true})
      : field(null, {ambiguous: true, raw: 'stars_not_inferred_from_ocr'}),
    upgradeStars: starHint != null
      ? field(starHint, {confidence: 0.4, raw: 'url:' + starHint, ambiguous: true})
      : field(null, {ambiguous: true}),
    rank: metrics.rank != null ? field(metrics.rank, {confidence: conf, raw: String(metrics.rank)}) : field(null, {ambiguous: true}),
    top_speed: metrics.top_speed != null ? field(metrics.top_speed, {confidence: conf, raw: String(metrics.top_speed), unit: speedUnit}) : field(null, {ambiguous: true}),
    acceleration: metrics.acceleration != null ? field(metrics.acceleration, {confidence: conf, raw: String(metrics.acceleration)}) : field(null, {ambiguous: true}),
    handling: metrics.handling != null ? field(metrics.handling, {confidence: conf, raw: String(metrics.handling)}) : field(null, {ambiguous: true}),
    nitro: metrics.nitro != null ? field(metrics.nitro, {confidence: conf, raw: String(metrics.nitro)}) : field(null, {ambiguous: true}),
  };
}

export function parseA9GarageCardText(text, {speedUnit = 'mph', ocrConfidence = null} = {}) {
  const urlStars = starsFromUrl(text);
  const names = extractNames(text);
  const blocks = parseMetricBlock(text).filter((m) => m.rank != null || m.top_speed != null);
  const conf = ocrConfidence == null ? null : Number((ocrConfidence / 100).toFixed(3));
  const vehicles = blocks.map((metrics, i) => ({
    ...buildVehicleFromMetrics(metrics, names[i] || (blocks.length === 1 ? names[0] : null), urlStars[i]?.stars ?? null, speedUnit, conf),
    layout: 'a9garage_vehicle_card',
    observationKind: 'tracker_displayed_value',
  }));
  return {
    layout: 'a9garage_vehicle_card',
    vehicles,
    rawText: text,
  };
}

/** In-game detail parser — labeled metrics; stars only if explicit "N STAR" text exists. */
export function parseInGameDetailText(text, {speedUnit = 'mph', ocrConfidence = null} = {}) {
  const metrics = parseMetricBlock(text)[0] || {};
  const names = extractNames(text);
  const starMatch = text.match(/\b([1-6])\s*(?:★|stars?)\b/i) || text.match(/\bstars?\s*[:=]?\s*([1-6])\b/i);
  const conf = ocrConfidence == null ? null : Number((ocrConfidence / 100).toFixed(3));
  const owned = starMatch ? Number(starMatch[1]) : null;
  return {
    layout: 'in_game_vehicle_detail',
    vehicles: [{
      ...buildVehicleFromMetrics(metrics, names[0] || null, null, speedUnit, conf),
      ownedStars: owned != null
        ? field(owned, {confidence: conf, raw: starMatch[0]})
        : field(null, {ambiguous: true, raw: 'stars_not_inferred_from_ocr'}),
      layout: 'in_game_vehicle_detail',
      observationKind: 'game_screenshot_observation',
    }],
    rawText: text,
  };
}

export function parseByLayout(layout, text, options) {
  if (layout === 'a9garage_vehicle_card') return parseA9GarageCardText(text, options);
  if (layout === 'in_game_vehicle_detail') return parseInGameDetailText(text, options);
  return {layout: null, vehicles: [], rawText: text, reason: 'unsupported'};
}

export function toMph(value, unit) {
  if (!finite(value)) return null;
  if (unit === 'km/h') return Number((value / KMH_PER_MPH).toFixed(4));
  return value;
}
