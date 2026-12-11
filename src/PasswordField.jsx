import React, {useId, useState} from 'react';

export function PasswordField({label, hint, toggleNoun = 'password', ...inputProps}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const toggleLabel = `${visible ? 'Hide' : 'Show'} ${toggleNoun}`;
  return (
    <div className="password-control">
      <label htmlFor={id}>{label}</label>
      <div className="password-field">
        <input required id={id} type={visible ? 'text' : 'password'}
          aria-describedby={hint ? `${id}-hint` : undefined} {...inputProps}/>
        <button type="button" className="password-reveal" aria-label={toggleLabel}
          title={toggleLabel} aria-controls={id} aria-pressed={visible} onClick={() => setVisible((v) => !v)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none"
            stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12Z"/>
            <circle cx="12" cy="12" r="3"/>
            {visible && <path d="m3 3 18 18"/>}
          </svg>
        </button>
      </div>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}
