import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {createLocalAccountClient, fetchApiHealth, sessionFromAuthBody} from './local-account.js';

/** API auth mode from /health: undefined while checking, null when the API is unreachable. */
export function useApiMode(apiBase) {
  const [mode, setMode] = useState(undefined);
  useEffect(() => {
    let cancelled = false;
    fetchApiHealth(apiBase)
      .then((health) => {
        if (!cancelled) setMode(typeof health?.mode === 'string' ? health.mode : null);
      })
      .catch(() => {
        if (!cancelled) setMode(null);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase]);
  return mode;
}

export function useLocalAccount(apiBase, enabled) {
  const client = useMemo(() => createLocalAccountClient(apiBase), [apiBase]);
  const [state, setState] = useState({ready: false, session: null, bootstrapRequired: false});
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    client.me()
      .then((r) => {
        if (!cancelled) setState({ready: true, session: sessionFromAuthBody(r.body), bootstrapRequired: r.body?.bootstrapRequired === true});
      })
      .catch(() => {
        if (!cancelled) setState({ready: true, session: null, bootstrapRequired: false});
      });
    return () => {
      cancelled = true;
    };
  }, [client, enabled]);
  const signedIn = useCallback((session) => setState({ready: true, session, bootstrapRequired: false}), []);
  const expire = useCallback(() => setState((s) => ({...s, session: null})), []);
  const csrfToken = state.session?.csrfToken ?? null;
  const signOut = useCallback(async () => {
    try {
      await client.logout(csrfToken);
    } finally {
      setState({ready: true, session: null, bootstrapRequired: false});
    }
  }, [client, csrfToken]);
  return {...state, client, signedIn, signOut, expire};
}

export function LocalAccountForm({client, bootstrapRequired, onSignedIn}) {
  const [setup, setSetup] = useState(bootstrapRequired);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const r = setup
        ? await client.bootstrap({username, password, bootstrapToken})
        : await client.login({username, password});
      const session = sessionFromAuthBody(r.body);
      if (!r.ok || !session) throw Error(r.body?.error || 'Sign-in failed');
      setPassword('');
      setBootstrapToken('');
      onSignedIn(session);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="account">
      <h2>{setup ? 'Set up owner account' : 'Sign in'}</h2>
      {setup && (
        <p className="muted">
          First-run setup needs the one-time <code>GL_BOOTSTRAP_TOKEN</code> from the API environment.
          Setup closes once an account exists.
        </p>
      )}
      <form onSubmit={submit}>
        <label>Username<input required autoComplete="username" pattern="[A-Za-z0-9_]{3,32}" value={username} onChange={(e) => setUsername(e.target.value)}/></label>
        <label>Password<input required type="password" minLength={setup ? 12 : 1} autoComplete={setup ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)}/></label>
        {setup && <label>Bootstrap token<input required type="password" autoComplete="off" value={bootstrapToken} onChange={(e) => setBootstrapToken(e.target.value)}/></label>}
        <button disabled={busy} className="primary" type="submit">{setup ? 'Create account' : 'Sign in'}</button>
      </form>
      <p role="status">{message}</p>
      {bootstrapRequired && (
        <button type="button" onClick={() => { setSetup(!setup); setMessage(''); }}>
          {setup ? 'I already have an account' : 'First-time setup'}
        </button>
      )}
    </article>
  );
}

/** Password change revokes every session, so success signs this browser out too. */
export function LocalAccountSettings({client, session, onSignedOut}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const r = await client.changePassword({currentPassword, newPassword}, session.csrfToken);
      if (!r.ok) throw Error(r.body?.error || 'Password change failed');
      setCurrentPassword('');
      setNewPassword('');
      onSignedOut();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article>
      <h2>Account</h2>
      <p>Signed in as <code>{session.username}</code>. Your garage is stored under this account only.</p>
      <form onSubmit={submit}>
        <label>Current password<input required type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}/></label>
        <label>New password<input required type="password" minLength={12} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}/></label>
        <button disabled={busy} type="submit">Change password (signs out everywhere)</button>
      </form>
      <p role="status">{message}</p>
    </article>
  );
}
