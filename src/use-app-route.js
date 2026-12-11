import {useCallback, useEffect, useRef, useState} from 'react';
import {isAppPage, pageForPath, resolveRoute, returnPathAfterSignIn} from './app-routes.js';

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

  const navigate = useCallback((path, {replace = false, search, hash = '', signInReturn} = {}) => {
    const current = currentEntry();
    const next = {pathname: path, search: search ?? current.search, hash};
    const url = entryUrl(next);
    if (url !== entryUrl(current)) {
      // Keep the deep link with the auth entry, including across a login reload.
      const {history} = window;
      const destination = path === '/login' || path === '/setup'
        ? signInReturn ?? history.state?.signInReturn
        : null;
      history[replace ? 'replaceState' : 'pushState'](destination ? {signInReturn: destination} : null, '', url);
    }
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
    const requestedPage = pageForPath(pathname);
    navigate(target, {
      replace: true,
      hash: pageForPath(target) === requestedPage ? hash : '',
      signInReturn: !authenticated && target === '/login' && isAppPage(requestedPage) ? entry : undefined,
    });
  }, [target, entry, pathname, hash, authenticated, navigate]);

  const resumeAfterSignIn = useCallback(() => {
    const destination = window.history.state?.signInReturn;
    navigate(returnPathAfterSignIn(destination?.pathname), {
      replace: true, search: destination?.search, hash: destination?.hash,
    });
  }, [navigate]);

  return {page: route?.page ?? null, hash, navigate, leaveGuardRef, resumeAfterSignIn};
}
