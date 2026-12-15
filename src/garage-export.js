/**
 * Personal analysis export. Performance numbers come only from
 * resolvePerformanceSnapshot. Every field is copied from an allowlist —
 * workspace, catalog, and provider objects are never cloned and redacted.
 */
import {investment} from './analytics.js';
import {CLASS_ORDER} from './class-colors.js';
import {resolveCompletionTone} from './collection-card-summary.js';
import {resolveInstalledBuild} from './installed-build.js';
import {equippedForEvaluator, isEvoConfigurationIncomplete} from './evo-configuration.js';
import {readExplicitPerformanceSource} from './performance-source.js';
import {ownedStarTargetStats, resolveConfigurationCompletion} from './performance-progress.js';
import {resolvePerformanceSnapshot} from './resolved-performance.js';
import {resolveEffectiveEndpointProvider} from './standard-endpoint-preference.js';

export const EXPORT_SCHEMA = 'garageledger-export-1';
export const EXPORT_SCOPES = Object.freeze(['roster', 'unlocked', 'filtered', 'selection']);
export const EXPORT_SOURCES = Object.freeze(['working_copy', 'durable']);
export const EXPORT_FORMATS = Object.freeze(['json', 'csv', 'print']);

const PART_METRICS = Object.freeze(['top_speed', 'acceleration', 'handling', 'nitro']);
const PART_KINDS = Object.freeze(['stage', 'common', 'rare', 'epic']);
const NITRO_MODE_SLUGS = Object.freeze([
  ['nitro', 'normal'],
  ['explosive', 'triple_tap'],
  ['perfect', 'perfect'],
  ['shock', 'shockwave'],
]);
const VALUE_AVAILABILITY = new Set(['calculated', 'estimated', 'manual', 'imported']);
const RECOVERY_NOTE = 'This garageledger-export-1 document is a personal analysis export. It is not a full workspace recovery or re-import format unless an importer has been tested against this schema.';
const UNKNOWN_NOTE = 'Unknown values are null, not zero. Reference-only readings are not calculated absolutes and gold-max is not substituted for installed performance.';

const BASE_CSV_COLUMNS = Object.freeze([
  'car_id', 'name', 'class', 'owned_stars', 'max_stars', 'locked',
  'package_kind', 'package_profile', 'package_endpoint', 'installed_profile',
  'completion_tone', 'completion_label',
  'performance_source', 'snapshot_source',
  'top_speed_mph', 'top_speed_availability', 'top_speed_provenance',
  'acceleration', 'acceleration_availability', 'acceleration_provenance',
  'handling', 'handling_availability', 'handling_provenance',
  'nitro', 'nitro_availability', 'nitro_provenance',
  'rank', 'rank_availability', 'rank_provenance', 'rank_target', 'rank_target_stars', 'rank_target_availability',
  'top_speed_stage', 'top_speed_common', 'top_speed_rare', 'top_speed_epic',
  'acceleration_stage', 'acceleration_common', 'acceleration_rare', 'acceleration_epic',
  'handling_stage', 'handling_common', 'handling_rare', 'handling_epic',
  'nitro_stage', 'nitro_common', 'nitro_rare', 'nitro_epic',
  'investment_installed_credits', 'investment_remaining_credits',
  'investment_known_installed_credits', 'investment_known_remaining_credits',
  'investment_known_slots', 'investment_total_slots',
  'blueprint_balance', 'blueprint_observed_stars', 'blueprint_recorded_at', 'blueprint_provenance', 'blueprint_key_owned',
  'evo_active_mode', 'evo_provider', 'evo_release_id', 'evo_incomplete', 'evo_archetype',
]);

