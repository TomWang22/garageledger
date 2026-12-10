import React from 'react';
import {classAccent, classBadgeProps} from './class-colors.js';

function starValue(value) {
  return Number.isInteger(value) ? String(value) : '—';
}

export function VehicleIdentity({car}) {
  const badge = classBadgeProps(car?.class);
  const accent = classAccent(car?.class);
  const name = car?.raw?.car || 'Unknown vehicle';
  return (
    <div className="vehicle-identity">
      <div className="vehicle-identity-title">
        <span className={badge.className}>{badge.letter}</span>
        <h2 className="vehicle-title" title={name} style={{color: `var(${accent.cssVar})`}}>{name}</h2>
      </div>
      <p className="vehicle-stars star-indicator">
        <span><small>Owned</small>{starValue(car?.raw?.star)}</span>
        <span><small>Profile</small>{starValue(car?.raw?.upgStar)}</span>
        <span><small>Max</small>{starValue(car?.maxStars)}</span>
      </p>
    </div>
  );
}
