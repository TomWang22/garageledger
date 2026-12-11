/**
 * Parse logged-in A9Garage garage-card visible text.
 * Preserves original labels, units, and multi-endpoint values.
 * Does not assign current-performance semantics from position alone.
 */

const ATTR = ['top_speed', 'acceleration', 'handling', 'nitro'];

function normLine(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

/** Split a metric block into numeric endpoints (arrows optional). */
export function splitEndpoints(block) {
  const nums = String(block || '')
    .replace(/[▸►→]/g, ' ')
    .match(/-?\d+(?:\.\d+)?/g);
  return nums ? nums.map(Number) : [];
}

function parseSpeedHeader(line) {
  const m = line.match(/^TOP\s*SPEED\s*(?:\((MPH|KM\/H)\))?/i);
  if (!m) return null;
  return {label: m[0], unit: m[1] ? m[1].toUpperCase().replace('KM/H', 'km/h').replace('MPH', 'mph') : null};
}

/**
 * @param {string} raw
 * @returns {object}
 */
export function parseTrackerCardText(raw) {
  const text = String(raw || '');
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length);
  const issues = [];
  const out = {
    class: null,
    brand: null,
    model: null,
    owned_stars_glyphs: null,
    owned_stars_count: null,
    manual_rank_annotation: null,
    stock_upg_label: false,
    ownership_label: null, // MAXED | OWNED | null
    bps: null,
    rank: {
      label: 'RANK',
      endpoints: [],
      endpoint_roles: [], // unknown until proven — positional only as index
    },
    performance: {},
    speed_unit_declared: null,
    raw_labels: [],
    issues,
  };

  if (lines[0] && /^[DCBAS]$/.test(lines[0])) out.class = lines[0];
  if (lines[1]) out.brand = lines[1];
  if (lines[2]) out.model = lines[2];

  for (const [index, line] of lines.entries()) {
    const star = line.match(/^(★+)(?:\s*\[([^\]]+)\])?$/);
    if (star) {
      out.owned_stars_glyphs = star[1];
      out.owned_stars_count = star[1].length;
      if (star[2]) {
        if (/stock\s*upg/i.test(star[2])) out.stock_upg_label = true;
        else if (/^\d+$/.test(star[2].trim())) out.manual_rank_annotation = Number(star[2].trim());
        else issues.push(`unparsed_star_annotation:${star[2]}`);
      }
    }
    if (/★\s*MAXED/i.test(line) || /^MAXED$/i.test(line)) out.ownership_label = 'MAXED';
    if (/✓\s*OWNED/i.test(line) || /^OWNED$/i.test(line)) out.ownership_label = 'OWNED';
    const bps = line.match(/^BPS\s*:\s*(.*)$/i);
    if (bps) {
      const next = lines[index + 1];
      if (bps[1]) out.bps = bps[1];
      else if (next && /^(?:KEY|\d*)(?:\s*\/\s*\d*){0,5}(?:\s*\(\d+\))?$/.test(next)) out.bps = next;
    }
  }

  // Rank block: line RANK followed by value lines until EDIT or next section
  const rankIdx = lines.findIndex((l) => /^RANK$/i.test(l));
  if (rankIdx >= 0) {
    const buf = [];
    for (let i = rankIdx + 1; i < lines.length; i++) {
      const l = lines[i];
      if (/^(EDIT|TOP SPEED|ACCELERATION|HANDLING|NITRO|BPS|★|✓)/i.test(l)) break;
      if (/^[\d.▸►→\s]+$/.test(l) || /^\d/.test(l)) buf.push(l);
    }
    out.rank.endpoints = splitEndpoints(buf.join(' '));
    out.rank.endpoint_roles = out.rank.endpoints.map((_, i) => `position_${i}`);
    out.raw_labels.push('RANK');
  }

  function readMetric(name) {
    const re = new RegExp(`^${name}\\b`, 'i');
    const idx = lines.findIndex((l) => re.test(l));
    if (idx < 0) return null;
    const header = lines[idx];
    const buf = [header];
    for (let i = idx + 1; i < lines.length; i++) {
      const l = lines[i];
      if (/^(TOP SPEED|ACCELERATION|HANDLING|NITRO|RANK|EDIT|BPS|★|✓)/i.test(l) && !re.test(l)) break;
      buf.push(l);
    }
    const block = buf.join('\n');
    let unit = null;
    let label = name;
    if (name === 'TOP SPEED') {
      const sh = parseSpeedHeader(header);
      if (sh) {
        unit = sh.unit;
        label = sh.label;
        out.speed_unit_declared = unit;
      }
    }
    const endpoints = splitEndpoints(block.replace(header, ' '));
    return {
      label,
      unit,
      endpoints,
      endpoint_roles: endpoints.map((_, i) => `position_${i}`),
      // ambiguity: extra numbers without arrows still collected; caller must not assume "last = current"
      arrow_separated: /[▸►→]/.test(block),
    };
  }

  out.performance.top_speed = readMetric('TOP SPEED');
  out.performance.acceleration = readMetric('ACCELERATION');
  out.performance.handling = readMetric('HANDLING');
  out.performance.nitro = readMetric('NITRO');

  for (const k of ATTR) {
    const p = out.performance[k === 'top_speed' ? 'top_speed' : k];
    if (!p) issues.push(`missing_metric:${k}`);
    else if (!p.endpoints.length) issues.push(`empty_metric:${k}`);
  }

  // Mixed-unit / missing unit warnings
  if (out.performance.top_speed && !out.performance.top_speed.unit) {
    issues.push('top_speed_unit_unspecified');
  }

  // Suspicious: third speed much larger when labeled km/h vs mph inconsistency vs peers — flag only
  const ts = out.performance.top_speed;
  if (ts?.endpoints?.length >= 2) {
    const max = Math.max(...ts.endpoints);
    const min = Math.min(...ts.endpoints);
    if (ts.unit === 'mph' && max > 250) issues.push('suspicious_mph_magnitude');
    if (ts.unit === 'km/h' && max > 450) issues.push('suspicious_kmh_magnitude');
    if (max / Math.max(min, 1) > 1.6 && ts.endpoints.length >= 3) {
      issues.push('wide_speed_endpoint_span_review');
    }
  }

  return out;
}

/** Compare endpoints without converting units unless unit is explicit. */
export function endpointSummary(parsed) {
  const ts = parsed.performance.top_speed;
  return {
    rank_endpoints: parsed.rank.endpoints,
    manual_rank_annotation: parsed.manual_rank_annotation,
    stock_upg_label: parsed.stock_upg_label,
    ownership_label: parsed.ownership_label,
    top_speed_unit: ts?.unit ?? null,
    top_speed_endpoints: ts?.endpoints ?? [],
    top_speed_arrow_separated: ts?.arrow_separated ?? null,
    acceleration_endpoints: parsed.performance.acceleration?.endpoints ?? [],
    handling_endpoints: parsed.performance.handling?.endpoints ?? [],
    nitro_endpoints: parsed.performance.nitro?.endpoints ?? [],
    issues: parsed.issues,
  };
}