const EXTENDED_CSV_COLUMNS = Object.freeze([
  'ground_top_speed_mph', 'ground_top_speed_availability', 'ground_top_speed_provenance',
  'maximum_air_speed_mph', 'maximum_air_speed_availability', 'maximum_air_speed_provenance',
  'corrected_real_air_mph', 'corrected_real_air_availability', 'corrected_real_air_provenance',
  ...NITRO_MODE_SLUGS.flatMap(([, slug]) => [
    `nitro_mode_${slug}_mph`,
    `nitro_mode_${slug}_availability`,
    `nitro_mode_${slug}_provenance`,
    `nitro_mode_${slug}_boost_mph`,
    `nitro_mode_${slug}_gold_max_mph`,
    `nitro_mode_${slug}_evo_delta_mph`,
  ]),
]);

export const CSV_COLUMNS = Object.freeze([...BASE_CSV_COLUMNS, ...EXTENDED_CSV_COLUMNS]);
const EXTENDED_COLUMN_SET = new Set(EXTENDED_CSV_COLUMNS);

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function integerOrNull(value) {
  return Number.isInteger(value) ? value : null;
}

function textOrNull(value) {
  return typeof value === 'string' && value ? value : null;
}

function allowedValue(availability, value) {
  return VALUE_AVAILABILITY.has(availability) && finite(value) ? value : null;
}

function classNameOf(car, reference) {
  return textOrNull(car?.class) || textOrNull(car?.raw?.class) || textOrNull(reference?.class);
}

function allowlistedParts(parts) {
  if (!parts || typeof parts !== 'object') return null;
  const metrics = {};
  let recorded = false;
  for (const metric of PART_METRICS) {
    const row = parts[metric];
    if (!row || typeof row !== 'object') {
      metrics[metric] = null;
      continue;
    }
    recorded = true;
    metrics[metric] = {
      stage: finite(row.stage) ? row.stage : null,
      common: finite(row.common) ? row.common : null,
      rare: finite(row.rare) ? row.rare : null,
      epic: finite(row.epic) ? row.epic : null,
    };
  }
  return recorded ? metrics : null;
}

function speedExport(metric) {
  const availability = metric?.availability ?? 'unavailable';
  return {
    value_mph: allowedValue(availability, metric?.valueMph),
    availability,
    provenance: textOrNull(metric?.provenance),
    note: textOrNull(metric?.note),
  };
}

function nitroExport(row) {
  const availability = row?.availability ?? 'unavailable';
  const calculated = availability === 'calculated';
  return {
    mode: row?.mode ?? null,
    label: textOrNull(row?.label),
    absolute_mph: allowedValue(availability, row?.absoluteMph),
    boost_over_ground_mph: allowedValue(availability, row?.boostOverGroundMph),
    // Gold-max baseline / EVO Δ only apply to calculated EVO rows — not manual corrections.
    gold_max_mph: calculated && finite(row?.goldMaxMph) ? row.goldMaxMph : null,
    evo_delta_mph: calculated && finite(row?.evoDeltaMph) ? row.evoDeltaMph : null,
    availability,
    note: textOrNull(row?.note),
  };
}

function primaryExport(row, rawValue) {
  const availability = row?.availability ?? 'unavailable';
  return {
    value: allowedValue(availability, rawValue),
    availability,
    provenance: textOrNull(row?.provenance),
  };
}

function dynamicByKey(snapshot) {
  return Object.fromEntries((snapshot?.metrics?.dynamics ?? []).map((row) => [row.key, row]));
}

function rankExport(snapshot, installed, {reference = null, selectedProvider = null} = {}) {
  const row = dynamicByKey(snapshot).rank;
  const availability = row?.availability ?? 'unavailable';
  const value = allowedValue(availability, row?.value);
  const targetStats = ownedStarTargetStats(installed, {reference, selectedProvider});
  const target = finite(targetStats?.rank) ? targetStats.rank : null;
  return {
    value,
    availability,
    provenance: value == null ? null : (availability === 'manual' ? 'Manual' : availability === 'imported' ? 'Imported' : availability === 'estimated' ? 'Estimated' : textOrNull(row?.note) || 'Calculated'),
    target,
    target_stars: integerOrNull(installed?.owned),
    target_availability: target == null ? 'unavailable' : 'reference',
  };
}

