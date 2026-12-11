import React from 'react';
import {AccountMenu} from './AccountMenu.jsx';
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

/**
 * Authenticated chrome around every app page: quiet sidebar navigation, page title,
 * compact PostgreSQL status chip, backup, and the account menu.
 */
export function AppShell({page, pages, onNav, identity, account, saveChip, onBackup, bannerKind, workspaceId, notice, children}) {
  return (
    <div className="shell">
      <aside>
        <button type="button" className="brand" aria-label="GarageLedger overview" onClick={() => onNav('Overview')}><Wordmark/></button>
        <nav className="app-nav" aria-label="Garage sections">
          {pages.map((p) => (
            <button key={p} type="button" onClick={() => onNav(p)} className={page === p ? 'active' : ''} aria-current={page === p ? 'page' : undefined}>{p}</button>
          ))}
        </nav>
        {identity && <small className="workspace-identity">{identity}</small>}
      </aside>
      <main>
        <header className="app-header">
          <h1>{page}</h1>
          <div className="header-actions">
            <span className="save-chip" role="status" data-state={saveChip.state} title={saveChip.title} aria-label={saveChip.title}>{saveChip.label}</span>
            <button type="button" className="ghost" onClick={onBackup}>↓ Backup JSON</button>
            {account && <AccountMenu name={account.name} onProfile={account.onProfile} onLogout={account.onLogout}/>}
          </div>
        </header>
        <LabBanner kind={bannerKind} workspaceId={workspaceId}/>
        {notice && <div role="status" className="notice">{notice}</div>}
        {children}
      </main>
    </div>
  );
}
