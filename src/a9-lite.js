/**
 * Adapter for the observed A9Garage public cars_lite payload shape (v1 packed rows).
 * This does not grant redistribution rights; callers must keep raw payloads private
 * and set reuse_authorized only after explicit operator review.
 */
import {reconcileSchedules} from './blueprint-schedule.js';

const CLASSES = ['D', 'C', 'B', 'A', 'S'];

function blk(arr) {
  if (!Array.isArray(arr) || arr.length < 5) return null;
  const [rank, top, acc, hand, nitro] = arr;
  const n = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  // A9Garage lite speed values are km/h on the site; GarageLedger workspace uses mph.
  const kmh = n(top);
  return {
    rank: Number.isInteger(rank) ? rank : (Number.isFinite(rank) ? Math.round(rank) : null),
    top_speed_mph: kmh == null ? null : kmh / 1.609344,
    acceleration: n(acc),
    handling: n(hand),
    nitro: n(nitro),
  };
}

function slugify(brand, model) {
  return `${brand}-${model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function unpackA9Lite(doc) {
  if (!doc || doc.v !== 1 || !Array.isArray(doc.cars)) throw new Error('Unsupported A9Garage cars_lite document');
  const base = doc.img_base || '';
  const oi = doc.oi;
  return doc.cars.map((r, i) => {
    const flags = r[5];
    const brand = r[1];
    const model = r[2];
    const carClass = typeof r[3] === 'number' ? CLASSES[r[3]] : r[3];
    const maxStars = r[4];
    const stock = blk(r[9]);
    const noEip = blk(r[10]);
    const id = r[0];
    const slug = slugify(brand, model);
    return {
      provider_car_id: id,
      car_id: slug,
      name: `${brand} ${model}`.trim(),
      class: carClass,
      max_stars: maxStars,
      blueprint_schedule: reconcileSchedules({maxStars, a9: {bp_string: r[7], bp_total: r[8]}}),
      stock_stats: stock,
      max_stats: null,
      no_eip_stats: noEip,
      evo_supported: !!(flags & 1),
      source_speed_unit: 'km/h',
      source_url: `https://a9garage.pages.dev/car/${slug}`,
      raw_lite: {
        orig_index: oi ? oi[i] : i,
        bp_string: r[7],
        bp_total: r[8],
        img_path: r[6] == null ? null : (typeof r[6] === 'string' ? base + r[6] : r[6]?.[0]),
        flags,
      },
      issues: [],
    };
  });
}
