import React from 'react';
import {CLASS_ORDER, classAccent} from './class-colors.js';

export function CollectionFilters({counts, scope, classFilter, onClassFilter, search, onSearch}) {
  return (
    <div className="collection-facets">
      <div>
        <span className="collection-caption">Class · {scope}</span>
        <div className="collection-chips" role="group" aria-label={`Filter by class, ${scope} counts before filters`}>
          {['All', ...CLASS_ORDER].map(cls => (
            <button type="button" key={cls} aria-pressed={cls === classFilter}
              aria-label={`${cls === 'All' ? 'All classes' : `Class ${cls}`} (${counts[cls]})`}
              style={{'--chip-color': cls === 'All' ? 'var(--gl-text)' : `var(${classAccent(cls).cssVar})`}}
              onClick={() => onClassFilter(cls)}>
              {cls} <span>{counts[cls]}</span>
            </button>
          ))}
        </div>
      </div>
      <label className="collection-field collection-search">Search
        <input type="search" aria-label="Search cars" placeholder="Search cars" value={search}
          onChange={event => onSearch(event.target.value)} />
      </label>
    </div>
  );
}
