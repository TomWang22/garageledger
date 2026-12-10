function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function identityOf(car) {
  const name = text(car?.raw?.car ?? car?.name);
  const explicitManufacturer = text(car?.manufacturer ?? car?.raw?.manufacturer);
  const explicitModel = text(car?.model ?? car?.raw?.model);
  if (explicitManufacturer || explicitModel) {
    return {name, manufacturer: explicitManufacturer, model: explicitModel};
  }
  const space = name.indexOf(' ');
  if (space === -1) return {name, manufacturer: name, model: ''};
  return {name, manufacturer: name.slice(0, space), model: name.slice(space + 1).trim()};
}

function optionFrom(car, index) {
  const id = text(car?.raw?.carId ?? car?.id);
  if (!id) return null;
  const identity = identityOf(car);
  const owned = car?.raw?.star ?? car?.stars;
  const profile = car?.raw?.upgStar;
  return {
    id,
    name: identity.name,
    class: car?.class ?? null,
    stars: Number.isInteger(owned) ? owned : null,
    maxStars: car?.maxStars ?? null,
    profileStars: Number.isInteger(profile) ? profile : null,
    manufacturer: identity.manufacturer,
    model: identity.model,
    index,
  };
}

/** Lower is a stronger autocomplete match. Null means the query misses. */
function matchRank(option, query) {
  if (!query) return 0;
  const manufacturer = option.manufacturer.toLowerCase();
  const model = option.model.toLowerCase();
  const name = option.name.toLowerCase();
  if (manufacturer === query) return 0;
  if (model === query) return 1;
  if (manufacturer.startsWith(query)) return 2;
  if (model.startsWith(query)) return 3;
  if (manufacturer.includes(query)) return 4;
  if (model.includes(query)) return 5;
  if (name.includes(query)) return 6;
  return null;
}

/**
 * Manufacturer/model autocomplete options.
 * Empty queries return every identifiable car, sorted by name.
 * Ties keep input order.
 */
export function filterVehicleOptions(cars, query) {
  const needle = text(query).toLowerCase();
  const ranked = [];
  (cars || []).forEach((car, index) => {
    const option = optionFrom(car, index);
    if (!option) return;
    const rank = matchRank(option, needle);
    if (rank == null) return;
    ranked.push({option, rank});
  });
  ranked.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const byName = a.option.name.localeCompare(b.option.name, undefined, {sensitivity: 'base'});
    if (byName !== 0) return byName;
    return a.option.index - b.option.index;
  });
  return ranked.map(({option}) => {
    const {index, ...rest} = option;
    return rest;
  });
}

/** Keep selector positions, including a trailing empty slot from Add vehicle. New ids fill empty slots, then append. Clearing the selection leaves `minimum` blanks. */
export function reconcileSlots(slots, selection, {minimum = 2} = {}) {
  const ids = (selection || []).filter(Boolean);
  const selected = new Set(ids);
  const next = (slots || []).map((id) => (id && selected.has(id) ? id : null));
  const placed = new Set(next.filter(Boolean));
  if (!ids.length) return Array.from({length: minimum}, () => null);
  for (const id of ids) {
    if (placed.has(id)) continue;
    const empty = next.indexOf(null);
    if (empty === -1) next.push(id);
    else next[empty] = id;
    placed.add(id);
  }
  while (next.length < minimum) next.push(null);
  return next;
}

/** Extra selectors are removed. The default pair is cleared in place. */
export function removeSlot(slots, index, {minimum = 2} = {}) {
  const next = (slots || []).slice();
  if (index < 0 || index >= next.length) return next;
  if (next.length > minimum) {
    next.splice(index, 1);
    return next;
  }
  next[index] = null;
  return next;
}

/**
 * Keep the baseline when it is still selected.
 * Otherwise the first remaining car in garage order, then selection order.
 */
export function stableBaseline(baselineId, ids, cars) {
  const selected = (ids || []).filter(Boolean);
  const idSet = new Set(selected);
  const garageOrder = (cars || [])
    .map((car) => car?.raw?.carId ?? car?.id)
    .filter((id) => idSet.has(id));
  const order = garageOrder.length ? garageOrder : selected;
  if (baselineId && order.includes(baselineId)) return baselineId;
  return order[0] || '';
}

/**
 * Highlight index after a query edit.
 * The selected name lists every car, so the highlight stays on that car instead of index 0.
 */
export function activeIndexForQuery(options, query, selectedName, selectedId) {
  if (query === selectedName && selectedId) {
    const index = (options || []).findIndex((option) => option.id === selectedId);
    if (index >= 0) return index;
  }
  return 0;
}

/**
 * Enter commits the highlighted option.
 * Retyping the current name leaves the unfiltered list with index 0 on the first car.
 * That keypress keeps the current car unless the highlight was moved with the arrows.
 */
export function optionOnEnter({
  query,
  selectedName,
  selectedId,
  options,
  activeIndex,
  arrowNavigated = false,
}) {
  if (!Array.isArray(options) || options.length === 0 || activeIndex < 0) return null;
  const highlighted = options[Math.min(activeIndex, options.length - 1)];
  if (query === selectedName && !arrowNavigated) {
    const current = options.find((option) => option.id === selectedId);
    if (current) return current;
  }
  return highlighted;
}