function evoExport(car, snapshot, {includeExtended}) {
  const config = car?.evo_configuration;
  if (!config || typeof config !== 'object') return null;
  const dynamics = dynamicByKey(snapshot);
  const archetype = dynamics.archetype;
  const archetypeAvailability = archetype?.availability ?? 'unavailable';
  const selection = config.reference_selection;
  const deltas = [];
  if (includeExtended) {
    for (const row of snapshot?.metrics?.dynamics ?? []) {
      if (row?.availability !== 'calculated' || !finite(row.delta)) continue;
      deltas.push({key: row.key, delta: row.delta, availability: 'calculated'});
    }
  }
  return {
    active_mode: config.active_mode === 'standard' || config.active_mode === 'evo' ? config.active_mode : null,
    provider: textOrNull(snapshot?.provider),
    release_id: textOrNull(selection?.release_id),
    incomplete: isEvoConfigurationIncomplete(config),
    equipped: equippedForEvaluator(config),
    archetype: {
      value: VALUE_AVAILABILITY.has(archetypeAvailability) && archetype?.value != null ? archetype.value : null,
      availability: archetypeAvailability,
    },
    ...(includeExtended ? {deltas} : {}),
  };
}

function investmentExport(car, reference) {
  const money = investment(car, reference);
  return {
    installed_credits: money.installed,
    remaining_credits: money.remaining,
    known_installed_credits: money.knownInstalled,
    known_remaining_credits: money.knownRemaining,
    known_slots: money.known,
    total_slots: money.total,
  };
}

function blueprintExport(car) {
  const inventory = car?.blueprintInventory;
  if (!inventory || typeof inventory !== 'object') {
    return {
      balance: null,
      observed_stars: null,
      recorded_at: null,
      provenance: null,
      key_owned: null,
      observed_locked: null,
      availability: 'unavailable',
    };
  }
  return {
    balance: Number.isSafeInteger(inventory.balance) ? inventory.balance : null,
    observed_stars: integerOrNull(inventory.observedStars),
    recorded_at: textOrNull(inventory.recordedAt),
    provenance: textOrNull(inventory.provenance),
    key_owned: typeof inventory.keyOwned === 'boolean' ? inventory.keyOwned : null,
    observed_locked: typeof car.blueprintInventoryObservedLocked === 'boolean' ? car.blueprintInventoryObservedLocked : null,
    availability: 'recorded',
  };
}

export function selectExportCars({scope, cars = [], filteredCars = null, selectionIds = []} = {}) {
  switch (scope) {
    case 'roster': {
      const selected = cars.filter((car) => car?.active);
      return selected.length ? {cars: selected, emptyReason: null} : {cars: [], emptyReason: 'roster_empty'};
    }
    case 'unlocked': {
      // Match Collection / workspace-copy: live unlocked cars only (active && !locked).
      const selected = cars.filter((car) => car?.active && car?.raw?.locked !== true);
      return selected.length ? {cars: selected, emptyReason: null} : {cars: [], emptyReason: 'unlocked_empty'};
    }
    case 'filtered': {
      if (!Array.isArray(filteredCars)) return {cars: [], emptyReason: 'filtered_unavailable'};
      if (!filteredCars.length) return {cars: [], emptyReason: 'filtered_empty'};
      return {cars: filteredCars, emptyReason: null};
    }
    case 'selection': {
      const ids = new Set(selectionIds ?? []);
      if (!ids.size) return {cars: [], emptyReason: 'selection_empty'};
      // Ignore stale Compare IDs for soft-removed (inactive) cars.
      const selected = cars.filter((car) => car?.active && ids.has(car?.raw?.carId));
      return selected.length ? {cars: selected, emptyReason: null} : {cars: [], emptyReason: 'selection_empty'};
    }
    default: {
      const unknown = scope;
      throw new Error('Unknown export scope: ' + unknown);
    }
  }
}

