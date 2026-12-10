import React, {useMemo, useState} from 'react';
import {collectionImageRegistry, sortCollectionCars} from './collection-page.js';
import {COLLECTION_DISPLAY_MODES, readCollectionMode, writeCollectionMode} from './collection-display.js';
import {RefreshCandidatesPanel} from './RefreshCandidatesPanel.jsx';
import {VehicleCard} from './VehicleCard.jsx';

const SORTS = [
  ['garage', 'Garage order'],
  ['name', 'Name'],
  ['class', 'Class'],
  ['rank', 'Rank'],
];

export function CollectionPage({
  cars = [],
  garage,
  state,
  catalog,
  catalogPolicy,
  catalogPolicyOptions,
  onCatalogPolicy,
  workspaceId,
  selection = [],
  onToggleCompare,
  onEdit,
  onCommit,
  storage,
}) {
  const prefStorage = storage || (typeof localStorage === 'undefined' ? null : localStorage);
  const [mode, setMode] = useState(() => readCollectionMode(prefStorage));
  const [sortKey, setSortKey] = useState('garage');
  const [density, setDensity] = useState('comfortable');
  const [registry] = useState(() => collectionImageRegistry());
  const rows = useMemo(
    () => sortCollectionCars(cars, mode, catalog, sortKey),
    [cars, mode, catalog, sortKey],
  );

  function chooseMode(next) {
    setMode(writeCollectionMode(next, prefStorage));
  }

  return (
    <section
      className="collection-page"
      data-collection-mode={mode}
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
        <div className="collection-controls">
          <label>
            Sort{' '}
            <select aria-label="Sort collection" value={sortKey} onChange={(event) => setSortKey(event.target.value)}>
              {SORTS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <div className="tabs" role="group" aria-label="Collection density">
            <button type="button" className={density === 'comfortable' ? 'active' : ''} aria-pressed={density === 'comfortable'} onClick={() => setDensity('comfortable')}>Comfortable</button>
            <button type="button" className={density === 'compact' ? 'active' : ''} aria-pressed={density === 'compact'} onClick={() => setDensity('compact')}>Compact</button>
          </div>
        </div>
      </div>
      <RefreshCandidatesPanel
        cars={garage ?? cars}
        state={state}
        catalog={catalog}
        catalogPolicy={catalogPolicy}
        catalogPolicyOptions={catalogPolicyOptions}
        onCatalogPolicy={onCatalogPolicy}
        workspaceId={workspaceId}
        onCommit={onCommit}
      />
      <p className="muted">{rows.length} cars · {mode}</p>
      {rows.length === 0 ? <p className="muted">No cars in this view.</p> : (
        <div className="cards collection-grid" data-density={density}>
          {rows.map(({car, resolution}) => (
            <VehicleCard
              key={car.raw.carId}
              car={car}
              resolution={resolution}
              registry={registry}
              selected={selection.includes(car.raw.carId)}
              onToggleCompare={onToggleCompare}
              onEdit={onEdit}
            />
          ))}
        </div>
      )}
    </section>
  );
}
