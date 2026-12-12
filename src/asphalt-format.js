/**
 * Asphalt-style display formatting. Digits only — never embed ≈/Estimated.
 * Keep full precision in storage and engines; format at the presentation edge.
 */

const STAT_KEYS = Object.freeze(['rank', 'top_speed_mph', 'acceleration', 'handling', 'nitro']);

function knownNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Half-up to `places` decimal places. */
function roundHalfUp(value, places) {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON * factor) * factor) / factor;
}

/**
 * Top speed: nearest tenth, suppress trailing .0.
 * Examples: 229.99→"230", 234.48→"234.5", 194.74→"194.7"
 */
export function formatTopSpeedMph(value, {unit = false} = {}) {
  if (!knownNumber(value)) return null;
  const rounded = roundHalfUp(value, 1);
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  return unit ? `${text} mph` : text;
}

/** Acceleration / handling / nitro: always two decimal places. */
export function formatPerfStat(value) {
  if (!knownNumber(value)) return null;
  return roundHalfUp(value, 2).toFixed(2);
}

export function formatRank(value, {separators = true} = {}) {
  if (!Number.isInteger(value)) return null;
  return separators ? value.toLocaleString('en-US') : String(value);
}

/**
 * @param {'full'|'compact'} style
 * full = thousands separators; compact = Investment-style K/M with exact title.
 */
export function formatCredits(value, {style = 'full'} = {}) {
  if (!knownNumber(value) || !Number.isFinite(value)) return null;
  const n = Math.round(value);
  if (style === 'compact') {
    const abs = Math.abs(n);
    let text;
    if (abs >= 1_000_000) text = `${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
    else if (abs >= 1_000) text = `${(n / 1_000).toFixed(abs >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
    else text = String(n);
    return {text, title: `${n.toLocaleString('en-US')} credits`};
  }
  return {text: n.toLocaleString('en-US'), title: `${n.toLocaleString('en-US')} credits`};
}

/**
 * @param {'rank'|'top_speed_mph'|'acceleration'|'handling'|'nitro'} key
 * @returns {string|null}
 */
export function formatStat(key, value, {unit = true} = {}) {
  if (!STAT_KEYS.includes(key)) return null;
  if (key === 'rank') return formatRank(value);
  if (key === 'top_speed_mph') return formatTopSpeedMph(value, {unit});
  return formatPerfStat(value);
}

export function formatStatDelta(key, delta) {
  if (!knownNumber(delta)) return null;
  if (key === 'rank') {
    const n = Math.round(delta);
    if (n === 0) return {text: '0', tone: 'neutral'};
    return {text: n > 0 ? `+${n}` : `${n}`, tone: n > 0 ? 'positive' : 'negative'};
  }
  if (key === 'top_speed_mph') {
    const rounded = roundHalfUp(delta, 1);
    if (rounded === 0) return {text: '0', tone: 'neutral'};
    const mag = Number.isInteger(Math.abs(rounded))
      ? String(Math.abs(rounded))
      : String(Math.abs(rounded));
    return {
      text: rounded > 0 ? `+${mag}` : `-${mag}`,
      tone: rounded > 0 ? 'positive' : 'negative',
    };
  }
  const rounded = roundHalfUp(delta, 2);
  if (rounded === 0) return {text: '0', tone: 'neutral'};
  const mag = Math.abs(rounded).toFixed(2);
  return {
    text: rounded > 0 ? `+${mag}` : `-${mag}`,
    tone: rounded > 0 ? 'positive' : 'negative',
  };
}

/**
 * Presentation wrapper: estimate marker lives outside the digits.
 * @returns {{text: string|null, estimated: boolean, ariaLabel: string|null}}
 */
export function statPresentation(key, value, {estimated = false, unit = true} = {}) {
  const text = formatStat(key, value, {unit});
  if (text == null) {
    return {text: null, estimated: false, ariaLabel: null};
  }
  const ariaLabel = estimated ? `Estimated ${text}` : text;
  return {text, estimated: estimated === true, ariaLabel};
}
