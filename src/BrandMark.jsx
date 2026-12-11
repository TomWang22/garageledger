import React from 'react';

/** Gold diamond badge with a gauge needle — original GarageLedger mark. */
export function BrandMark({size = 28}) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M16 2 30 16 16 30 2 16Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/>
      <path d="M9.5 19.5a7 7 0 0 1 13 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".55"/>
      <path d="M16 19.5 21.2 12.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/>
      <circle cx="16" cy="19.5" r="1.9" fill="currentColor"/>
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <BrandMark/>
      <span>Garage<b>Ledger</b></span>
    </span>
  );
}
