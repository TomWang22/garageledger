// Costs are reference prices, not historical spending. Unknown is never zero.
import {goldMaxEpicBlockCode} from './gold-max-config.js';
import {summarizePublishedEndpoints} from './published-endpoint-metrics.js';

function costRows(ref) {
  const rows = ref?.raw?.upgrade_costs ?? ref?.upgrade_costs;
  return Array.isArray(rows) ? rows : null;
}

function scheduleComplete(ref) {
  return ref?.raw?.upgrade_costs_complete === true || ref?.upgrade_costs_complete === true;
}

function safeCredits(row) {
  return Number.isSafeInteger(row?.credits) && row.credits >= 0
    && Number.isInteger(row?.slot) && row.slot >= 1;
}

/** Exact installed/remaining only when every priced slot has a known installed count. */
export function investment(car, ref) {
  const rows = costRows(ref);
  if (!rows?.length) return {installed: null, remaining: null, known: 0, total: 0, knownInstalled: 0, knownRemaining: 0};
  let installed = 0;
  let remaining = 0;
  let known = 0;
  for (const r of rows) {
    const count = car.parts?.[r.metric]?.[r.kind];
    if (!Number.isInteger(count) || count < 0 || !safeCredits(r)) continue;
    known++;
    if (count >= r.slot) installed += r.credits;
    else remaining += r.credits;
  }
  const complete = scheduleComplete(ref);
  return {
    installed: complete && known === rows.length ? installed : null,
    remaining: complete && known === rows.length ? remaining : null,
    known,
    total: rows.length,
    knownInstalled: installed,
    knownRemaining: remaining,
  };
}

/** Reference schedule presence — independent of personal installed parts. */
export function referenceSchedule(ref) {
  const rows = costRows(ref);
  const complete = scheduleComplete(ref) && Array.isArray(rows) && rows.length > 0
    && rows.every(safeCredits);
  return {
    complete,
    slots: Array.isArray(rows) ? rows.length : 0,
    conflicts: (ref?.raw?.conflicts || []).some((c) => c.path === 'upgrade_costs' || c.path === 'upgrade_costs_complete'),
  };
}

/**
 * Stock → maximum reference total (all priced slots). Null when schedule incomplete.
 * Does not invent missing prices as zero.
 */
export function referenceStockToMax(ref) {
  const sched = referenceSchedule(ref);
  if (!sched.complete) return null;
  const rows = costRows(ref);
  return rows.reduce((s, r) => s + r.credits, 0);
}

/**
 * Costs with required_stars > profile (profile → max projection).
 * Null when schedule incomplete. Not exact personal remaining.
 */
export function referenceProfileToMax(ref, profileStars) {
  const sched = referenceSchedule(ref);
  if (!sched.complete) return null;
  if (!Number.isInteger(profileStars) || profileStars < 0) return null;
  const rows = costRows(ref);
  return rows
    .filter((r) => Number.isInteger(r.required_stars) && r.required_stars > profileStars)
    .reduce((s, r) => s + r.credits, 0);
}

/**
 * Costs with required_stars <= profile (stock → selected profile projection).
 */
export function referenceStockToProfile(ref, profileStars) {
  const sched = referenceSchedule(ref);
  if (!sched.complete) return null;
  if (!Number.isInteger(profileStars) || profileStars < 0) return null;
  const rows = costRows(ref);
  return rows
    .filter((r) => Number.isInteger(r.required_stars) && r.required_stars <= profileStars)
    .reduce((s, r) => s + r.credits, 0);
}

