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
 * Imported rank is a separate row only when manualRank is set and calculated rank is absent.
 */
export function statRows(resolution) {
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
    };
  });
  const rank = rows.find((row) => row.key === 'rank');
  const manualRank = resolution?.manualRank;
  if (manualRank != null && rank?.unknown) {
    const known = Number.isInteger(manualRank);
    rows.push({
      key: 'manualRank',
      label: 'Imported rank',
      value: known ? manualRank : null,
      display: known ? (formatRank(manualRank) ?? '—') : '—',
      unknown: !known,
      imported: true,
    });
  }
  return rows;
}

function unresolved(resolution) {
  return !resolution || resolution.stats == null || resolution.source === 'unavailable';
}

function blankRankIsImported(rows, value) {
  return value == null && rows.some((row) => row.key === 'manualRank');
}

/**
 * Per-metric subject − baseline. Unresolved pairs stay null and surface a warning
 * instead of a signed delta. Imported rank is never differenced, and an
 * intentionally blank rank is not unresolved evidence.
 */
export function deltaPlan(subject, baseline) {
  if (!baseline) return {warning: null, deltas: {}};
  const subjectRows = statRows(subject);
  const baseRows = statRows(baseline);
  const blocked = unresolved(subject) || unresolved(baseline);
  const deltas = {};
  let withheld = false;
  for (const row of subjectRows) {
    if (row.key === 'manualRank') {
      deltas.manualRank = null;
      continue;
    }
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
      const subjectImported = row.key === 'rank' && blankRankIsImported(subjectRows, row.value);
      const baselineImported = row.key === 'rank' && blankRankIsImported(baseRows, base?.value);
      if ((row.value == null && !subjectImported) || (base?.value == null && !baselineImported)) {
        withheld = true;
      }
      continue;
    }
    deltas[row.key] = row.value - base.value;
  }
  if (blocked) return {warning: 'Deltas withheld: unresolved evidence.', deltas};
  if (withheld) return {warning: 'Some deltas are withheld because evidence is unresolved.', deltas};
  return {warning: null, deltas};
}
