/**
 * Adapter for A9Garage api_rank.json records (pr / rk).
 * Emits informational rank_reference (+ rank_effects). Never sets rank_validated.
 * Does not grant redistribution rights; callers must keep raw provider JSON private.
 */
import {attributes} from './quick-config.js';

const KINDS = ['common', 'rare', 'epic'];

export function validPr(pr) {
  return Array.isArray(pr) && pr.length === 4
    && pr.every((row) => Array.isArray(row) && row.length === 3 && row.every((n) => Number.isInteger(n) && n >= 0));
}

export function validRk(rk) {
  return Array.isArray(rk) && rk.length > 0
    && rk.every((row) => Array.isArray(row) && row.length === 4 && row.every((n) => Number.isInteger(n) && n >= 0));
}

function endpointReconcile({pr, noEipRank, goldRank, maxEpicByAttr}) {
  if (!Number.isInteger(noEipRank) || !Number.isInteger(goldRank) || !maxEpicByAttr) return 'insufficient';
  let sum = 0;
  for (let i = 0; i < attributes.length; i += 1) {
    const cap = maxEpicByAttr[attributes[i]];
    if (!Number.isInteger(cap) || cap < 0) return 'insufficient';
    sum += pr[i][2] * cap;
  }
  return noEipRank + sum === goldRank ? 'exact' : 'mismatch';
}

/**
 * @param {{rk: unknown, pr: unknown}} record
 * @param {{
 *   carId: string,
 *   name: string,
 *   sourceUrl: string,
 *   providerCarId: number,
 *   noEipRank?: number|null,
 *   goldRank?: number|null,
 *   maxEpicByAttr?: Record<string, number>|null,
 * }} meta
 */
export function parseA9RankRecord(record, meta) {
  const {carId, name, sourceUrl, providerCarId} = meta;
  if (!carId || !name || typeof sourceUrl !== 'string' || !sourceUrl.startsWith('https://a9garage.pages.dev/')) {
    throw new Error('Explicit mapped vehicle and A9Garage source required');
  }
  if (!Number.isInteger(providerCarId)) throw new Error('providerCarId required');
  if (!validPr(record?.pr)) throw new Error('Invalid api_rank pr shape');
  const rkOk = validRk(record?.rk);
  const pr = record.pr;
  const reconcile = endpointReconcile({
    pr,
    noEipRank: meta.noEipRank,
    goldRank: meta.goldRank,
    maxEpicByAttr: meta.maxEpicByAttr,
  });
  const provenance = reconcile === 'exact' ? 'endpoint_reconciled' : 'source_reported';
  const rank_effects = Object.fromEntries(attributes.map((attribute, index) => [
    attribute,
    Object.fromEntries(KINDS.map((kind, kindIndex) => [kind, pr[index][kindIndex]])),
  ]));
  const rank_reference = Object.fromEntries(attributes.map((attribute, index) => [
    attribute,
    {
      common: {
        value: pr[index][0],
        provenance: 'source_reported',
        source: {provider: 'a9garage', method: 'api_rank pr[attr][0]', provider_car_id: providerCarId},
        rank_validated: false,
      },
      rare: {
        value: pr[index][1],
        provenance: 'source_reported',
        source: {provider: 'a9garage', method: 'api_rank pr[attr][1]', provider_car_id: providerCarId},
        rank_validated: false,
      },
      epic: {
        value: pr[index][2],
        provenance,
        source: {
          provider: 'a9garage',
          method: 'api_rank pr[attr][2]',
          provider_car_id: providerCarId,
          endpoint_reconcile: reconcile,
        },
        rank_validated: false,
      },
    },
  ]));
  return {
    car_id: carId,
    name,
    provider_car_id: providerCarId,
    source_url: sourceUrl,
    rank_effects,
    rank_reference,
    rank_stages: rkOk ? record.rk : null,
    endpoint_reconcile: reconcile,
    // Explicitly absent: never promote unvalidated gains into epic_effects.stat paths.
  };
}
