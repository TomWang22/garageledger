/**
 * Path routing for the public site and the authenticated app.
 * Pages stay the source of truth for what renders; paths only mirror them so
 * reload, back/forward, and shared links land on the same page.
 */
import {LOCAL_ACCOUNT_MODE} from './local-account.js';

export const APP_PAGES = ['Home', 'My Garage', 'Compare', 'Investment', 'Import & Review', 'Overview', 'Settings'];
export const PRIMARY_NAV_PAGES = APP_PAGES.filter((page) => page !== 'Settings');
export const PUBLIC_PAGES = ['Landing', 'Sign in', 'Setup'];
export const APP_HOME = '/app';

export function pathForPage(page) {
  switch (page) {
    case 'Landing':
      return '/';
    case 'Sign in':
      return '/login';
    case 'Setup':
      return '/setup';
    case 'Home':
      return APP_HOME;
    case 'Overview':
      return '/app/overview';
    case 'My Garage':
      return '/app/garage';
    case 'Compare':
      return '/app/compare';
    case 'Investment':
      return '/app/investment';
    case 'Import & Review':
      return '/app/import';
    case 'Settings':
      return '/app/settings';
    default: {
      const unknown = page;
      throw new Error('Unknown page: ' + unknown);
    }
  }
}

const PAGE_BY_PATH = new Map([...PUBLIC_PAGES, ...APP_PAGES].map((page) => [pathForPage(page), page]));

/** Trailing slashes and case do not matter; unknown paths return null. */
export function pageForPath(pathname) {
  const trimmed = String(pathname || '/').replace(/\/+$/, '').toLowerCase() || '/';
  return PAGE_BY_PATH.get(trimmed) ?? null;
}

export function isAppPage(page) {
  return APP_PAGES.includes(page);
}

/**
 * Where a path should land for the current auth state.
 * - Signed-in users skip /login and /setup.
 * - /setup only exists in local_account mode while bootstrap is still open.
 * - local_account: /app/* needs a session.
 * - lab / guest modes (local, account, API unreachable): /app/* opens the browser
 *   workspace directly; a named ?workspace= or an account session skips the landing.
 * The browser URL should be replaced whenever `path` differs from `pathname`.
 */
export function resolveRoute({pathname, authMode = null, authenticated = false, bootstrapRequired = false, workspaceId = null} = {}) {
  const requested = pageForPath(pathname);
  const localAccount = authMode === LOCAL_ACCOUNT_MODE;
  let page = requested ?? (authenticated ? 'Home' : 'Landing');
  if (authenticated && (page === 'Sign in' || page === 'Setup')) page = 'Home';
  else if (page === 'Setup' && !(localAccount && bootstrapRequired)) page = 'Sign in';
  else if (localAccount && !authenticated && isAppPage(page)) page = 'Sign in';
  else if (!localAccount && page === 'Landing' && workspaceId) page = 'Home';
  return {page, path: pathForPage(page)};
}

/** Remember the protected page a signed-out visitor asked for so sign-in can return there. */
export function returnPathAfterSignIn(pathname) {
  const page = pageForPath(pathname);
  return page && isAppPage(page) ? pathForPage(page) : APP_HOME;
}