/** Separate denominators for Investment UI and reports. */
export function investmentCoverage(cars, catalog, {workspaceEndpointPref = null} = {}) {
  let referenceComplete = 0;
  let exactComplete = 0;
  let costConflict = 0;
  let stockToMaxSum = 0;
  let stockToMaxKnown = 0;
  let profileToMaxSum = 0;
  let profileToMaxKnown = 0;
  let stockToProfileSum = 0;
  let stockToProfileKnown = 0;
  let stockConfigConfirmed = 0;
  let goldMaxConfigConfirmed = 0;
  let noEipConfigConfirmed = 0;
  let selectedProfileConfigConfirmed = 0;
  let manualConfigConfirmed = 0;
  let acceptanceToolingConfirmed = 0;
  let operatorConfirmed = 0;
  let configConfirmedRemainingSum = 0;
  let configConfirmedRemainingKnown = 0;

  for (const car of cars) {
    const ref = catalog?.[car.raw.carId];
    const sched = referenceSchedule(ref);
    if (sched.conflicts && !sched.complete) costConflict++;
    if (sched.complete) {
      referenceComplete++;
      const total = referenceStockToMax(ref);
      if (total != null) {
        stockToMaxSum += total;
        stockToMaxKnown++;
      }
      const profile = Number.isInteger(car.raw.upgStar) ? car.raw.upgStar : 0;
      const toMax = referenceProfileToMax(ref, profile);
      if (toMax != null) {
        profileToMaxSum += toMax;
        profileToMaxKnown++;
      }
      const toProfile = referenceStockToProfile(ref, profile);
      if (toProfile != null) {
        stockToProfileSum += toProfile;
        stockToProfileKnown++;
      }
    }
    const confKind = car.configurationConfirmation?.kind;
    if (confKind === 'user_confirmed_stock_configuration'
      || confKind === 'acceptance_tooling_stock_configuration') {
      stockConfigConfirmed++;
    }
    if (confKind === 'user_confirmed_gold_max_configuration'
      || confKind === 'acceptance_tooling_gold_max_configuration') {
      goldMaxConfigConfirmed++;
    }
    if (confKind === 'user_confirmed_no_eip_configuration'
      || confKind === 'acceptance_tooling_no_eip_configuration') {
      noEipConfigConfirmed++;
    }
    if (confKind === 'user_confirmed_selected_profile_configuration'
      || confKind === 'acceptance_tooling_selected_profile_configuration') {
      selectedProfileConfigConfirmed++;
    }
    if (confKind === 'user_confirmed_manual_configuration'
      || confKind === 'acceptance_tooling_manual_configuration') {
      manualConfigConfirmed++;
    }
    if (typeof confKind === 'string' && confKind.startsWith('acceptance_tooling_')) acceptanceToolingConfirmed++;
    if (typeof confKind === 'string' && confKind.startsWith('user_confirmed_')) operatorConfirmed++;
    const inv = investment(car, ref);
    if (inv.installed != null) {
      exactComplete++;
      if (inv.remaining != null) {
        configConfirmedRemainingSum += inv.remaining;
        configConfirmedRemainingKnown++;
      }
    }
  }

  const publishedEndpoints = summarizePublishedEndpoints(cars, catalog, {workspaceEndpointPref});

  return {
    cars: cars.length,
    published_endpoints: publishedEndpoints,
    reference_schedule_complete: referenceComplete,
    exact_installed_remaining_complete: exactComplete,
    stock_configuration_confirmed: stockConfigConfirmed,
    gold_max_configuration_confirmed: goldMaxConfigConfirmed,
    no_eip_configuration_confirmed: noEipConfigConfirmed,
    selected_profile_configuration_confirmed: selectedProfileConfigConfirmed,
    manual_configuration_confirmed: manualConfigConfirmed,
    acceptance_tooling_configuration_confirmed: acceptanceToolingConfirmed,
    operator_configuration_confirmed: operatorConfirmed,    configuration_confirmed_remaining_credits: {
      sum: configConfirmedRemainingKnown ? configConfirmedRemainingSum : null,
      known: configConfirmedRemainingKnown,
    },
    upgrade_cost_conflicts: costConflict,
    stock_to_max: {sum: stockToMaxKnown ? stockToMaxSum : null, known: stockToMaxKnown},
    stock_to_selected_profile: {sum: stockToProfileKnown ? stockToProfileSum : null, known: stockToProfileKnown},
    selected_profile_to_max: {sum: profileToMaxKnown ? profileToMaxSum : null, known: profileToMaxKnown},
  };
}

