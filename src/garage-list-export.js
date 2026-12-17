/**
 * Consumer-facing simplified garage list export (garageledger-garage-list-1).
 * Projects allowlisted fields from garageledger-export-1 vehicle rows.
 * JSON and CSV share projectGarageListRows — no separate calculation path.
 */
import {CLASS_ORDER} from './class-colors.js';
import {escapeCsvCell} from './garage-export.js';

export const GARAGE_LIST_SCHEMA = 'garageledger-garage-list-1';

export const GARAGE_LIST_COLUMNS = Object.freeze([
  'class',
  'car_name_as_visible',
  'current_rank',
  'max_rank_as_shown',
  'stars',
  'top_speed_mph',
  'acceleration',
  'handling',
  'nitro',
  'best_nitro_speed_mph',
  'eip_top_speed',
  'eip_acceleration',
  'eip_handling',
  'eip_nitro',
]);

const MAX_RANK_NOTE = 'max_rank_as_shown is the owned-star reference rank target, not the absolute maximum achievable EVO rank. current_rank is never clamped to that target.';
const UNKNOWN_NOTE = 'Unknown values are null in JSON and empty CSV cells, not zero. Known zeros are preserved. Best nitro speed is the maximum available absolute MPH across nitro modes when present; it is never fabricated.';
const RECOVERY_NOTE = 'This garageledger-garage-list-1 document is a personal analysis export. It is not a full workspace recovery, Backup JSON, or re-import format.';

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function round1(value) {
  if (!finite(value)) return null;
  return Math.round(value * 10) / 10;
}

function round2(value) {
  if (!finite(value)) return null;
  return Math.round(value * 100) / 100;
}

function roundBestNitro(value) {
  if (!finite(value)) return null;
  const nearest = Math.round(value);
  if (Math.abs(value - nearest) < 0.05) return nearest;
  return round1(value);
}

function textOrNull(value) {
  return typeof value === 'string' && value ? value : null;
}

function integerOrNull(value) {
  return Number.isInteger(value) ? value : null;
}

function epicOrNull(parts, metric) {
  const row = parts?.[metric];
  if (!row || typeof row !== 'object') return null;
  return integerOrNull(row.epic) ?? (row.epic === 0 ? 0 : null);
}

function bestNitroAbsoluteMph(extended) {
  const modes = extended?.nitro_modes;
  if (!Array.isArray(modes) || modes.length === 0) return null;
  let best = null;
  for (const mode of modes) {
    const mph = mode?.absolute_mph;
    if (!finite(mph)) continue;
    if (best == null || mph > best) best = mph;
  }
  return roundBestNitro(best);
}

function topSpeedMph(vehicle) {
  const ground = vehicle?.extended?.ground_top_speed?.value_mph;
  if (finite(ground)) return round1(ground);
  return round1(vehicle?.primary?.top_speed?.value);
}

/**
 * Project one garageledger-export-1 vehicle into a garage-list row.
 * @param {object} vehicle
 * @returns {object}
 */
export function projectGarageListRow(vehicle) {
  const identity = vehicle?.identity ?? {};
  const parts = vehicle?.package?.parts ?? null;
  const rankValue = finite(vehicle?.rank?.value) ? vehicle.rank.value : null;
  const rankTarget = finite(vehicle?.rank?.target) ? vehicle.rank.target : null;
  return {
    class: textOrNull(identity.class),
    car_name_as_visible: textOrNull(identity.name),
    current_rank: rankValue,
    max_rank_as_shown: rankTarget,
    stars: integerOrNull(identity.owned_stars),
    top_speed_mph: topSpeedMph(vehicle),
    acceleration: round2(vehicle?.primary?.acceleration?.value),
    handling: round2(vehicle?.primary?.handling?.value),
    nitro: round2(vehicle?.primary?.nitro?.value),
    best_nitro_speed_mph: bestNitroAbsoluteMph(vehicle?.extended),
    eip_top_speed: epicOrNull(parts, 'top_speed'),
    eip_acceleration: epicOrNull(parts, 'acceleration'),
    eip_handling: epicOrNull(parts, 'handling'),
    eip_nitro: epicOrNull(parts, 'nitro'),
    _sort_car_id: textOrNull(identity.car_id),
  };
}

function classIndex(name) {
  const key = CLASS_ORDER.includes(name) ? name : 'Unknown';
  return CLASS_ORDER.indexOf(key);
}

