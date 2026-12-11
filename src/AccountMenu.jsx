import React, {useEffect, useRef, useState} from 'react';
import {accountInitials} from './shell-chrome.js';

export function AccountMenu({name, onProfile, onLogout}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const initials = accountInitials(name);

  useEffect(() => {
    if (!open) return undefined;
    menuRef.current?.querySelector('[role="menuitem"]')?.focus();
    function onPointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = [...(menuRef.current?.querySelectorAll('[role="menuitem"]') ?? [])];
      if (!items.length) return;
      event.preventDefault();
      const at = items.indexOf(document.activeElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(at + step + items.length) % items.length].focus();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function choose(action) {
    setOpen(false);
    action();
  }

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${name}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="avatar" aria-hidden="true">{initials}</span>
        <span className="account-separator" aria-hidden="true">·</span>
        <span className="account-name">{name}</span>
      </button>
      {open && (
        <div className="account-popover" role="menu" aria-label="Account" ref={menuRef}>
          <div className="account-popover-head">
            <span className="avatar avatar-lg" aria-hidden="true">{initials}</span>
            <div>
              <strong>{name}</strong>
              <small>Signed in</small>
            </div>
          </div>
          <button type="button" role="menuitem" onClick={() => choose(onProfile)}>Profile &amp; password</button>
          <button type="button" role="menuitem" className="account-logout" onClick={() => choose(onLogout)}>Log out</button>
        </div>
      )}
    </div>
  );
}
