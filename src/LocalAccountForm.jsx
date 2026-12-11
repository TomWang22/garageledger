import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {createLocalAccountClient, fetchApiHealth, sessionFromAuthBody} from './local-account.js';
import {PasswordField} from './PasswordField.jsx';

/**
 * API /health: undefined while checking, null when the API is unreachable,
 * otherwise `{mode, devTools}`.
 */
export function useApiHealth(apiBase) {
  const [health, setHealth] = useState(undefined);
  useEffect(() => {
    let cancelled = false;
    fetchApiHealth(apiBase)
      .then((body) => {
        if (cancelled) return;
        setHealth(typeof body?.mode === 'string' ? {mode: body.mode, devTools: body.devTools === true} : null);
      })
      .catch(() => {
        if (!cancelled) setHealth(null);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase]);
  return health;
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

/** `setup` follows the route (/setup vs /login); `onSwitch` moves between them. */
export function LocalAccountForm({client, setup, bootstrapRequired, onSignedIn, onSwitch}) {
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

  function switchMode() {
    setMessage('');
    setPassword('');
    setBootstrapToken('');
    onSwitch(setup ? 'Sign in' : 'Setup');
  }

  const idleLabel = setup ? 'Create owner account' : 'Sign in';
  return (
    <article className="account auth-card">
      <h2>{setup ? 'Set up owner account' : 'Sign in'}</h2>
      {setup && (
        <p className="muted">
          Needs the one-time <code>GL_BOOTSTRAP_TOKEN</code> from the API environment.
        </p>
      )}
      <form onSubmit={submit}>
        <div className="account-field">
          <label htmlFor="gl-username">Username</label>
          <input id="gl-username" required autoComplete="username" pattern="[A-Za-z0-9_]{3,32}" aria-describedby={setup ? 'gl-username-hint' : undefined} value={username} onChange={(e) => setUsername(e.target.value)}/>
          {setup && <small id="gl-username-hint">3–32 letters, numbers, or underscores.</small>}
        </div>
        <PasswordField key={setup ? 'setup' : 'login'} label="Password" minLength={setup ? 12 : 1}
          autoComplete={setup ? 'new-password' : 'current-password'} hint={setup ? 'At least 12 characters.' : null}
          value={password} onChange={(e) => setPassword(e.target.value)}/>
        {setup && <PasswordField label="Bootstrap token" toggleNoun="bootstrap token" autoComplete="off"
          value={bootstrapToken} onChange={(e) => setBootstrapToken(e.target.value)}/>}
        <button disabled={busy} className="primary" type="submit">{busy ? 'Checking…' : idleLabel}</button>
      </form>
      <p role="status" className={message ? 'auth-error' : 'auth-status'}>{message}</p>
      {!setup && (
        <details>
          <summary>Forgot password?</summary>
          <p>Ask the person who manages this installation to reset your local account password
            using the administrative CLI in <code>docs/AUTH.md</code>. There is no email reset
            link or online reset form.</p>
        </details>
      )}
      {bootstrapRequired && (
        <button type="button" className="link-button" onClick={switchMode}>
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
  const [confirmation, setConfirmation] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = confirmation !== newPassword;

  async function submit(event) {
    event.preventDefault();
    setAttempted(true);
    setMessage('');
    if (mismatch) {
      event.currentTarget.elements.namedItem('confirmation').focus();
      return;
    }
    setBusy(true);
    try {
      const r = await client.changePassword({currentPassword, newPassword}, session.csrfToken);
      if (!r.ok) throw Error(r.body?.error || 'Password change failed');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmation('');
      onSignedOut();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <article>
      <h2>Account identity</h2>
      <p>Signed in as <strong>{session.username}</strong>.</p>
      <small>Garage owner: <code>{session.ownerKey}</code></small>
    </article>
    <article className="settings-security">
      <h2>Security</h2>
      <p>Changing your password signs you out on every device, including this one.</p>
      <form onSubmit={submit}>
        <PasswordField
          label="Current password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          minLength={12}
          hint="Use at least 12 characters."
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
        <PasswordField label="Confirm new password" name="confirmation" autoComplete="new-password"
          value={confirmation} onChange={(e) => setConfirmation(e.target.value)}
          aria-invalid={attempted && mismatch} aria-describedby={attempted && mismatch ? 'confirm-mismatch' : undefined}/>
        {attempted && mismatch && <span id="confirm-mismatch" role="alert">New passwords do not match.</span>}
        <button className="primary" disabled={busy} type="submit">Change password</button>
      </form>
      {message && <p role="alert">{message}</p>}
    </article>
    </>
  );
}
