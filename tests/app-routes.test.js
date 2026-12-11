import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  APP_HOME,
  APP_PAGES,
  PUBLIC_PAGES,
  isAppPage,
  pageForPath,
  pathForPage,
  resolveRoute,
  returnPathAfterSignIn,
} from '../src/app-routes.js';

const LOCAL = 'local_account';

test('every page has one path and maps back to itself', () => {
  assert.deepEqual(
    [...PUBLIC_PAGES, ...APP_PAGES].map(pathForPage),
    ['/', '/login', '/setup', '/app', '/app/garage', '/app/compare', '/app/investment', '/app/import', '/app/overview', '/app/settings'],
  );
  assert.equal(pageForPath('/app'), 'Home');
  assert.equal(pageForPath('/app/overview'), 'Overview');
  assert.equal(pathForPage('Home'), '/app');
  assert.equal(pathForPage('Overview'), '/app/overview');
  for (const page of [...PUBLIC_PAGES, ...APP_PAGES]) assert.equal(pageForPath(pathForPage(page)), page);
  assert.throws(() => pathForPage('Onboarding'), /Unknown page/);
});

test('paths ignore trailing slashes and case; unknown paths are null', () => {
  assert.equal(pageForPath('/app/'), 'Home');
  assert.equal(pageForPath('/APP/Garage'), 'My Garage');
  assert.equal(pageForPath(''), 'Landing');
  assert.equal(pageForPath('/app/nope'), null);
  assert.equal(pageForPath('/workspace'), null);
  assert.equal(isAppPage('Settings'), true);
  assert.equal(isAppPage('Sign in'), false);
});

test('local_account: signed-out visitors see public pages; /app/* goes to /login', () => {
  const out = {authMode: LOCAL, authenticated: false, bootstrapRequired: false};
  assert.deepEqual(resolveRoute({...out, pathname: '/'}), {page: 'Landing', path: '/'});
  assert.deepEqual(resolveRoute({...out, pathname: '/login'}), {page: 'Sign in', path: '/login'});
  assert.deepEqual(resolveRoute({...out, pathname: '/app/compare'}), {page: 'Sign in', path: '/login'});
  assert.deepEqual(resolveRoute({...out, pathname: '/setup'}), {page: 'Sign in', path: '/login'});
  assert.deepEqual(resolveRoute({...out, pathname: '/setup', bootstrapRequired: true}), {page: 'Setup', path: '/setup'});
  assert.deepEqual(resolveRoute({...out, pathname: '/nowhere'}), {page: 'Landing', path: '/'});
});

test('local_account: signed-in users skip /login and /setup but may view the landing', () => {
  const inn = {authMode: LOCAL, authenticated: true};
  assert.deepEqual(resolveRoute({...inn, pathname: '/login'}), {page: 'Home', path: APP_HOME});
  assert.deepEqual(resolveRoute({...inn, pathname: '/setup', bootstrapRequired: true}), {page: 'Home', path: APP_HOME});
  assert.deepEqual(resolveRoute({...inn, pathname: '/app/investment'}), {page: 'Investment', path: '/app/investment'});
  assert.deepEqual(resolveRoute({...inn, pathname: '/'}), {page: 'Landing', path: '/'});
  assert.deepEqual(resolveRoute({...inn, pathname: '/nowhere'}), {page: 'Home', path: APP_HOME});
});

test('local_account ignores ?workspace= for routing', () => {
  const route = resolveRoute({authMode: LOCAL, authenticated: false, pathname: '/', workspaceId: 'personal-garage'});
  assert.deepEqual(route, {page: 'Landing', path: '/'});
});

test('lab and guest modes open /app/* directly; named slots skip the landing', () => {
  for (const authMode of ['local', 'account', null]) {
    assert.deepEqual(resolveRoute({authMode, pathname: '/'}), {page: 'Landing', path: '/'});
    assert.deepEqual(resolveRoute({authMode, pathname: '/app/import'}), {page: 'Import & Review', path: '/app/import'});
    assert.deepEqual(resolveRoute({authMode, pathname: '/setup'}), {page: 'Sign in', path: '/login'});
    assert.deepEqual(resolveRoute({authMode, pathname: '/', workspaceId: 'validation-rc1-276'}), {page: 'Home', path: APP_HOME});
  }
  assert.deepEqual(resolveRoute({authMode: 'account', authenticated: true, pathname: '/'}), {page: 'Landing', path: '/'});
  assert.deepEqual(resolveRoute({authMode: 'account', authenticated: true, pathname: '/login'}), {page: 'Home', path: APP_HOME});
});

test('sign-in returns to the protected page that was requested', () => {
  assert.equal(returnPathAfterSignIn('/app/compare'), '/app/compare');
  assert.equal(returnPathAfterSignIn('/app/settings/'), '/app/settings');
  assert.equal(returnPathAfterSignIn('/login'), APP_HOME);
  assert.equal(returnPathAfterSignIn('/elsewhere'), APP_HOME);
});

test('router keeps the query string and lets unsaved drafts veto back/forward', () => {
  const hook = fs.readFileSync(new URL('../src/use-app-route.js', import.meta.url), 'utf8');
  assert.match(hook, /history\[replace \? 'replaceState' : 'pushState'\]\(null, '', path \+ location\.search\)/);
  assert.match(hook, /addEventListener\('popstate'/);
  assert.match(hook, /leaveGuardRef\.current\(\)/);
  assert.doesNotMatch(hook, /react-router/);
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal('react-router' in (pkg.dependencies ?? {}), false);
  assert.equal('react-router-dom' in (pkg.dependencies ?? {}), false);
});
