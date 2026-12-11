import React, {useState} from 'react';
import {isBlueprintCount} from './blueprint-inventory.js';
import {resolveBlueprintProgression} from './blueprint-progression.js';
import {currentLockedCars, updateBlueprintInventory} from './model.js';
import {StarProgression} from './VehicleIdentity.jsx';

function savedFields(car) {
  const record = car.blueprintInventory;
  const manual = record?.provenance === 'operator_manual';
  return {
    balance: manual && isBlueprintCount(record.balance) ? String(record.balance) : '',
    keyOwned: !manual || typeof record.keyOwned !== 'boolean' ? 'unknown' : record.keyOwned ? 'yes' : 'no',
    reaffirm: false,
  };
}

function walletEdits(car, draft) {
  const edits = {};
  // Key-only edits must not refresh the balance's observation context.
  if (Object.hasOwn(draft, 'balance') || draft.reaffirm) {
    const text = draft.balance ?? savedFields(car).balance;
    if (text !== '' && (!/^\d+$/.test(text) || !isBlueprintCount(Number(text)))) {
      throw new Error(`${car.raw.car}: enter a non-negative whole number of blueprints, or leave it blank.`);
    }
    edits.balance = text === '' ? null : Number(text);
  }
  if (Object.hasOwn(draft, 'keyOwned')) edits.keyOwned = draft.keyOwned === 'unknown' ? null : draft.keyOwned === 'yes';
  return edits;
}

function ReferenceSchedule({schedule, progression}) {
  const sources = schedule?.provenance?.sources ?? [];
  function requirement(star) {
    const path = star === 1 ? 'unlock' : `star${star}`;
    const conflict = schedule.conflicts?.find(c => c.path === path);
    if (conflict) {
      const evidence = Object.entries(conflict.values ?? {}).map(([source, value]) => `${source}: ${value}`);
      return `Conflict${evidence.length ? ` (${evidence.join('; ')})` : ''}`;
    }
    if (star === 1 && schedule.unlock?.kind === 'key') return 'Key required';
    const bp = star === 1 ? schedule.unlock?.cost : schedule.transitions?.[star];
    return isBlueprintCount(bp) ? `${bp} BP` : 'Requirement unknown';
  }
  return (
    <details>
      <summary>Reference schedule</summary>
      <p className="muted">Sources: {sources.join(', ') || 'unknown'}</p>
      {schedule?.maxStars > 0 && schedule.maxStars <= 6 ? (
        <>
          {schedule.maxStars !== progression.maxStars && <p>Catalog and recorded maximum stars disagree.</p>}
          <ul>{Array.from({length: schedule.maxStars}, (_, i) =>
            <li key={i}>{i === 0 ? 'Unlock' : `${i}★ → ${i + 1}★`} · {requirement(i + 1)}</li>)}</ul>
          {schedule.conflicts?.some(c => c.path === 'totalBp') && <p>Reported blueprint totals disagree.</p>}
        </>
      ) : <p>No blueprint schedule available.</p>}
    </details>
  );
}

/** The single-vehicle dialog owns its drafts, so Cancel can drop them. */
export function BlueprintInventoryEditor(props) {
  const draftState = useState(() => new Map());
  return <BlueprintInventoryForm {...props} draftState={draftState} />;
}

