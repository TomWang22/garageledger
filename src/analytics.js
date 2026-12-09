// Costs are reference prices, not historical spending. Unknown is never zero.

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
export function investmentCoverage(cars, catalog) {
  let referenceComplete = 0;
  let exactComplete = 0;
  let costConflict = 0;
  let stockToMaxSum = 0;
  let stockToMaxKnown = 0;
  let profileToMaxSum = 0;
  let profileToMaxKnown = 0;
  let stockToProfileSum = 0;
  let stockToProfileKnown = 0;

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
    const inv = investment(car, ref);
    if (inv.installed != null) exactComplete++;
  }

  return {
    cars: cars.length,
    reference_schedule_complete: referenceComplete,
    exact_installed_remaining_complete: exactComplete,
    upgrade_cost_conflicts: costConflict,
    stock_to_max: {sum: stockToMaxKnown ? stockToMaxSum : null, known: stockToMaxKnown},
    stock_to_selected_profile: {sum: stockToProfileKnown ? stockToProfileSum : null, known: stockToProfileKnown},
    selected_profile_to_max: {sum: profileToMaxKnown ? profileToMaxSum : null, known: profileToMaxKnown},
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
