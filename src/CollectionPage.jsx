import React, {useMemo, useState} from 'react';
import {
  filterCollectionProgression,
  readCollectionSortPreference,
  sortCollectionCars,
  writeCollectionSortPreference,
} from './collection-page.js';
import {COLLECTION_DISPLAY_MODES, readCollectionMode, writeCollectionMode} from './collection-display.js';
import {evoRecordedInstalled} from './collection-evo.js';
import {CATALOG_POLICY_LABELS} from './catalog-policy.js';
import {
  catalogPolicyPrefUnset,
  garageHasAsecAlignedCandidates,
  shouldOfferAsecRecovery,
} from './catalog-policy-pref.js';
import {ConfigurationEditor} from './ConfigurationEditor.jsx';
import {BlueprintInventoryEditor, BlueprintInventoryQueue} from './BlueprintInventoryEditor.jsx';
import {RefreshCandidatesPanel} from './RefreshCandidatesPanel.jsx';
import {useOperatorArtwork} from './use-operator-artwork.js';
import {VehicleCard} from './VehicleCard.jsx';

const SORTS = [
  ['garage_rank', 'Garage rank'],
  ['gold_max_rank', 'Gold-max reference rank'],
  ['name', 'Name'],
  ['top_speed', 'Top speed'],
  ['accel', 'Acceleration'],
  ['handling', 'Handling'],
  ['nitro', 'Nitro'],
  ['owned_stars', 'Owned stars'],
  ['next_star_shortfall', 'Next-star shortfall'],
  ['closest_to_next_star', 'Closest to next star'],
  ['garage', 'Preserve Garage order'],
];

const PROGRESSION_FILTERS = [
  ['all', 'All progression'],
  ['maximum', 'Maximum stars'],
  ['below_maximum', 'Below maximum stars'],
  ['bp_ready', 'Ready to star up (BP)'],
  ['unknown_inventory', 'Unknown inventory'],
  ['locked_or_key', 'Locked / key-required progression'],
];