export function resolveExportState({
  source,
  workingCopy,
  durableState = null,
  durableAvailable = false,
  durableRevision = null,
} = {}) {
  switch (source) {
    case 'working_copy':
      if (!workingCopy) return {ok: false, reason: 'working_copy_unavailable'};
      return {ok: true, state: workingCopy, source: 'working_copy', revision: null};
    case 'durable':
      if (!durableAvailable || !durableState) {
        return {ok: false, reason: !durableAvailable ? 'durable_unavailable' : 'durable_missing'};
      }
      return {ok: true, state: durableState, source: 'durable', revision: durableRevision ?? null};
    default: {
      const unknown = source;
      throw new Error('Unknown export source: ' + unknown);
    }
  }
}

/**
 * @param {object} car
 * @param {object} catalog reference catalog keyed by car id
 * @param {{estimateEnabled?: boolean, workspaceEndpointPref?: string|null, includeExtended?: boolean, includeInvestment?: boolean, includeBlueprints?: boolean}} [options]
 */
export function buildExportVehicle(car, catalog = {}, {
  estimateEnabled = false,
  workspaceEndpointPref = null,
  includeExtended = true,
  includeInvestment = true,
  includeBlueprints = true,
  standardExtendedDocument = null,
} = {}) {
  const carId = textOrNull(car?.raw?.carId);
  const reference = carId ? catalog?.[carId] ?? null : null;
  const snapshot = resolvePerformanceSnapshot(car, catalog, {
    surface: 'collection',
    estimateEnabled: estimateEnabled === true,
    workspaceEndpointPref,
    standardExtendedDocument,
  });
  const installed = resolveInstalledBuild(car, reference);
  const maxStars = integerOrNull(car?.maxStars) ?? integerOrNull(reference?.max_stars);
  // Match Collection card tone: package completion ignores the EVO-active flag.
  // EVO Tuned remains additive via vehicle.evo (active_mode / equipped / deltas).
  const completionInfo = resolveConfigurationCompletion(installed, {
    evoActive: false,
    maxStars,
  });
  const tone = resolveCompletionTone(completionInfo, {owned: installed?.owned ?? null, maxStars});
  const dynamics = dynamicByKey(snapshot);
  const ground = snapshot?.metrics?.groundTopSpeed;
  const selectedProvider = resolveEffectiveEndpointProvider(car, workspaceEndpointPref).selectedProvider;
  const vehicle = {
    identity: {
      car_id: carId,
      name: textOrNull(car?.raw?.car),
      class: classNameOf(car, reference),
      owned_stars: integerOrNull(car?.raw?.star),
      max_stars: maxStars,
      locked: car?.raw?.locked === true,
    },
    package: {
      kind: textOrNull(installed?.kind),
      package_profile: integerOrNull(installed?.packageProfile),
      owned_stars: integerOrNull(installed?.owned),
      installed_profile: finite(installed?.installedProfileForCalc) || installed?.installedProfileForCalc === 'custom'
        ? installed.installedProfileForCalc
        : null,
      package_endpoint: textOrNull(installed?.packageEndpoint),
      parts: allowlistedParts(car?.parts),
    },
    completion: {
      tone: tone.tone,
      label: tone.label,
      kind: completionInfo.kind,
    },
    performance_source: {
      recorded: readExplicitPerformanceSource(car),
      snapshot: textOrNull(snapshot?.source) ?? 'unavailable',
    },
    rank: rankExport(snapshot, installed, {reference, selectedProvider}),
    primary: {
      top_speed: primaryExport(ground, ground?.valueMph),
      acceleration: primaryExport(dynamics.acceleration_ground, dynamics.acceleration_ground?.value),
      handling: primaryExport(dynamics.handling, dynamics.handling?.value),
      nitro: primaryExport(dynamics.nitro_basic, dynamics.nitro_basic?.value),
    },
  };
  if (includeExtended) {
    vehicle.extended = {
      ground_top_speed: speedExport(ground),
      maximum_air_speed: speedExport(snapshot?.metrics?.maximumAirSpeed),
      corrected_real_air: speedExport(snapshot?.metrics?.correctedRealAir),
      nitro_modes: (snapshot?.metrics?.nitroModes ?? []).map(nitroExport),
    };
    const pub = snapshot?.publishedGoldMaxReference;
    if (pub) {
      vehicle.published_gold_max_reference = {
        available: pub.available === true,
        provider: textOrNull(pub.provider),
        package_context: textOrNull(pub.packageContext),
        provenance: textOrNull(pub.provenance),
        release_id: textOrNull(pub.releaseId),
        source_fingerprint: textOrNull(pub.sourceFingerprint),
        withheld_due_to_disagreement: pub.withheldDueToDisagreement === true,
        boost_compatible: pub.boostCompatible === true,
        maximum_air_speed_mph: finite(pub.maximumAirSpeedMph) ? pub.maximumAirSpeedMph : null,
        maximum_air_speed_kmh: finite(pub.maximumAirSpeedKmh) ? pub.maximumAirSpeedKmh : null,
        nitro_modes: (pub.nitroModes || []).map((row) => ({
          mode: row.mode,
          absolute_mph: finite(row.absoluteMph) ? row.absoluteMph : null,
          absolute_kmh: finite(row.absoluteKmh) ? row.absoluteKmh : null,
          availability: textOrNull(row.availability),
        })),
        note: textOrNull(pub.note),
      };
    }
  }
  const evo = evoExport(car, snapshot, {includeExtended});
  if (evo) vehicle.evo = evo;
  if (includeInvestment) vehicle.investment = investmentExport(car, reference);
  if (includeBlueprints) vehicle.blueprints = blueprintExport(car);
  return vehicle;
}