/**
 * Currency/part breakdown for configuration-confirmed remaining.
 * Credits come from upgrade_costs; trade coins are not in the acquired schedule → not_applicable.
 */
export function investmentBreakdown(car, ref) {
  const inv = investment(car, ref);
  const rows = costRows(ref);
  const sched = referenceSchedule(ref);
  const confKind = car?.configurationConfirmation?.kind;
  const confirmedConfig = typeof confKind === 'string'
    && (confKind.startsWith('user_confirmed_') || confKind.startsWith('acceptance_tooling_'));
  const basis = inv.remaining != null
    ? (confirmedConfig
      ? 'configuration_confirmed_reference_remaining'
      : 'installed_parts_known_reference_remaining')
    : (sched.complete ? 'installed_parts_incomplete' : 'reference_schedule_incomplete');

  const importRemaining = {common: 0, rare: 0, epic: 0};
  const importInstalled = {common: 0, rare: 0, epic: 0};
  let eipRemaining = 0;
  let eipInstalled = 0;
  let eipTotal = 0;
  if (inv.remaining != null && rows) {
    for (const r of rows) {
      const count = car.parts?.[r.metric]?.[r.kind];
      const installed = Number.isInteger(count) && count >= r.slot;
      if (r.kind === 'common' || r.kind === 'rare' || r.kind === 'epic') {
        if (installed) importInstalled[r.kind]++;
        else importRemaining[r.kind]++;
      }
      if (r.kind === 'epic') {
        eipTotal++;
        if (installed) eipInstalled++;
        else eipRemaining++;
      }
    }
  }

  // Credits stay schedule-priced; EIP applicability counts need known caps at max stars.
  const eipKnown = inv.remaining != null && !goldMaxEpicBlockCode(ref);
  if (inv.remaining != null && !eipKnown) {
    importRemaining.epic = null;
    importInstalled.epic = null;
  }

  return {
    basis,
    credits: {
      installed: inv.installed,
      remaining: inv.remaining,
      known: inv.known,
      total_slots: inv.total,
      status: inv.remaining != null ? 'known' : 'unknown',
    },
    import_parts: {
      remaining: importRemaining,
      installed: importInstalled,
      status: inv.remaining != null ? 'known' : 'unknown',
      note: 'Import-part slot counts from upgrade_costs common/rare/epic rows — separate from credit totals',
    },
    eip: {
      total_applicable: eipKnown ? eipTotal : null,
      installed: eipKnown ? eipInstalled : null,
      remaining: eipKnown ? eipRemaining : null,
      status: eipKnown ? 'known' : 'unknown',
    },
    trade_coin: {
      status: 'not_applicable',
      note: 'Trade-coin costs are not present in acquired ASEC/A9 upgrade_costs schedules',
    },
    note: 'Configuration-confirmed, reference-based remaining — not independently verified spending',
  };
}

export function coverage(cars) {
  return {
    total: cars.length,
    verified: cars.filter((c) => c.status === 'verified').length,
    captured: cars.filter((c) => c.displayCapture?.parsed && c.displayCapture.revision === c.revision).length,
    classified: cars.filter((c) => c.class).length,
    starKnown: cars.filter((c) => c.maxStars != null).length,
  };
}

export function compareSort(cars, key, descending = true) {
  return [...cars].sort((a, b) => {
    const x = a.status === 'verified' ? a.current?.[key] : null;
    const y = b.status === 'verified' ? b.current?.[key] : null;
    return x == null
      ? (y == null ? a.raw.car.localeCompare(b.raw.car) : 1)
      : y == null
        ? -1
        : (descending ? y - x : x - y) || a.raw.car.localeCompare(b.raw.car);
  });
}