/** Same manual-only write path for one vehicle or a filtered page of wallet drafts. */
export function BlueprintInventoryForm({cars, state, catalog, onCommit, draftState}) {
  const [drafts, setDrafts] = draftState;
  const [error, setError] = useState('');
  const changed = cars.filter(car => drafts.has(car.raw.carId));

  function edit(car, field, value) {
    setError('');
    setDrafts(previous => {
      const next = new Map(previous);
      const id = car.raw.carId;
      const patch = {...previous.get(id), [field]: value};
      if (value === savedFields(car)[field]) delete patch[field];
      if (Object.keys(patch).length) next.set(id, patch);
      else next.delete(id);
      return next;
    });
  }

  function save(event) {
    event.preventDefault();
    if (!changed.length) return;
    try {
      let next = state;
      for (const car of changed) {
        const id = car.raw.carId;
        next = updateBlueprintInventory(next, id, walletEdits(car, drafts.get(id)));
      }
      if (!onCommit(next)) throw new Error('Inventory was not saved. Your entries are still here.');
      setDrafts(previous => {
        const remaining = new Map(previous);
        for (const car of changed) remaining.delete(car.raw.carId);
        return remaining;
      });
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <form className="bp-editor" aria-label="Blueprint inventory entries" onSubmit={save}>
      <p className="muted">Record the balance shown in game. Blank means unknown; 0 means none.
        Saving updates only inventory and key ownership, not stars, unlock status or performance.</p>
      <div className="bp-save">
        <button type="submit" className="primary" disabled={!changed.length}>Save inventory ({changed.length})</button>
        <span className="muted">{drafts.size > changed.length
          ? `${drafts.size - changed.length} hidden draft(s) excluded` : 'Changed entries only'}</span>
        {error && <span role="alert" className="config-error">{error}</span>}
      </div>
      {cars.length === 0 && <p>No cars match this view.</p>}
      {cars.map(car => {
        const {carId, car: name} = car.raw;
        const schedule = catalog?.[carId]?.raw?.blueprint_schedule;
        const progression = resolveBlueprintProgression(car, schedule);
        const fields = {...savedFields(car), ...drafts.get(carId)};
        return (
          <fieldset className="bp-row" key={carId}>
            <legend>{name}</legend>
            <div className="bp-row-body">
              <StarProgression progression={progression} profile={car.raw.upgStar} />
              <label>Blueprint balance
                <input aria-label={`${name} blueprint balance`} inputMode="numeric" placeholder="Unknown"
                  value={fields.balance} onChange={e => edit(car, 'balance', e.target.value)} />
              </label>
              {progression.unlock.kind !== 'bp' && <label>Key owned
                <select aria-label={`${name} key owned`} value={fields.keyOwned} onChange={e => edit(car, 'keyOwned', e.target.value)}>
                  <option value="unknown">Unknown</option><option value="yes">Yes</option><option value="no">No</option>
                </select>
              </label>}
              {progression.inventoryStale && <label>
                <input type="checkbox" aria-label={`Reaffirm ${name} balance`} checked={fields.reaffirm}
                  onChange={e => edit(car, 'reaffirm', e.target.checked)} /> Reaffirm balance at current stars
              </label>}
            </div>
            <ReferenceSchedule schedule={schedule} progression={progression} />
          </fieldset>
        );
      })}
    </form>
  );
}

export function BlueprintInventoryQueue({cars, state, catalog, classFilter, search, onCommit, onClose, draftState}) {
  const [locked, setLocked] = useState(false);
  const belowMax = cars.filter(car => {
    const {ownedStars, maxStars} = resolveBlueprintProgression(car, catalog?.[car.raw.carId]?.raw?.blueprint_schedule);
    return car.active && car.raw.locked === false && ownedStars !== null && maxStars !== null && ownedStars < maxStars;
  });
  // Locked imports are deliberately inactive. Never add them to the normal Collection/Compare roster.
  const lockedCars = currentLockedCars(state).filter(car =>
    (classFilter === 'All' || (car.class || 'Unknown') === classFilter)
    && car.raw.car.toLowerCase().includes(search.toLowerCase()));
  return (
    <section aria-label="Blueprint inventory">
      <div className="toolbar">
        <h2>Blueprint inventory</h2>
        <button type="button" onClick={onClose}>Back to collection</button>
      </div>
      <div className="tabs" role="group" aria-label="Inventory vehicles">
        <button type="button" aria-pressed={!locked} className={!locked ? 'active' : ''} onClick={() => setLocked(false)}>Below maximum stars ({belowMax.length})</button>
        <button type="button" aria-pressed={locked} className={locked ? 'active' : ''} onClick={() => setLocked(true)}>Locked cars ({lockedCars.length})</button>
      </div>
      <BlueprintInventoryForm cars={locked ? lockedCars : belowMax} state={state} catalog={catalog} onCommit={onCommit} draftState={draftState} />
    </section>
  );
}
