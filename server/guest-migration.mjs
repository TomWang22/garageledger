/**
 * Guest → account migration preview. Never auto-applies.
 */
import {empty, ingest, metrics} from '../src/model.js';

export function previewGuestAccountMigration(accountState, guestState) {
  const account = accountState ? ingest(empty(), accountState) : empty();
  const guest = guestState ? ingest(empty(), guestState) : empty();
  const accountById = new Map(account.cars.map((c) => [c.raw.carId, c]));
  const guestOnly = [];
  const duplicates = [];
  const observationConflicts = [];

  for (const g of guest.cars) {
    const a = accountById.get(g.raw.carId);
    if (!a) {
      guestOnly.push({carId: g.raw.carId, name: g.raw.car, status: g.status});
      continue;
    }
    duplicates.push({
      carId: g.raw.carId,
      name: g.raw.car,
      accountStatus: a.status,
      guestStatus: g.status,
    });
    if (a.current && g.current) {
      for (const [k] of metrics) {
        if (a.current[k] != null && g.current[k] != null && a.current[k] !== g.current[k]) {
          observationConflicts.push({
            carId: g.raw.carId,
            metric: k,
            account: a.current[k],
            guest: g.current[k],
            accountProvenance: a.current.metricSources?.[k] || a.current.source,
            guestProvenance: g.current.metricSources?.[k] || g.current.source,
          });
        }
      }
    }
  }

  return {
    schema: 'garageledger-guest-migration-preview-1',
    accountCars: account.cars.length,
    guestCars: guest.cars.length,
    guestOnly,
    duplicates,
    observationConflicts,
    proposedMerge: 'manual_review_required',
    autoOverwrite: false,
    note: 'Existing account garage is never overwritten automatically after login',
  };
}