export function buildExportDocument({vehicles, meta = {}} = {}) {
  const list = Array.isArray(vehicles) ? vehicles : [];
  const notes = [RECOVERY_NOTE, UNKNOWN_NOTE];
  if (meta.source === 'working_copy' && meta.dirty === true) {
    notes.push('Exported from the browser working copy, which has unsaved edits. This export does not save the workspace.');
  }
  return {
    schema: EXPORT_SCHEMA,
    exported_at: textOrNull(meta.exported_at) ?? new Date().toISOString(),
    scope: meta.scope ?? null,
    source: meta.source ?? null,
    workspace_revision: meta.workspace_revision ?? null,
    workspace_id: meta.workspace_id ?? null,
    vehicle_count: list.length,
    include_extended: meta.include_extended === true,
    vehicles: list,
    notes,
  };
}

export function serializeExportJson(doc) {
  return JSON.stringify(doc, null, 2);
}

export function escapeCsvCell(value) {
  if (value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value !== 'string') return '';
  let text = value;
  // Guard formula injection on the first character and after leading whitespace
  // (spreadsheets often trim). Do not rewrite signed numeric literals like -7.00.
  const trimmed = text.trimStart();
  const signedNumber = /^[+-]?(?:\d+\.\d+|\d+)$/.test(trimmed);
  if (!signedNumber && (/^[=+\-@\t\r]/.test(text) || /^[=+\-@]/.test(trimmed))) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function partField(parts, metric, kind) {
  const row = parts?.[metric];
  if (!row) return null;
  return row[kind] ?? null;
}

function nitroMode(vehicle, mode) {
  return (vehicle?.extended?.nitro_modes ?? []).find((row) => row.mode === mode) ?? null;
}

function csvField(vehicle, column) {
  const identity = vehicle?.identity ?? {};
  const pack = vehicle?.package ?? {};
  const primary = vehicle?.primary ?? {};
  const rank = vehicle?.rank ?? {};
  const extended = vehicle?.extended ?? {};
  const money = vehicle?.investment ?? {};
  const blueprints = vehicle?.blueprints ?? {};
  const evo = vehicle?.evo ?? {};
  switch (column) {
    case 'car_id': return identity.car_id ?? null;
    case 'name': return identity.name ?? null;
    case 'class': return identity.class ?? null;
    case 'owned_stars': return identity.owned_stars ?? null;
    case 'max_stars': return identity.max_stars ?? null;
    case 'locked': return identity.locked ?? null;
    case 'package_kind': return pack.kind ?? null;
    case 'package_profile': return pack.package_profile ?? null;
    case 'package_endpoint': return pack.package_endpoint ?? null;
    case 'installed_profile': return pack.installed_profile ?? null;
    case 'completion_tone': return vehicle?.completion?.tone ?? null;
    case 'completion_label': return vehicle?.completion?.label ?? null;
    case 'performance_source': return vehicle?.performance_source?.recorded ?? null;
    case 'snapshot_source': return vehicle?.performance_source?.snapshot ?? null;
    case 'top_speed_mph': return primary.top_speed?.value ?? null;
    case 'top_speed_availability': return primary.top_speed?.availability ?? null;
    case 'top_speed_provenance': return primary.top_speed?.provenance ?? null;
    case 'acceleration': return primary.acceleration?.value ?? null;
    case 'acceleration_availability': return primary.acceleration?.availability ?? null;
    case 'acceleration_provenance': return primary.acceleration?.provenance ?? null;
    case 'handling': return primary.handling?.value ?? null;
    case 'handling_availability': return primary.handling?.availability ?? null;
    case 'handling_provenance': return primary.handling?.provenance ?? null;
    case 'nitro': return primary.nitro?.value ?? null;
    case 'nitro_availability': return primary.nitro?.availability ?? null;
    case 'nitro_provenance': return primary.nitro?.provenance ?? null;
    case 'rank': return rank.value ?? null;
    case 'rank_availability': return rank.availability ?? null;
    case 'rank_provenance': return rank.provenance ?? null;
    case 'rank_target': return rank.target ?? null;
    case 'rank_target_stars': return rank.target_stars ?? null;
    case 'rank_target_availability': return rank.target_availability ?? null;
    case 'investment_installed_credits': return money.installed_credits ?? null;
    case 'investment_remaining_credits': return money.remaining_credits ?? null;
    case 'investment_known_installed_credits': return money.known_installed_credits ?? null;
    case 'investment_known_remaining_credits': return money.known_remaining_credits ?? null;
    case 'investment_known_slots': return money.known_slots ?? null;
    case 'investment_total_slots': return money.total_slots ?? null;
    case 'blueprint_balance': return blueprints.balance ?? null;
    case 'blueprint_observed_stars': return blueprints.observed_stars ?? null;
    case 'blueprint_recorded_at': return blueprints.recorded_at ?? null;
    case 'blueprint_provenance': return blueprints.provenance ?? null;
    case 'blueprint_key_owned': return blueprints.key_owned ?? null;
    case 'evo_active_mode': return evo.active_mode ?? null;
    case 'evo_provider': return evo.provider ?? null;
    case 'evo_release_id': return evo.release_id ?? null;
    case 'evo_incomplete': return evo.incomplete ?? null;
    case 'evo_archetype': return evo.archetype?.value ?? null;
    case 'ground_top_speed_mph': return extended.ground_top_speed?.value_mph ?? null;
    case 'ground_top_speed_availability': return extended.ground_top_speed?.availability ?? null;
    case 'ground_top_speed_provenance': return extended.ground_top_speed?.provenance ?? null;
    case 'maximum_air_speed_mph': return extended.maximum_air_speed?.value_mph ?? null;
    case 'maximum_air_speed_availability': return extended.maximum_air_speed?.availability ?? null;
    case 'maximum_air_speed_provenance': return extended.maximum_air_speed?.provenance ?? null;
    case 'corrected_real_air_mph': return extended.corrected_real_air?.value_mph ?? null;
    case 'corrected_real_air_availability': return extended.corrected_real_air?.availability ?? null;
    case 'corrected_real_air_provenance': return extended.corrected_real_air?.provenance ?? null;
    default:
      break;
  }
  for (const metric of PART_METRICS) {
    for (const kind of PART_KINDS) {
      if (column === `${metric}_${kind}`) return partField(pack.parts, metric, kind);
    }
  }
  for (const [mode, slug] of NITRO_MODE_SLUGS) {
    const row = nitroMode(vehicle, mode);
    switch (column) {
      case `nitro_mode_${slug}_mph`: return row?.absolute_mph ?? null;
      case `nitro_mode_${slug}_availability`: return row?.availability ?? null;
      case `nitro_mode_${slug}_provenance`: return row?.note ?? null;
      case `nitro_mode_${slug}_boost_mph`: return row?.boost_over_ground_mph ?? null;
      case `nitro_mode_${slug}_gold_max_mph`: return row?.gold_max_mph ?? null;
      case `nitro_mode_${slug}_evo_delta_mph`: return row?.evo_delta_mph ?? null;
      default:
        break;
    }
  }
  const unknown = column;
  throw new Error('Unknown export CSV column: ' + unknown);
}

export function buildExportCsv(vehicles, {includeExtended = false} = {}) {
  const columns = includeExtended ? CSV_COLUMNS : CSV_COLUMNS.filter((name) => !EXTENDED_COLUMN_SET.has(name));
  const lines = [columns.map((name) => escapeCsvCell(name)).join(',')];
  for (const vehicle of vehicles ?? []) {
    lines.push(columns.map((name) => escapeCsvCell(csvField(vehicle, name))).join(','));
  }
  return lines.join('\n');
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function classIndex(name) {
  const key = CLASS_ORDER.includes(name) ? name : 'Unknown';
  return CLASS_ORDER.indexOf(key);
}

function sortForPrint(vehicles) {
  return vehicles.slice().sort((a, b) => {
    const byClass = classIndex(a?.identity?.class) - classIndex(b?.identity?.class);
    if (byClass) return byClass;
    const left = finite(a?.rank?.value) ? a.rank.value : null;
    const right = finite(b?.rank?.value) ? b.rank.value : null;
    if (left == null && right == null) return 0;
    if (left == null) return 1;
    if (right == null) return -1;
    return right - left;
  });
}

function metricText(metric) {
  if (finite(metric?.value)) return escapeHtml(String(metric.value));
  return escapeHtml(metric?.availability || 'unavailable');
}

function speedText(metric) {
  if (finite(metric?.value_mph)) return escapeHtml(String(metric.value_mph));
  return escapeHtml(metric?.availability || 'unavailable');
}

export function buildExportPrintHtml(vehicles, meta = {}) {
  const includeExtended = meta.includeExtended === true || meta.include_extended === true;
  const ordered = sortForPrint(vehicles ?? []);
  const groups = [];
  for (const vehicle of ordered) {
    const name = CLASS_ORDER.includes(vehicle?.identity?.class) ? vehicle.identity.class : 'Unknown';
    const last = groups.at(-1);
    if (!last || last.name !== name) groups.push({name, vehicles: [vehicle]});
    else last.vehicles.push(vehicle);
  }
  const tables = groups.map((group) => {
    const rows = group.vehicles.map((vehicle) => `<tr data-car-id="${escapeHtml(vehicle?.identity?.car_id ?? '')}">
      <td>${escapeHtml(vehicle?.identity?.name ?? '')}</td>
      <td>${escapeHtml(vehicle?.identity?.owned_stars ?? '—')}</td>
      <td>${metricText(vehicle?.rank)}</td>
      <td>${metricText(vehicle?.primary?.top_speed)}</td>
      <td>${metricText(vehicle?.primary?.acceleration)}</td>
      <td>${metricText(vehicle?.primary?.handling)}</td>
      <td>${metricText(vehicle?.primary?.nitro)}</td>
      <td>${escapeHtml(vehicle?.completion?.label ?? '')}</td>
    </tr>`).join('');
    return `<section><h2>Class ${escapeHtml(group.name)}</h2>
      <table>
        <thead><tr><th>Car</th><th>Stars</th><th>Rank</th><th>Top speed (mph)</th><th>Acceleration</th><th>Handling</th><th>Nitro</th><th>Completion</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
  }).join('');
  const detailed = includeExtended ? `<section><h2>Detailed speed and nitro</h2>${ordered.map((vehicle) => {
    const extended = vehicle?.extended;
    const modes = (extended?.nitro_modes ?? []).map((row) => `<tr>
      <td>${escapeHtml(row.label || row.mode || '')}</td>
      <td>${speedText({value_mph: row.absolute_mph, availability: row.availability})}</td>
      <td>${escapeHtml(row.availability || 'unavailable')}</td>
      <td>${finite(row.boost_over_ground_mph) ? escapeHtml(String(row.boost_over_ground_mph)) : '—'}</td>
      <td>${finite(row.gold_max_mph) ? escapeHtml(String(row.gold_max_mph)) : '—'}</td>
      <td>${finite(row.evo_delta_mph) ? escapeHtml(String(row.evo_delta_mph)) : '—'}</td>
    </tr>`).join('');
    return `<h3>${escapeHtml(vehicle?.identity?.name ?? vehicle?.identity?.car_id ?? 'Vehicle')}</h3>
      <p>Ground top speed: ${speedText(extended?.ground_top_speed)}. Maximum air speed: ${speedText(extended?.maximum_air_speed)}. Corrected real air: ${speedText(extended?.corrected_real_air)}.</p>
      <table>
        <thead><tr><th>Nitro mode</th><th>Absolute mph</th><th>Availability</th><th>Boost over ground mph</th><th>Gold-max mph</th><th>EVO delta mph</th></tr></thead>
        <tbody>${modes}</tbody>
      </table>`;
  }).join('')}</section>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>GarageLedger export</title>
  <style>
    body { font-family: sans-serif; color: #172033; }
    table { border-collapse: collapse; width: 100%; margin: 0 0 16px; }
    th, td { border: 1px solid #c5ceda; padding: 4px 6px; font-size: 12px; text-align: left; vertical-align: top; }
    thead { display: table-header-group; }
    h1, h2, h3 { break-after: avoid; }
    @media print {
      thead { display: table-header-group; }
      tr, h2, h3 { break-inside: avoid; }
      table { page-break-inside: auto; }
    }
  </style>
</head>
<body>
  <h1>GarageLedger export</h1>
  <p>Print / Save as PDF using the browser. This page is not a generated PDF file.</p>
  <p>Date ${escapeHtml(meta.exported_at ?? '')}. Source ${escapeHtml(meta.source ?? '')}. Scope ${escapeHtml(meta.scope ?? '')}. Vehicles ${escapeHtml(String(ordered.length))}. Detailed speed and nitro ${includeExtended ? 'on' : 'off'}.</p>
  ${tables}
  ${detailed}
</body>
</html>`;
}

export function downloadBlob(content, filename, mime) {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return {ok: false, reason: 'unavailable'};
  }
  const blob = new Blob([content], {type: mime || 'application/octet-stream'});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch { /* already revoked */ }
  }, 1000);
  return {ok: true, filename};
}

export function openPrintReport(html) {
  if (typeof window === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return {ok: false, reason: 'unavailable'};
  }
  const blob = new Blob([html], {type: 'text/html'});
  const url = URL.createObjectURL(blob);
  // 'noopener' in the features string makes some browsers return null even when the
  // window opened, which is indistinguishable from a blocked popup.
  const popup = typeof window.open === 'function' ? window.open(url, '_blank') : null;
  if (!popup) {
    try { URL.revokeObjectURL(url); } catch { /* already revoked */ }
    return {ok: false, reason: 'popup_blocked'};
  }
  try { popup.opener = null; } catch { /* already severed */ }
  const revoke = () => {
    try { URL.revokeObjectURL(url); } catch { /* already revoked */ }
  };
  if (typeof popup.addEventListener === 'function') {
    popup.addEventListener('load', () => {
      try {
        popup.focus?.();
        popup.print?.();
      } catch { /* the browser print dialog is optional */ }
      setTimeout(revoke, 1000);
    });
  }
  setTimeout(revoke, 60000);
  return {ok: true};
}
