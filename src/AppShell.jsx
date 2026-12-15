import React, {useEffect, useRef, useState} from 'react';
import {AccountMenu} from './AccountMenu.jsx';
import {AppRouteErrorBoundary} from './AppRouteErrorBoundary.jsx';
import {Wordmark} from './BrandMark.jsx';

function LabBanner({kind, workspaceId}) {
  switch (kind) {
    case 'none':
      return null;
    case 'validation':
      return <div role="status" className="notice lab-banner">Validation workspace <code>{workspaceId}</code> — separate browser key and PostgreSQL owner. Does not overwrite <code>local</code>.</div>;
    case 'personal':
      return <p className="muted workspace-note">Personal garage <code>{workspaceId}</code> is kept separate from local and validation.</p>;
    case 'named':
      return <p className="muted workspace-note">Named workspace <code>{workspaceId}</code>.</p>;
    default: {
      const unknown = kind;
      throw new Error('Unknown workspace banner: ' + unknown);
    }
  }
}

/** Authenticated chrome shared by every app page. */
export function AppShell({page, pages, onNav, identity, account, saveChip, onBackup, onExport, bannerKind, workspaceId, notice, children}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const navRef = useRef(null);

  useEffect(() => {
    setMobileOpen(false);
  }, [page]);

  useEffect(() => {
    window.scrollTo({top:0,left:0,behavior:'auto'});
  }, [page]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    navRef.current?.querySelector('button')?.focus();
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  function navigate(target) {
    const navigated = onNav(target);
    if (navigated) setMobileOpen(false);
    return navigated;
  }

  return (
    <div className="shell">
      <header className="app-topnav">
        <button type="button" className="brand" aria-label="GarageLedger home" onClick={() => navigate('Home')}><Wordmark/></button>
        <button
          ref={menuButtonRef}
          type="button"
          className="mobile-nav-toggle"
          aria-label="Toggle primary navigation"
          aria-controls="primary-navigation"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((open) => !open)}
        >
          <span aria-hidden="true">☰</span>
          <span>Menu</span>
        </button>
        <nav
          ref={navRef}
          id="primary-navigation"
          className="app-nav"
          aria-label="Garage sections"
          data-open={mobileOpen}
        >
          {pages.map((p) => (
            <button key={p} type="button" onClick={() => navigate(p)} className={page === p ? 'active' : ''} aria-current={page === p ? 'page' : undefined}>
              {p === 'Overview' ? 'Analytics' : p}
            </button>
          ))}
        </nav>
        <div className="header-actions">
          <span className="save-chip" role="status" data-state={saveChip.state} title={saveChip.title} aria-label={saveChip.title}>{saveChip.label}</span>
          <button type="button" className="ghost export-button" onClick={onExport}>↓ Export</button>
          <button type="button" className="ghost backup-button" onClick={onBackup}>↓ Backup JSON</button>
          {account && <AccountMenu name={account.name} onProfile={account.onProfile} onLogout={account.onLogout}/>}
        </div>
      </header>
      <main className="app-main">
        {(page !== 'Home' || identity) && (
          <header className="app-header">
            {page !== 'Home' && <h1>{page === 'Overview' ? 'Analytics' : page}</h1>}
            {identity && <small className="workspace-identity">{identity}</small>}
          </header>
        )}
        <LabBanner kind={bannerKind} workspaceId={workspaceId}/>
        {notice && <div role="status" className="notice">{notice}</div>}
        <AppRouteErrorBoundary onOpenHome={() => navigate('Home')}>
          {children}
        </AppRouteErrorBoundary>
      </main>
    </div>
  );
}
