import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const shell = fs.readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
const artworkComponent = fs.readFileSync(new URL('../src/VehicleArtwork.jsx', import.meta.url), 'utf8');
const router = fs.readFileSync(new URL('../src/use-app-route.js', import.meta.url), 'utf8');

function rule(selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `missing selector ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('sticky navigation publishes one scroll offset for route content', () => {
  assert.match(rule(':root{'), /--gl-sticky-offset:72px/);
  assert.match(rule('html{'), /scroll-padding-top:var\(--gl-sticky-offset\)/);
  assert.match(rule('.app-main{'), /scroll-margin-top:var\(--gl-sticky-offset\)/);
  assert.match(css, /@media\(max-width:760px\)\{\s*:root\{--gl-sticky-offset:120px\}/);
});

test('route changes, including popstate, restore the workspace to the top', () => {
  assert.match(shell, /useEffect\(\(\) => \{\s*window\.scrollTo\(\{top:0,left:0,behavior:'auto'\}\);\s*\}, \[page\]\)/);
  assert.match(router, /history\.scrollRestoration = 'manual'/);
  assert.match(router, /history\.scrollRestoration = previousScrollRestoration/);
});

test('functional workspaces fill app-main while Home remains centered', () => {
  const workspaces = rule('.collection-page,.compare-layout,.investment,.overview{');
  assert.match(workspaces, /width:100%/);
  assert.match(workspaces, /max-width:none/);
  const home = rule('.authenticated-home{');
  assert.match(home, /max-width:1120px/);
  assert.match(home, /margin:0 auto/);
});

test('compact collection artwork spends less vertical space', () => {
  const artwork = rule('.cards.collection-grid[data-density="compact"] .vehicle-artwork{');
  assert.match(artwork, /--vehicle-artwork-ratio:12\/5/);
  assert.match(artwork, /min-height:72px/);
  assert.match(artworkComponent, /aspectRatio: 'var\(--vehicle-artwork-ratio, 16 \/ 9\)'/);
});

test('keyboard focus indicators remain visible', () => {
  const focus = rule('button:focus-visible,input:focus-visible,select:focus-visible{');
  assert.match(focus, /outline:2px solid var\(--gl-gold\)/);
  assert.match(focus, /outline-offset:2px/);
});
