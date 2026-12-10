import React, {useEffect, useId, useRef, useState} from 'react';
import {classBadgeProps} from './class-colors.js';
import {VehicleArtwork} from './VehicleArtwork.jsx';
import {activeIndexForQuery, filterVehicleOptions, optionOnEnter} from './vehicle-selector.js';

export {filterVehicleOptions};

function selectedOption(cars, value) {
  if (!value) return null;
  return filterVehicleOptions(cars, '').find((option) => option.id === value) || null;
}

/**
 * Manufacturer/model combobox. Focus stays on the input.
 * ArrowUp/ArrowDown move the active option, Enter selects it, Escape closes.
 */
export function VehicleSelector({value = null, onChange, cars = [], label = 'Vehicle', excludeIds = [], registry}) {
  const listId = useId();
  const labelId = useId();
  const selected = selectedOption(cars, value);
  const selectedName = selected?.name ?? '';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(selectedName);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeRef = useRef(null);
  const arrowNavigated = useRef(false);
  const browsing = !open || query.trim() === '' || query === selectedName;
  const excluded = new Set(excludeIds);
  const options = filterVehicleOptions(cars, browsing ? '' : query)
    .filter((option) => option.id === value || !excluded.has(option.id));
  const active = options.length === 0 ? -1 : Math.min(activeIndex, options.length - 1);
  const activeId = open && active >= 0 ? `${listId}-option-${active}` : undefined;
  const shown = open ? query : selectedName;

  useEffect(() => {
    if (!open) return;
    activeRef.current?.scrollIntoView({block: 'nearest'});
  }, [open, active]);

  function choose(option) {
    onChange?.(option.id);
    setQuery(option.name);
    setOpen(false);
  }

  function onKeyDown(event) {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        arrowNavigated.current = true;
        setOpen(true);
        setActiveIndex(Math.min(options.length - 1, (open ? active : -1) + 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        arrowNavigated.current = true;
        setOpen(true);
        setActiveIndex(Math.max(0, active - 1));
        break;
      case 'Enter': {
        if (!open || active < 0) return;
        event.preventDefault();
        const choice = optionOnEnter({
          query,
          selectedName,
          selectedId: value,
          options,
          activeIndex: active,
          arrowNavigated: arrowNavigated.current,
        });
        if (choice) choose(choice);
        break;
      }
      case 'Escape':
        event.preventDefault();
        setQuery(selectedName);
        setOpen(false);
        break;
      default:
        break;
    }
  }

  return (
    <div className="vehicle-selector">
      <span id={labelId} className="vehicle-selector-label">{label}</span>
      <input
        role="combobox"
        aria-labelledby={labelId}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        placeholder="Search manufacturer or model"
        autoComplete="off"
        value={shown}
        onFocus={() => {
          arrowNavigated.current = false;
          const index = options.findIndex((option) => option.id === value);
          setQuery(selectedName);
          setActiveIndex(index >= 0 ? index : 0);
          setOpen(true);
        }}
        onBlur={() => {
          setQuery(selectedName);
          setOpen(false);
        }}
        onChange={(event) => {
          const nextQuery = event.target.value;
          arrowNavigated.current = false;
          setQuery(nextQuery);
          const browsingNext = nextQuery.trim() === '' || nextQuery === selectedName;
          const nextOptions = filterVehicleOptions(cars, browsingNext ? '' : nextQuery)
            .filter((option) => option.id === value || !excluded.has(option.id));
          setActiveIndex(activeIndexForQuery(nextOptions, nextQuery, selectedName, value));
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {open ? (
        <ul
          role="listbox"
          id={listId}
          className="vehicle-selector-list"
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.length === 0 ? <li className="vehicle-option-empty">No matches</li> : options.map((option, index) => {
            const badge = classBadgeProps(option.class);
            return (
              <li
                key={option.id}
                id={`${listId}-option-${index}`}
                role="option"
                aria-selected={option.id === value}
                className={[
                  'vehicle-option',
                  index === active ? 'is-active' : '',
                  option.id === value ? 'is-selected' : '',
                ].filter(Boolean).join(' ')}
                ref={index === active ? activeRef : null}
                onMouseEnter={() => {
                  arrowNavigated.current = true;
                  setActiveIndex(index);
                }}
                onClick={() => choose(option)}
              >
                <VehicleArtwork carId={option.id} size="thumb" alt="" registry={registry} />
                <span className={badge.className}>{badge.letter}</span>
                <span className="vehicle-option-name">{option.name}</span>
                <span className="vehicle-option-stars">★ {option.stars ?? '—'}/{option.maxStars ?? '?'}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
