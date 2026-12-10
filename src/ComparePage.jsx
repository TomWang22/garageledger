import React, {useState} from 'react';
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
  const [seenKey, setSeenKey] = useState(selectionKey);
  if (seenKey !== selectionKey) {
    setSeenKey(selectionKey);
    setSlots((current) => reconcileSlots(current, selection));
    setBaselineId((current) => stableBaseline(current, selection, cars));
  }

  const selectedIds = slots.filter(Boolean);
  const baseline = stableBaseline(baselineId, selectedIds, cars);

  function applySlots(next, nextBaseline) {
    const ids = next.filter(Boolean);
    setSlots(next);
    setBaselineId(stableBaseline(nextBaseline === undefined ? baselineId : nextBaseline, ids, cars));
    setSelection?.(ids);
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

  return (
    <div className="compare-layout">
      {filters}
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
        <div className="compare-selector-actions">
          <button type="button" onClick={() => setSlots((current) => [...current, null])}>Add vehicle</button>
          <button type="button" onClick={() => applySlots([null, null], '')}>Clear</button>
        </div>
      </div>
      {typeof children === 'function'
        ? children({baselineId: baseline, setBaselineId, onRemove: (id) => removeAt(slots.indexOf(id))})
        : children}
    </div>
  );
}
