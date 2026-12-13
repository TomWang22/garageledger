import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {formatCredits, formatRank, formatStat, statPresentation} from '../src/asphalt-format.js';
import {buildStatText} from '../src/custom-build-view.js';

let vite;
let AuthenticatedHome;

before(async () => {
  vite = await createServer({configFile: false, server: {middlewareMode: true, hmr: false, watch: null, ws: false}});
  ({AuthenticatedHome} = await vite.ssrLoadModule('/src/AuthenticatedHome.jsx'));
});

after(async () => {
  await vite?.close();
});

test('Home loading never renders numeric ownership 0/0', () => {
  const html = renderToStaticMarkup(createElement(AuthenticatedHome, {
    username: 'op',
    cars: [],
    garageStatus: 'loading',
  }));
  assert.match(html, /Loading your garage/);
  assert.match(html, /home-card-metrics-placeholder|home-metric-skeleton/);
  assert.doesNotMatch(html, /\b0 unlocked\b/);
  assert.doesNotMatch(html, /0 unlocked vehicles · 0 locked/);
});

test('Home empty and error stay distinct; Retry present on error', () => {
  const empty = renderToStaticMarkup(createElement(AuthenticatedHome, {
    cars: [],
    garageStatus: 'empty',
  }));
  assert.match(empty, /No vehicles in this garage yet/);

  const errored = renderToStaticMarkup(createElement(AuthenticatedHome, {
    cars: [],
    garageStatus: 'error',
    garageError: 'HTTP 503',
    onRetryHydrate: () => {},
  }));
  assert.match(errored, /Garage could not be loaded|could not be loaded/i);
  assert.match(errored, /Failed retrieval is not an empty garage/);
  assert.match(errored, />Retry</);
  assert.doesNotMatch(errored, /No vehicles in this garage yet/);
});

test('Home ready shows ownership tallies from cars', () => {
  const cars = [
    {active: true, raw: {carId: 'a', car: 'A', locked: false}},
    {active: true, raw: {carId: 'b', car: 'B', locked: true}},
  ];
  const html = renderToStaticMarkup(createElement(AuthenticatedHome, {
    cars,
    garageStatus: 'ready',
  }));
  assert.match(html, /1 unlocked vehicles · 1 locked/);
});

test('Import & Review CTA wiring reaches existing nav path', () => {
  const editor = fs.readFileSync(new URL('../src/ConfigurationEditor.jsx', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const collection = fs.readFileSync(new URL('../src/CollectionPage.jsx', import.meta.url), 'utf8');
  assert.match(editor, /Refresh \/ reconcile via Import/);
  assert.match(editor, /onOpenImportReview/);
  assert.match(collection, /onOpenImportReview/);
  assert.match(main, /onOpenImportReview=\{\(\)=>\{nav\('Import & Review'\)\}\}/);
});

test('Asphalt formatting samples across surfaces', () => {
  assert.equal(formatStat('top_speed_mph', 229.99, {unit: true}), '230 mph');
  assert.equal(formatStat('top_speed_mph', 194.74, {unit: true}), '194.7 mph');
  assert.equal(formatStat('acceleration', 80.184), '80.18');
  assert.equal(formatStat('handling', 77.81), '77.81');
  assert.equal(formatStat('nitro', 56.409), '56.41');
  assert.equal(formatRank(3064), '3,064');
  assert.equal(formatCredits(540000, {style: 'compact'}).text, '540K');
  const estimate = statPresentation('nitro', 56.409, {estimated: true});
  assert.equal(estimate.text, '56.41');
  assert.equal(estimate.estimated, true);
  assert.doesNotMatch(estimate.text, /≈/);
  assert.equal(buildStatText({state: 'estimate', value: 56.409}, 'nitro'), '56.41');
  assert.doesNotMatch(buildStatText({state: 'estimate', value: 56.409}, 'nitro'), /≈/);
});