function compareRows(a, b) {
  const byClass = classIndex(a.class) - classIndex(b.class);
  if (byClass) return byClass;
  const left = finite(a.current_rank) ? a.current_rank : null;
  const right = finite(b.current_rank) ? b.current_rank : null;
  if (left == null && right == null) {
    /* continue to identity */
  } else if (left == null) {
    return 1;
  } else if (right == null) {
    return -1;
  } else if (right !== left) {
    return right - left;
  }
  const idA = a._sort_car_id || '';
  const idB = b._sort_car_id || '';
  if (idA !== idB) return idA < idB ? -1 : 1;
  const nameA = a.car_name_as_visible || '';
  const nameB = b.car_name_as_visible || '';
  if (nameA !== nameB) return nameA < nameB ? -1 : 1;
  return 0;
}

function stripSortKey(row) {
  const {_sort_car_id, ...rest} = row;
  return rest;
}

/**
 * Project and deterministically sort garage-list rows.
 * @param {object[]} vehicles garageledger-export-1 vehicles (includeExtended recommended)
 */
export function projectGarageListRows(vehicles) {
  const rows = (vehicles ?? []).map((vehicle) => projectGarageListRow(vehicle));
  rows.sort(compareRows);
  return rows.map(stripSortKey);
}

/**
 * Build summary_as_shown from exported rows only.
 */
export function buildGarageListSummary(cars = []) {
  const list = Array.isArray(cars) ? cars : [];
  const class_counts = {D: 0, C: 0, B: 0, A: 0, S: 0};
  const names = new Set();
  const ranked = [];
  let cars_with_best_nitro_speed = 0;
  let accelSum = 0;
  let accelCount = 0;

  for (const car of list) {
    const cls = car?.class;
    if (Object.prototype.hasOwnProperty.call(class_counts, cls)) class_counts[cls] += 1;
    if (car?.car_name_as_visible) names.add(car.car_name_as_visible);
    if (finite(car?.current_rank)) ranked.push(car);
    if (finite(car?.best_nitro_speed_mph)) cars_with_best_nitro_speed += 1;
    if (finite(car?.acceleration)) {
      accelSum += car.acceleration;
      accelCount += 1;
    }
  }

  ranked.sort((a, b) => {
    if (b.current_rank !== a.current_rank) return b.current_rank - a.current_rank;
    const id = String(a._sort_car_id || a.car_name_as_visible || '').localeCompare(
      String(b._sort_car_id || b.car_name_as_visible || ''),
    );
    return id;
  });
  const top = ranked.slice(0, 5);

  return {
    total_cars: list.length,
    unique_car_names: names.size,
    top_5_combined_rank: top.reduce((sum, car) => sum + car.current_rank, 0),
    top_5_cars: top.map((car) => car.car_name_as_visible),
    average_acceleration: accelCount ? round2(accelSum / accelCount) : null,
    class_counts,
    cars_with_rank: ranked.length,
    cars_missing_rank: list.length - ranked.length,
    cars_with_best_nitro_speed,
  };
}

export function buildGarageListDocument({cars, meta = {}} = {}) {
  const list = Array.isArray(cars) ? cars : [];
  const summary = buildGarageListSummary(list);
  const title = textOrNull(meta.title)
    ?? `GarageLedger garage list · ${summary.total_cars} vehicles`;
  return {
    schema: GARAGE_LIST_SCHEMA,
    title,
    exported_at: textOrNull(meta.exported_at) ?? new Date().toISOString(),
    scope: meta.scope ?? null,
    source: meta.source ?? null,
    workspace_revision: meta.workspace_revision ?? null,
    workspace_id: meta.workspace_id ?? null,
    summary_as_shown: summary,
    cars: list,
    notes: [RECOVERY_NOTE, MAX_RANK_NOTE, UNKNOWN_NOTE],
  };
}

export function serializeGarageListJson(doc) {
  return JSON.stringify(doc, null, 2);
}

export function buildGarageListCsv(cars = []) {
  const lines = [GARAGE_LIST_COLUMNS.map((name) => escapeCsvCell(name)).join(',')];
  for (const car of cars ?? []) {
    lines.push(GARAGE_LIST_COLUMNS.map((name) => escapeCsvCell(car?.[name] ?? null)).join(','));
  }
  return lines.join('\n');
}
