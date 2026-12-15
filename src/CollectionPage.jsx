import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  DEFAULT_SORT_PREFERENCE,
  collectionClassCounts,
  filterCollectionCompletion,
  filterCollectionProgression,
  matchesGarageFilters,
  readCollectionSortPreference,
  sortCollectionCars,
  writeCollectionSortPreference,
} from './collection-page.js';
import {COLLECTION_DISPLAY_MODES, readCollectionMode, writeCollectionMode} from './collection-display.js';
import {evoRecordedInstalled} from './collection-evo.js';
import {CATALOG_POLICY_LABELS} from './catalog-policy.js';
import {currentLockedCars} from './model.js';
import {completionFilterLabel} from './progression-metrics.js';
import {
  catalogPolicyPrefUnset,
  garageHasAsecAlignedCandidates,
  shouldOfferAsecRecovery,
} from './catalog-policy-pref.js';
import {estimatePreferenceEnabled} from './custom-build-estimate-pref.js';
import {readStandardEndpointPreference} from './standard-endpoint-preference.js';
import {ConfigurationEditor} from './ConfigurationEditor.jsx';
import {useEvoVehicleRow} from './use-evo-reference-rows.js';
import {CollectionFilters} from './CollectionFilters.jsx';
import {CollectionTable} from './CollectionTable.jsx';
import {BlueprintInventoryForm, BlueprintInventoryQueue} from './BlueprintInventoryEditor.jsx';
import {RefreshCandidatesPanel} from './RefreshCandidatesPanel.jsx';
import {useOperatorArtwork} from './use-operator-artwork.js';
import {VehicleCard} from './VehicleCard.jsx';
import {VehicleDetailsPanel} from './VehicleDetailsPanel.jsx';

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
  onClassFilter,
  search = '',
  onSearch,
  completionFilter = null,
  onClearCompletionFilter,
  state,
  catalog,
  catalogPolicy,
  catalogPolicyOptions,
  onCatalogPolicy,
  workspaceId,
  selection = [],
  setSelection,
  onToggleCompare,
  onOpenCompare,
  onManualStats,
  onAdvancedParts,
  onOpenImportReview,
  onCommit,
  onPersistDurable = null,
  workspaceDirty = false,
  storage,
  artworkApi,
  artworkMode = 'dev',
  artworkCsrf = null,
  policyRecoveryDismissed,
  onPolicyRecoveryDismissed,
  /** One-shot request (e.g. Import & Review EVO CTA) to open the Custom Build editor for a car. */
  openEditId = null,
  onOpenEditConsumed,
}) {
  const prefStorage = storage || (typeof localStorage === 'undefined' ? null : localStorage);
  const [mode, setMode] = useState(() => readCollectionMode(prefStorage));
  const estimateEnabled = estimatePreferenceEnabled(workspaceId, prefStorage);
  const workspaceEndpointPref = readStandardEndpointPreference(workspaceId, prefStorage);
  const [sortPreference, setSortPreference] = useState(() => readCollectionSortPreference(prefStorage));
  const [view, setView] = useState('comfortable');
  const [evoOnly, setEvoOnly] = useState(false);
  const [progressionFilter, setProgressionFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [detailsId, setDetailsId] = useState(null);
  useEffect(() => {
    if (!openEditId) return;
    setEditingId(openEditId);
    onOpenEditConsumed?.();
  }, [openEditId, onOpenEditConsumed]);
  const [inventoryView, setInventoryView] = useState(null);
  const inventoryDrafts = useState(() => new Map());
  const scopeKey = completionFilter ? `${completionFilter.kind}:${completionFilter.classFilter ?? ''}` : null;
  const [previousScopeKey, setPreviousScopeKey] = useState(scopeKey);
  if (scopeKey !== previousScopeKey) {
    setPreviousScopeKey(scopeKey);
    // Entering an Analytics metric restores its population, even if Collection
    // stayed mounted. Class and search refinements do not change the metric.
    if (scopeKey !== null) {
      setEvoOnly(false);
      setProgressionFilter('all');
      setInventoryView(null);
    }
  }
  const lockedView = progressionFilter === 'locked_or_key';
  const wallets = useRef(null);
  const roster = garage ?? activeCars;
  const scopedRoster = useMemo(
    () => completionFilter ? filterCollectionCompletion(roster, catalog, {completionFilter, state}) : null,
    [completionFilter, roster, catalog, state],
  );
  const scope = inventoryView || (scopedRoster ? 'Analytics results' : lockedView ? 'locked / key' : 'unlocked');
  const counts = useMemo(() => {
    if (scope === 'locked') return collectionClassCounts(currentLockedCars(state), catalog);
    if (scope === 'Analytics results') return collectionClassCounts(scopedRoster, catalog);
    if (scope === 'locked / key') {
      return collectionClassCounts(filterCollectionProgression(roster, catalog, {filter: 'locked_or_key', state}), catalog);
    }
    return collectionClassCounts(roster, catalog);
  }, [roster, scopedRoster, catalog, scope, state]);
  const {sortKey, direction, groupByClass} = sortPreference;
  const groupingApplies = sortKey !== 'garage' && classFilter === 'All' && groupByClass;
  const {registry, refreshArtwork} = useOperatorArtwork(artworkApi, {mode: artworkMode});
  const editing = editingId ? (garage ?? activeCars).find((car) => car.active && car.raw.carId === editingId) : null;
  const detailing = detailsId ? (garage ?? activeCars).find((car) => car.active && car.raw.carId === detailsId) : null;
  const editingEvoRow = useEvoVehicleRow(editing);
  const filteredRoster = useMemo(
    () => roster.filter(car => matchesGarageFilters(car, classFilter, search, catalog)),
    [roster, classFilter, search, catalog],
  );
  const cars = useMemo(() => {
    if (scopedRoster) {
      const refined = scopedRoster.filter(car => matchesGarageFilters(car, classFilter, search, catalog));
      return filterCollectionProgression(refined, catalog, {filter: progressionFilter});
    }
    return filterCollectionProgression(filteredRoster, catalog, {filter: progressionFilter, state, classFilter, search});
  }, [scopedRoster, filteredRoster, catalog, progressionFilter, state, classFilter, search]);
  const evoCount = useMemo(() => cars.filter(evoRecordedInstalled).length, [cars]);
  const evoFilteredCars = useMemo(
    () => evoOnly ? cars.filter(evoRecordedInstalled) : cars,
    [cars, evoOnly],
  );
  const rows = useMemo(
    () => sortCollectionCars(
      evoFilteredCars,
      mode,
      catalog,
      sortKey,
      direction,
      groupingApplies,
      {estimateEnabled, workspaceEndpointPref},
    ),
    [evoFilteredCars, mode, catalog, sortKey, direction, groupingApplies, estimateEnabled, workspaceEndpointPref],
  );
  const selectedIds = new Set(selection);
  const visibleIds = new Set(evoFilteredCars.map(car => car.raw.carId));
  const hiddenCount = [...selectedIds].filter(id => !visibleIds.has(id)).length;
  const selectableIds = evoFilteredCars.filter(car => car.raw.locked !== true).map(car => car.raw.carId);
  const canSelectFiltered = selectableIds.some(id => !selectedIds.has(id));
  const canCompare = selectedIds.size >= 2 && !!onOpenCompare;

  function selectFiltered() {
    setSelection?.(current => [...new Set([...current, ...selectableIds])]);
  }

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

  function resetBrowsing() {
    onClassFilter('All');
    onSearch('');
    setEvoOnly(false);
    setProgressionFilter('all');
    onClearCompletionFilter?.();
    setView('comfortable');
    setSortPreference(writeCollectionSortPreference(DEFAULT_SORT_PREFERENCE, prefStorage));
  }

  function editCar(car) {
    if (!car.raw.locked) {
      setEditingId(car.raw.carId);
    } else if (wallets.current) {
      wallets.current.open = true;
      wallets.current.querySelector(`[data-wallet-id="${CSS.escape(car.raw.carId)}"] input`)?.focus();
    }
  }

  const offerRecovery = !policyRecoveryDismissed && shouldOfferAsecRecovery({
    workspaceId,
    policyUnset: catalogPolicyPrefUnset(workspaceId, prefStorage),
    hasAsecAlignedCandidates: garageHasAsecAlignedCandidates(garage ?? activeCars),
  });

  const policyLabel = CATALOG_POLICY_LABELS[catalogPolicy] || catalogPolicy || 'selected catalog';

  const facets = <CollectionFilters counts={counts} scope={scope}
    classFilter={classFilter} onClassFilter={onClassFilter} search={search} onSearch={onSearch} />;
  if (inventoryView) return <>{facets}<BlueprintInventoryQueue cars={filteredRoster} state={state} catalog={catalog}
    classFilter={classFilter} search={search} draftState={inventoryDrafts} onCommit={onCommit} locked={inventoryView === 'locked'}
    onLocked={locked => setInventoryView(locked ? 'locked' : 'unlocked')} onClose={() => setInventoryView(null)} /></>;

  return (
    <section
      className="collection-page"
      data-collection-mode={mode}
      data-catalog-policy={catalogPolicy || 'merged_strict'}
      data-image-registry={registry.authorized ? 'authorized' : 'placeholder'}
    >
      <div className="collection-toolbar">
        {facets}
        {completionFilter && <div className="collection-scope">
          <button type="button" className="collection-scope-chip" onClick={onClearCompletionFilter}
            aria-label={`Clear Analytics filter: ${completionFilterLabel(completionFilter)}`}>
            {completionFilterLabel(completionFilter)} <span aria-hidden="true">×</span>
          </button>
        </div>}
        <div className="collection-controls">
          <label className="collection-field">Progression
            <select aria-label="Filter by progression" value={progressionFilter}
              onChange={event => setProgressionFilter(event.target.value)}>
              {PROGRESSION_FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button type="button" className={evoOnly ? 'evo-toggle active' : 'evo-toggle'}
            aria-pressed={evoOnly} onClick={() => setEvoOnly(value => !value)}>
            EVO installed ({evoCount})
          </button>
          <label className="collection-field">Sort
            <select aria-label="Sort collection" value={sortKey} onChange={event => chooseSort(event.target.value)}>
              {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              <option value="to_max_shortfall" disabled>Total-to-max shortfall (unavailable)</option>
            </select>
          </label>
          <div>
            <span className="collection-caption">Direction</span>
            <div className="tabs" role="group" aria-label="Sort direction">
              {[['asc', 'Ascending'], ['desc', 'Descending']].map(([value, label]) =>
                <button key={value} type="button" aria-label={label} className={direction === value ? 'active' : ''}
                  aria-pressed={direction === value} disabled={sortKey === 'garage'}
                  onClick={() => updateSortPreference({direction: value})}>
                  <span className="direction-full">{label}</span>
                  <span className="direction-short" aria-hidden="true">{value === 'asc' ? '↑ Asc' : '↓ Desc'}</span>
                </button>)}
            </div>
          </div>
          <div>
            <span className="collection-caption">View</span>
            <div className="tabs" role="group" aria-label="Collection view">
              {[['comfortable', 'Comfortable cards'], ['compact', 'Compact cards'], ['table', 'Table']].map(([value, label]) =>
                <button key={value} type="button" className={view === value ? 'active' : ''}
                  aria-pressed={view === value} onClick={() => setView(value)}>{label}</button>)}
            </div>
          </div>
        </div>
        <div className="collection-compare-actions" role="group" aria-label="Compare selection">
          <button type="button" className={canCompare ? 'primary' : undefined} disabled={!canCompare}
            onClick={onOpenCompare}>Compare selected ({selectedIds.size})</button>
          <button type="button" disabled={!setSelection || !canSelectFiltered} onClick={selectFiltered}>
            Select filtered
          </button>
          <button type="button" disabled={!setSelection || selectedIds.size === 0} onClick={() => setSelection?.([])}>
            Clear selection
          </button>
          <span className="muted" role="status">
            {selectedIds.size} {selectedIds.size === 1 ? 'vehicle' : 'vehicles'} selected
            {hiddenCount > 0 && ` · ${hiddenCount} selected hidden by filters`}
          </span>
        </div>
        <div className="collection-tools">
          <details className="collection-advanced">
            <summary>Advanced settings <span>· {mode} · {policyLabel}{offerRecovery ? ' · ASEC profiles available' : ''}</span></summary>
            <div className="collection-advanced-body">
              <label className="collection-field">Evidence display
                <select aria-label="Collection display mode" value={mode} onChange={event => chooseMode(event.target.value)}>
                  {COLLECTION_DISPLAY_MODES.map(item => <option key={item}>{item}</option>)}
                </select>
              </label>
              <label className="collection-field">Reference catalog
                <select aria-label="Collection reference catalog policy" value={catalogPolicy}
                  onChange={event => onCatalogPolicy?.(event.target.value)}>
                  {(catalogPolicyOptions || []).map(option =>
                    <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
                </select>
              </label>
              <label title="Applies to all classes except when preserving Garage order">
                <input type="checkbox" checked={groupByClass} disabled={classFilter !== 'All' || sortKey === 'garage'}
                  onChange={event => updateSortPreference({groupByClass: event.target.checked})} /> Group by class
              </label>
              <RefreshCandidatesPanel cars={roster} state={state} catalog={catalog} catalogPolicy={catalogPolicy}
                catalogPolicyOptions={catalogPolicyOptions} onCatalogPolicy={onCatalogPolicy} workspaceId={workspaceId}
                onCommit={onCommit} />
            </div>
            <p className="muted">Catalog policy is saved for this workspace in this browser. A new browser starts with Strict merged.</p>
            {sortKey === 'garage_rank' && <p className="muted">Garage rank follows the active Collection mode: Verified when present, then config-compatible Manual, then saved-build / installed calculation, then compatible historical import. Stock and Gold-max use reference ranks only. Missing ranks stay last within each class.</p>}
            {offerRecovery && (
              <div className="collection-recovery" data-policy-recovery="asec">
                <span>No saved policy. Show ASEC-stamped candidates?</span>
                {[['asec_only', 'Use ASEC-only profiles'], ['merged_strict', 'Keep Strict merged']].map(([value, label]) =>
                  <button type="button" key={value} onClick={() => {
                    onCatalogPolicy?.(value);
                    onPolicyRecoveryDismissed?.();
                  }}>{label}</button>)}
              </div>
            )}
          </details>
          <button type="button" onClick={() => setInventoryView('unlocked')}>Blueprint inventory</button>
        </div>
      </div>
      <div className="collection-results">
        <p aria-live="polite">
          <strong>{rows.length} {rows.length === 1 ? 'car' : 'cars'}</strong> · {mode}
          {classFilter !== 'All' ? ` · Class ${classFilter}` : ''}
          {search ? ` · Search: “${search}”` : ''}
          {evoOnly ? ' · EVO installed' : ''}
          {progressionFilter !== 'all' ? ` · ${PROGRESSION_FILTERS.find(([key]) => key === progressionFilter)[1]}` : ''}
          {' · '}{SORTS.find(([key]) => key === sortKey)?.[1]}
          {sortKey === 'garage' ? '' : ` ${direction === 'desc' ? '↓' : '↑'}`}
          {groupingApplies ? ' · grouped by class' : ''}
        </p>
        <button type="button" onClick={resetBrowsing}>Reset browsing filters</button>
      </div>
      {(sortKey === 'next_star_shortfall' || sortKey === 'closest_to_next_star') && (
        <p className="muted">
          {sortKey === 'next_star_shortfall' ? 'BP still needed for the next star.' : 'Share of the next star’s BP cost already held.'}
          {' '}Unknown or inapplicable values stay last.
        </p>
      )}
      {(lockedView || (scopedRoster && rows.some(({car}) => car.raw.locked === true))) && <details ref={wallets}>
        <summary>Edit locked / key blueprint inventories</summary>
        <p>Ready to unlock means the key or unlock BP requirement is met. It is separate from being ready to star up with BP.</p>
        <BlueprintInventoryForm cars={rows.filter(({car}) => lockedView || car.raw.locked === true).map(row => row.car)}
          state={state} catalog={catalog} onCommit={onCommit} draftState={inventoryDrafts} />
      </details>}
      {rows.length === 0 ? <p className="muted">No cars in this view.</p> : view === 'table' ? (
        <CollectionTable
          rows={rows}
          catalog={catalog}
          selection={selection}
          onEdit={editCar}
          onToggleCompare={onToggleCompare}
          registry={registry}
          workspaceEndpointPref={workspaceEndpointPref}
        />
      ) : (
        <div className="cards collection-grid" data-density={view}>
          {rows.map(({car, displayClass, resolution, garageRank}) => (
            <VehicleCard
              key={car.raw.carId}
              car={car}
              displayClass={displayClass}
              blueprintSchedule={catalog?.[car.raw.carId]?.raw?.blueprint_schedule}
              reference={catalog?.[car.raw.carId] || null}
              resolution={resolution}
              rankDisclosure={garageRank}
              registry={registry}
              artworkApi={artworkApi}
              artworkMode={artworkMode}
              artworkCsrf={artworkCsrf}
              onArtworkChange={refreshArtwork}
              selected={selectedIds.has(car.raw.carId)}
              onToggleCompare={onToggleCompare}
              onEdit={editCar}
              onDetails={(car) => setDetailsId(car.raw.carId)}
              workspaceEndpointPref={workspaceEndpointPref}
            />
          ))}
        </div>
      )}
      {detailing ? (
        <VehicleDetailsPanel
          car={detailing}
          catalog={catalog}
          catalogViews={state?.catalogViews || null}
          state={state}
          workspaceId={workspaceId}
          prefStorage={prefStorage}
          onCommit={onCommit}
          onPersistDurable={onPersistDurable}
          onClose={() => setDetailsId(null)}
        />
      ) : null}
      {editing ? (
        <ConfigurationEditor
          key={editing.raw.carId}
          car={editing}
          state={state}
          catalog={catalog}
          workspaceId={workspaceId}
          onCommit={onCommit}
          onPersistDurable={onPersistDurable}
          workspaceDirty={workspaceDirty}
          onClose={() => setEditingId(null)}
          onManualStats={onManualStats}
          onAdvancedParts={onAdvancedParts}
          onOpenImportReview={onOpenImportReview}
          artworkApi={artworkApi}
          artworkMode={artworkMode}
          artworkCsrf={artworkCsrf}
          artworkRegistry={registry}
          onArtworkChange={refreshArtwork}
          prefStorage={prefStorage}
          evoVehicleRow={editingEvoRow}
        />
      ) : null}
    </section>
  );
}
