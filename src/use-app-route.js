import {useCallback, useEffect, useRef, useState} from 'react';
import {APP_HOME, isAppPage, pageForPath, resolveRoute, returnPathAfterSignIn} from './app-routes.js';

function currentEntry() {
  const {pathname = '/', search = '', hash = ''} = globalThis.window?.location ?? {};
  return {pathname, search, hash};
}

const entryUrl = ({pathname, search, hash}) => pathname + search + hash;

/**
 * history.pushState routing. The query string (lab `?workspace=`) survives every
 * navigation. Hashes hold entry-specific view state. `leaveGuardRef.current`,
 * when set, can veto back/forward between pages and restore the previous entry.
 */
export function useAppRoute({ready, authMode, authenticated, bootstrapRequired, workspaceId}) {
  const [entry, setEntry] = useState(currentEntry);
  const {pathname, hash} = entry;
  const acceptedRef = useRef(entry);
  const leaveGuardRef = useRef(null);
  const returnPathRef = useRef(null);

  const navigate = useCallback((path, {replace = false, hash = ''} = {}) => {
    const current = currentEntry();
    const next = {pathname: path, search: current.search, hash};
    const url = entryUrl(next);
    if (url !== entryUrl(current)) window.history[replace ? 'replaceState' : 'pushState'](null, '', url);
    acceptedRef.current = next;
    setEntry(next);
  }, []);

  useEffect(() => {
    const {history} = window;
    const previousScrollRestoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    function onPopState() {
      const next = currentEntry();
      const leaving = pageForPath(next.pathname) !== pageForPath(acceptedRef.current.pathname);
      if (leaving && leaveGuardRef.current && !leaveGuardRef.current()) {
        history.pushState(null, '', entryUrl(acceptedRef.current));
        return;
      }
      acceptedRef.current = next;
      setEntry(next);
    }
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      history.scrollRestoration = previousScrollRestoration;
    };
  }, []);

  const route = ready ? resolveRoute({pathname, authMode, authenticated, bootstrapRequired, workspaceId}) : null;
  const target = route?.path ?? null;

  useEffect(() => {
    if (!target || target === pathname) return;
    if (!authenticated && target === '/login' && isAppPage(pageForPath(pathname))) {
      returnPathRef.current = returnPathAfterSignIn(pathname);
    }
    navigate(target, {replace: true, hash: pageForPath(target) === pageForPath(pathname) ? hash : ''});
  }, [target, pathname, hash, authenticated, navigate]);

  const takeReturnPath = useCallback(() => {
    const path = returnPathRef.current ?? APP_HOME;
    returnPathRef.current = null;
    return path;
  }, []);

  return {page: route?.page ?? null, hash, navigate, leaveGuardRef, takeReturnPath};
}
