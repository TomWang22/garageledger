import React from 'react';
import {classAccent, classBadgeProps} from './class-colors.js';

function starValue(value) {
  return Number.isInteger(value) ? String(value) : '—';
}

function blueprintDetail({balance, inventoryStale}, cost, shortfall) {
  const details = [];
  if (cost !== null && balance !== null) details.push(`${balance}/${cost} BP`);
  else {
    if (cost !== null) details.push(`${cost} BP needed`);
    if (balance !== null) details.push(`${balance} BP held`);
    if (cost === null) details.push('BP requirement review');
    if (balance === null) details.push(inventoryStale ? 'Re-record inventory' : 'BP balance unknown');
  }
  if (shortfall > 0) details.push(`${shortfall} short`);
  return details.join(' · ');
}

function unlockDetail(p) {
  if (p.unlock.kind === 'key') {
    if (p.keyOwned === true) return 'Key owned';
    return p.keyOwned === false ? 'Key not owned' : 'Key ownership unknown';
  }
  if (p.unlock.kind === 'bp') return `Unlock · ${blueprintDetail(p, p.unlock.cost, p.unlockShortfall)}`;
  return 'Unlock requirement review';
}

export function StarProgression({progression: p, profile}) {
  const {ownedStars, maxStars} = p;
  const glyphs = ownedStars === null ? '' : '★'.repeat(ownedStars)
    + '☆'.repeat(Math.max(0, (maxStars ?? ownedStars) - ownedStars));
  const reference = Number.isInteger(profile) && profile > 0 ? `Profile ${profile}` : 'Unknown';
  // A locked car's first star is its unlock. Show that requirement just once.
  const showNext = p.nextStar !== null && !(p.locked && p.nextStar === 1);
  return (
    <div className="vehicle-progression">
      <div className="progression-stars star-indicator" role="img" aria-label={`${ownedStars ?? 'Unknown'} of ${maxStars ?? 'unknown'} stars owned`}>
        {glyphs && <span>{glyphs}</span>}
        <b>{starValue(ownedStars)}/{starValue(maxStars)}</b>
      </div>
      {p.atMax && <div>{ownedStars > maxStars ? 'Check maximum stars' : 'Maximum stars reached'}</div>}
      {showNext && (
        <div>
          Next {p.nextStar}★ · {blueprintDetail(p, p.nextCost, p.nextShortfall)}
          {p.readyToStarUp && <> <span className="progression-ready">Ready to star up</span></>}
        </div>
      )}
      {!p.atMax && p.nextStar === null && <div>Star progression unknown</div>}
      {p.locked && (
        <div>
          Locked · {unlockDetail(p)}
          {p.readyToUnlock && <> <span className="progression-ready">Ready to unlock</span></>}
        </div>
      )}
      <small>Upgrade reference · {profile === 0 ? 'Stock' : reference}</small>
    </div>
  );
}

export function VehicleIdentity({car, progression, displayClass = car?.class}) {
  const badge = classBadgeProps(displayClass);
  const accent = classAccent(displayClass);
  const name = car?.raw?.car || 'Unknown vehicle';
  return (
    <div className="vehicle-identity">
      <div className="vehicle-identity-title">
        <span aria-label={`Class ${accent.label === 'Unknown' ? 'unknown' : accent.label}`} className={badge.className}>{badge.letter}</span>
        <h2 className="vehicle-title" title={name} style={{color: `var(${accent.cssVar})`}}>{name}</h2>
      </div>
      {progression ? <StarProgression progression={progression} profile={car?.raw?.upgStar} /> : (
        <p className="vehicle-stars star-indicator">
          <span><small>Owned</small>{starValue(car?.raw?.star)}</span>
          <span><small>Profile</small>{starValue(car?.raw?.upgStar)}</span>
          <span><small>Max</small>{starValue(car?.maxStars)}</span>
        </p>
      )}
    </div>
  );
}