export function CollectionPage({
  cars: activeCars = [],
  garage,
  classFilter = 'All',
  search = '',
  state,
  catalog,
  catalogPolicy,
  catalogPolicyOptions,
  onCatalogPolicy,
  workspaceId,
  selection = [],
  onToggleCompare,
  onManualStats,
  onAdvancedParts,
  onCommit,
  storage,
  artworkApi,
  policyRecoveryDismissed,
  onPolicyRecoveryDismissed,
}) {
  const prefStorage = storage || (typeof localStorage === 'undefined' ? null : localStorage);
  const [mode, setMode] = useState(() => readCollectionMode(prefStorage));
  const [sortPreference, setSortPreference] = useState(() => readCollectionSortPreference(prefStorage));
  const [density, setDensity] = useState('comfortable');
  const [evoOnly, setEvoOnly] = useState(false);
  const [progressionFilter, setProgressionFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const lockedView = progressionFilter === 'locked_or_key';
  const {sortKey, direction, groupByClass} = sortPreference;
  const groupingApplies = sortKey !== 'garage' && classFilter === 'All' && groupByClass;
  const {registry, refreshArtwork} = useOperatorArtwork(artworkApi);
  const editing = editingId ? (garage ?? activeCars).find((car) => car.active && car.raw.carId === editingId) : null;
  const cars = useMemo(
    () => filterCollectionProgression(activeCars, catalog, {filter: progressionFilter, state, classFilter, search}),
    [activeCars, catalog, progressionFilter, state, classFilter, search],
  );
  const evoCount = useMemo(() => cars.filter(evoRecordedInstalled).length, [cars]);
  const evoFilteredCars = useMemo(
    () => evoOnly ? cars.filter(evoRecordedInstalled) : cars,
    [cars, evoOnly],
  );
  const rows = useMemo(
    () => sortCollectionCars(evoFilteredCars, mode, catalog, sortKey, direction, groupingApplies),
    [evoFilteredCars, mode, catalog, sortKey, direction, groupingApplies],
  );

  function chooseMode(next) {
    setMode(writeCollectionMode(next, prefStorage));
  }

  function updateSortPreference(patch) {
    setSortPreference((current) => writeCollectionSortPreference({...current, ...patch}, prefStorage));
  }

  function chooseSort(sortKey) {
    if (sortKey === 'next_star_shortfall') updateSortPreference({sortKey, direction: 'asc'});
    else if (sortKey === 'closest_to_next_star') updateSortPreference({sortKey, direction: 'desc'});
    else updateSortPreference({sortKey});
  }

  const offerRecovery = !policyRecoveryDismissed && shouldOfferAsecRecovery({
    workspaceId,
    policyUnset: catalogPolicyPrefUnset(workspaceId, prefStorage),
    hasAsecAlignedCandidates: garageHasAsecAlignedCandidates(garage ?? activeCars),
  });

  const policyLabel = CATALOG_POLICY_LABELS[catalogPolicy] || catalogPolicy || 'selected catalog';

  if (inventoryOpen) {
    return <BlueprintInventoryQueue cars={activeCars} state={state} catalog={catalog} classFilter={classFilter} search={search}
      onCommit={onCommit} onClose={() => setInventoryOpen(false)} />;
  }

  return (
    <section
      className="collection-page"
      data-collection-mode={mode}
      data-catalog-policy={catalogPolicy || 'merged_strict'}
      data-image-registry={registry.authorized ? 'authorized' : 'placeholder'}
    >
      <div className="collection-toolbar">
        <div className="tabs" role="group" aria-label="Collection display mode">
          {COLLECTION_DISPLAY_MODES.map((item) => (
            <button
              key={item}
              type="button"
              className={mode === item ? 'active' : ''}
              aria-pressed={mode === item}
              onClick={() => chooseMode(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <label>
          Reference catalog{' '}
          <select
            aria-label="Collection reference catalog policy"
            value={catalogPolicy}
            onChange={(event) => onCatalogPolicy?.(event.target.value)}
          >
            {(catalogPolicyOptions || []).map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Progression{' '}
          <select aria-label="Filter by progression" value={progressionFilter}
            onChange={(event) => setProgressionFilter(event.target.value)}>
            {PROGRESSION_FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          Sort{' '}
          <select
            aria-label="Sort collection"
            value={sortKey}
            onChange={(event) => chooseSort(event.target.value)}
          >
            {SORTS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
            <option value="to_max_shortfall" disabled>Total-to-max shortfall (unavailable)</option>
          </select>
        </label>
        <div className="tabs" role="group" aria-label="Sort direction">
          <button
            type="button"
            className={direction === 'asc' ? 'active' : ''}
            aria-pressed={direction === 'asc'}
            disabled={sortKey === 'garage'}
            onClick={() => updateSortPreference({direction: 'asc'})}
          >
            Ascending
          </button>
          <button
            type="button"
            className={direction === 'desc' ? 'active' : ''}
            aria-pressed={direction === 'desc'}
            disabled={sortKey === 'garage'}
            onClick={() => updateSortPreference({direction: 'desc'})}
          >
            Descending
          </button>
        </div>
        <label title={classFilter === 'All' ? undefined : 'Grouping is a no-op when one class is selected.'}>
          <input
            type="checkbox"
            checked={groupByClass}
            disabled={classFilter !== 'All' || sortKey === 'garage'}
            onChange={(event) => updateSortPreference({groupByClass: event.target.checked})}
          />
          {' '}Group by class
        </label>
        <div className="tabs" role="group" aria-label="Collection density">
          <button type="button" className={density === 'comfortable' ? 'active' : ''} aria-pressed={density === 'comfortable'} onClick={() => setDensity('comfortable')}>Comfortable</button>
          <button type="button" className={density === 'compact' ? 'active' : ''} aria-pressed={density === 'compact'} onClick={() => setDensity('compact')}>Compact</button>
        </div>
        <button
          type="button"
          className={evoOnly ? 'evo-toggle active' : 'evo-toggle'}
          aria-pressed={evoOnly}
          onClick={() => setEvoOnly((value) => !value)}
        >
          EVO installed ({evoCount})
        </button>
        <button type="button" onClick={() => setInventoryOpen(true)}>Blueprint inventory</button>
        <RefreshCandidatesPanel
          cars={garage ?? activeCars}
          state={state}
          catalog={catalog}
          catalogPolicy={catalogPolicy}
          catalogPolicyOptions={catalogPolicyOptions}
          onCatalogPolicy={onCatalogPolicy}
          workspaceId={workspaceId}
          onCommit={onCommit}
        />
      </div>
      {offerRecovery ? (
        <div className="notice policy-recovery" role="status" data-policy-recovery="asec">
          <p>
            This garage has ASEC-stamped calculated candidates, but no saved Collection reference policy was found.
            Reloading previously reset the UI to Strict merged, which hides those candidates. Choose a policy once —
            it will persist for this workspace.
          </p>
          <div className="toolbar">
            <button
              type="button"
              className="primary"
              onClick={() => {
                onCatalogPolicy?.('asec_only');
                onPolicyRecoveryDismissed?.();
              }}
            >
              Use ASEC-only profiles
            </button>
            <button
              type="button"
              onClick={() => {
                onCatalogPolicy?.('merged_strict');
                onPolicyRecoveryDismissed?.();
              }}
            >
              Keep Strict merged
            </button>
          </div>
        </div>
      ) : null}
      <p className="muted">
        {rows.length} cars · {mode} · {policyLabel} · {SORTS.find(([key]) => key === sortKey)?.[1]}
        {sortKey === 'garage' ? '' : ` ${direction === 'desc' ? '↓' : '↑'}`}
        {groupingApplies ? ' · grouped D/C/B/A/S/Unknown' : ''}
      </p>
      {sortKey === 'garage_rank' ? (
        <p className="muted">
          Rank source: Verified → Imported → Installed calc / Exact reference → Estimate. Missing ranks stay last.
        </p>
      ) : null}
      {(sortKey === 'next_star_shortfall' || sortKey === 'closest_to_next_star') && (
        <p className="muted">
          {sortKey === 'next_star_shortfall' ? 'BP still needed for the next star.' : 'Share of the next star’s BP cost already held.'}
          {' '}Unknown or inapplicable values stay last.
        </p>
      )}
      {classFilter !== 'All' ? <p className="muted">Class grouping is a no-op when one class is selected.</p> : null}
      {/* Keep wallet drafts when a filter hides their rows; hidden entries cannot be saved. */}
      <section hidden={!lockedView} aria-label="Locked and key-required progression">
        <p>Ready to unlock means the key or unlock BP requirement is met. It is separate from being ready to star up with BP.</p>
        <BlueprintInventoryEditor cars={lockedView ? rows.map(row => row.car) : []} state={state} catalog={catalog} onCommit={onCommit} />
      </section>
      {!lockedView && (rows.length === 0 ? <p className="muted">No cars in this view.</p> : (
        <div className="cards collection-grid" data-density={density}>
          {rows.map(({car, resolution, garageRank}) => (
            <VehicleCard
              key={car.raw.carId}
              car={car}
              blueprintSchedule={catalog?.[car.raw.carId]?.raw?.blueprint_schedule}
              resolution={resolution}
              rankDisclosure={garageRank}
              registry={registry}
              artworkApi={artworkApi}
              onArtworkChange={refreshArtwork}
              selected={selection.includes(car.raw.carId)}
              onToggleCompare={onToggleCompare}
              onEdit={(item) => setEditingId(item.raw.carId)}
            />
          ))}
        </div>
      ))}
      {editing ? (
        <ConfigurationEditor
          key={editing.raw.carId}
          car={editing}
          state={state}
          catalog={catalog}
          workspaceId={workspaceId}
          onCommit={onCommit}
          onClose={() => setEditingId(null)}
          onManualStats={onManualStats}
          onAdvancedParts={onAdvancedParts}
        />
      ) : null}
    </section>
  );
}
