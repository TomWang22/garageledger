import React, {useState} from 'react';
import {RefreshCandidatesDialog} from './RefreshCandidatesDialog.jsx';

/** Toolbar opener. Preview and apply stay in the dialog and never run on mount. */
export function RefreshCandidatesPanel(props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="refresh-open" onClick={() => setOpen(true)}>Refresh…</button>
      {open ? <RefreshCandidatesDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
