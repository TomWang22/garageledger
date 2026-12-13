import {formatRank, formatStat, formatStatDelta} from './asphalt-format.js';
import {metrics} from './model.js';

const ROW_ORDER = ['top_speed_mph', 'acceleration', 'handling', 'nitro', 'rank'];

const METRIC = Object.fromEntries(
  metrics.map(([key, label, precision]) => [key, {label, precision}]),
);

/** Card label. Speed unit is rendered on the value so the label stays one line. */
export function collectionMetricLabel(key, canonicalLabel) {
  if (key === 'top_speed_mph') return 'Top speed';
  return canonicalLabel;
}

/** Append the speed unit only to a known top-speed reading. */
export function formatMetricDisplay(key, numericText) {
  if (key === 'top_speed_mph' && numericText !== '—') return `${numericText} mph`;
  return numericText;
}

function knownNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Signed compare delta. When `key` is a known metric, use Asphalt per-metric
 * rules. Without a key, round to hundredths and strip trailing zeros.
 */
export function formatDelta(n, key = null) {
  if (!knownNumber(n)) return null;
  if (key === 'manualRank') return formatStatDelta('rank', n);
  if (key === 'rank' || key === 'top_speed_mph' || key === 'acceleration' || key === 'handling' || key === 'nitro') {
    return formatStatDelta(key, n);
  }
  const rounded = Math.round(n * 100) / 100;
  if (rounded === 0) return {text: '0', tone: 'neutral'};
  const mag = Number.isInteger(Math.abs(rounded))
    ? String(Math.abs(rounded))
    : String(Math.abs(rounded));
  return {
    text: rounded > 0 ? `+${mag}` : `-${mag}`,
    tone: rounded > 0 ? 'positive' : 'negative',
  };
}

const BASELINE_RELATION = {
  positive: 'higher than baseline',
  negative: 'lower than baseline',
  neutral: 'equal to baseline',
};

/** Describe the direction shown by a formatted delta (including rounding). */
export function deltaAriaLabel({text, tone}) {
  return `${text}, ${BASELINE_RELATION[tone]}`;
}

/**
 * MPH-first stat rows. Unknown values render as an em dash.
 *
 * Canonical Rank uses `garageRank` (from resolveGarageRank) when provided so
 * Auto can show a historical import in Rank with Imported provenance. There is
 * never a separate Imported rank attribute row — storage keeps manualRank for
 * Advanced / evidence only.
 */
export function statRows(resolution, {garageRank = null} = {}) {
  const stats = resolution?.stats;
  const rows = ROW_ORDER.map((key) => {
    const {label} = METRIC[key];
    const value = stats?.[key];
    const known = knownNumber(value);
    const display = known ? (formatStat(key, value, {unit: true}) ?? '—') : '—';
    return {
      key,
      label: collectionMetricLabel(key, label),
      value: known ? value : null,
      display,
      unknown: !known,
      provenance: null,
      provenanceNote: null,
    };
  });
  const rank = rows.find((row) => row.key === 'rank');
  if (rank && garageRank && knownNumber(garageRank.rank)) {
    rank.value = garageRank.rank;
    rank.display = formatRank(garageRank.rank) ?? '—';
    rank.unknown = false;
    rank.provenance = garageRank.label || null;
    rank.provenanceNote = garageRank.source === 'imported_manual_rank'
      ? 'Historical imported performance — not independently verified against the displayed configuration.'
      : null;
  }
  return rows;
}

function unresolved(resolution) {
  return !resolution || resolution.stats == null || resolution.source === 'unavailable';
}

/**
 * Per-metric subject − baseline. Unresolved pairs stay null and surface a warning
 * instead of a signed delta.
 */
export function deltaPlan(subject, baseline, {
  garageRank = null,
  baselineGarageRank = null,
} = {}) {
  if (!baseline) return {warning: null, deltas: {}};
  const subjectRows = statRows(subject, {garageRank});
  const baseRows = statRows(baseline, {garageRank: baselineGarageRank});
  const blocked = unresolved(subject) || unresolved(baseline);
  const deltas = {};
  let withheld = false;
  for (const row of subjectRows) {
    const base = baseRows.find((item) => item.key === row.key);
    if (row.value == null && base?.value == null) {
      deltas[row.key] = null;
      continue;
    }
    if (blocked) {
      deltas[row.key] = null;
      withheld = true;
      continue;
    }
    if (row.value == null || base?.value == null) {
      deltas[row.key] = null;
      withheld = true;
      continue;
    }
    deltas[row.key] = row.value - base.value;
  }
  if (blocked) return {warning: 'Deltas withheld: unresolved evidence.', deltas};
  if (withheld) return {warning: 'Some deltas are withheld because evidence is unresolved.', deltas};
  return {warning: null, deltas};
}
