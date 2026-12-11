import React, {useState} from 'react';
import {classBadgeProps} from './class-colors.js';
import {VehicleArtwork} from './VehicleArtwork.jsx';
import {VehicleSelector} from './VehicleSelector.jsx';
import {reconcileSlots, removeSlot, stableBaseline} from './vehicle-selector.js';

/**
 * Searchable compare host. Two selectors are visible immediately.
 * Slot order survives evidence-mode changes because mode state lives in the results.
 * Removing the baseline falls back to the first remaining car in garage order.
 */
export function ComparePage({
  cars = [],
  selection = [],
  setSelection,
  filters,
  registry,
  children,
}) {
  const selectionKey = selection.join('\0');
  const [slots, setSlots] = useState(() => reconcileSlots([null, null], selection));
  const [baselineId, setBaselineId] = useState(() => stableBaseline('', selection, cars));
  const [replacementId, setReplacementId] = useState('');
  const [seenKey, setSeenKey] = useState(selectionKey);
  if (seenKey !== selectionKey) {
    setSeenKey(selectionKey);
    setSlots((current) => reconcileSlots(current, selection));
  }

  const baseline = stableBaseline(baselineId, selection, cars);
  if (baseline !== baselineId) {
    setBaselineId(baseline);
    setReplacementId(baselineId ? baseline : '');
  }
  const carsById = new Map(cars.map((car) => [car.raw.carId, car]));
  const replacement = carsById.get(replacementId);
  const selectedCars = selection.map((id) => carsById.get(id)).filter(Boolean);
  const count = selectedCars.length;

  function chooseBaseline(id) {
    setBaselineId(id);
    setReplacementId('');
  }

  function applySlots(next) {
    setSlots(next);
    setSelection?.(next.filter(Boolean));
  }

  function replaceAt(index, id) {
    const next = slots.map((slot, slotIndex) => {
      if (slotIndex === index) return id || null;
      if (id && slot === id) return null;
      return slot;
    });
    applySlots(next);
  }

  function removeAt(index) {
    applySlots(removeSlot(slots, index));
  }

  function removeVehicle(id) {
    removeAt(slots.indexOf(id));
  }

  return (
    <div className="compare-layout">
      {filters}
      <div className="compare-selector-actions">
        <button type="button" className="primary" onClick={() => setSlots((current) => [...current, null])}>
          Add another vehicle
        </button>
        <button type="button" onClick={() => applySlots([null, null])}>Clear</button>
        <span className="compare-selected-count" role="status">{count} {count === 1 ? 'vehicle' : 'vehicles'} selected</span>
      </div>
      <div role="status">{replacement ? `Baseline changed to ${replacement.raw.car} after the previous baseline was removed.` : ''}</div>
      {count > 0 && (
        <ul className="compare-selected-strip" role="list" aria-label="Selected vehicles">
          {selectedCars.map((car) => {
            const {carId: id, car: name} = car.raw;
            const badge = classBadgeProps(car.class);
            return (
              <li key={id} className="compare-selected-vehicle" data-baseline={id === baseline || undefined}>
                <div aria-hidden="true">
                  <VehicleArtwork carId={id} size="thumb" alt="" registry={registry} />
                </div>
                <div className="compare-selected-identity">
                  <strong>{name}</strong>
                  <div className="compare-selected-meta">
                    <span className={badge.className} title={badge.letter === '?' ? 'Unknown class' : `Class ${badge.letter}`}>{badge.letter}</span>
                    {id === baseline && <span className="compare-baseline-badge">Baseline</span>}
                  </div>
                </div>
                <button type="button" aria-label={`Remove ${name}`} onClick={() => removeVehicle(id)}>Remove</button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="compare-selectors" data-vehicles={slots.length}>
        {slots.map((id, index) => (
          <div className="compare-selector" key={`${index}:${id ?? 'empty'}`}>
            <VehicleSelector
              value={id}
              cars={cars}
              label={`Vehicle ${index + 1}`}
              excludeIds={slots.filter((slotId, slotIndex) => slotIndex !== index && slotId)}
              onChange={(nextId) => replaceAt(index, nextId)}
              registry={registry}
            />
            <button
              type="button"
              onClick={() => removeAt(index)}
              disabled={slots.length <= 2 && !id}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      {typeof children === 'function'
        ? children({baselineId: baseline, setBaselineId: chooseBaseline, onRemove: removeVehicle})
        : children}
    </div>
  );
}
