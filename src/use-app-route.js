import {useCallback, useEffect, useRef, useState} from 'react';
import {APP_HOME, isAppPage, pageForPath, resolveRoute, returnPathAfterSignIn} from './app-routes.js';

const currentPath = () => (typeof location === 'undefined' ? '/' : location.pathname);

/**
 * history.pushState routing. The query string (lab `?workspace=`) survives every
 * navigation. `leaveGuardRef.current`, when set, can veto back/forward between
 * pages; a vetoed popstate pushes the previous path back.
 */
export function useAppRoute({ready, authMode, authenticated, bootstrapRequired, workspaceId}) {
  const [pathname, setPathname] = useState(currentPath);
  const acceptedRef = useRef(pathname);
  const leaveGuardRef = useRef(null);
  const returnPathRef = useRef(null);

  const navigate = useCallback((path, {replace = false} = {}) => {
    if (path !== location.pathname) history[replace ? 'replaceState' : 'pushState'](null, '', path + location.search);
    acceptedRef.current = path;
    setPathname(path);
  }, []);

  useEffect(() => {
    const previousScrollRestoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    function onPopState() {
      const next = location.pathname;
      const leaving = pageForPath(next) !== pageForPath(acceptedRef.current);
      if (leaving && leaveGuardRef.current && !leaveGuardRef.current()) {
        history.pushState(null, '', acceptedRef.current + location.search);
        return;
      }
      acceptedRef.current = next;
      setPathname(next);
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
    navigate(target, {replace: true});
  }, [target, pathname, authenticated, navigate]);

  const takeReturnPath = useCallback(() => {
    const path = returnPathRef.current ?? APP_HOME;
    returnPathRef.current = null;
    return path;
  }, []);

  return {page: route?.page ?? null, navigate, leaveGuardRef, takeReturnPath};
}
