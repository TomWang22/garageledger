import './helpers/component-dom.js';
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {createServer} from 'vite';
import {evoReasonLabel} from '../src/evo-reasons.js';

let server, panels, evoPanels;
before(async () => {
  server = await createServer({configFile: false, optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: false, watch: null, ws: false}});
  panels = await server.ssrLoadModule('/src/CustomBuildPanels.jsx');
  evoPanels = await server.ssrLoadModule('/src/EvoTuningPanels.jsx');
});
after(() => server?.close());

function render(element) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(element));
  return {host, unmount: () => act(() => root.unmount())};
}

function confirmationProps(extra = {}) {
  return {
    changes: {
      changed: false,
      stars: {changed: false, before: 5, after: 5},
      eip: [],
      regular: [],
      profile: {changed: false},
    },
    limits: {},
    observation: {ok: true, hasValue: false, values: {}, edited: false, freshnessRequired: false},
    record: false,
    onRecord: () => {},
    staleSavedObservation: false,
    onBack: () => {},
    onConfirm: () => {},
    evoConfigurationChanged: true,
    performanceMode: 'calculated',
    calculatorSummary: {rank: 2548, remainingCredits: 0, missingEips: 0},
    ...extra,
  };
}

test('SaveConfirmation shows the EVO tuned rank instead of the Standard calculated rank', () => {
  const view = render(createElement(panels.SaveConfirmation, confirmationProps({
    evoTuned: {available: true, rank: 2698, baselineRank: 2548, reason: null},
  })));
  const text = view.host.textContent;
  assert.match(text, /EVO Tuned rank: 2,698/);
  assert.match(text, /original gold-max 2,548/);
  assert.doesNotMatch(text, /Calculated rank: 2,548/);
  view.unmount();
});

test('SaveConfirmation withholds the EVO tuned rank when unavailable', () => {
  const view = render(createElement(panels.SaveConfirmation, confirmationProps({
    evoTuned: {available: false, rank: null, baselineRank: null, reason: 'missing_selection'},
  })));
  const text = view.host.textContent;
  assert.match(text, /EVO Tuned rank withheld/);
  assert.match(text, /One or more EVO components not recorded/);
  assert.doesNotMatch(text, /Calculated rank/);
  assert.doesNotMatch(text, /missing_selection/);
  view.unmount();
});

test('SaveConfirmation keeps the Standard calculated rank when EVO is not active', () => {
  const view = render(createElement(panels.SaveConfirmation, confirmationProps({evoTuned: null})));
  assert.match(view.host.textContent, /Calculated rank: 2,548/);
  view.unmount();
});

test('EVO comparison panel humanizes reason codes', () => {
  const view = render(createElement(evoPanels.EvoPerformanceComparisonSection, {
    evaluation: {available: false, reason: 'standard_parts_not_gold_max', baseline: null},
    goldMaxOk: false,
  }));
  assert.match(view.host.textContent, /Effective tuned performance unavailable: Standard upgrades are not at gold-max/);
  assert.doesNotMatch(view.host.textContent, /standard_parts_not_gold_max/);
  view.unmount();
});

test('reason labels fall back to readable text', () => {
  assert.equal(evoReasonLabel('evo_cross_workspace_gated'), 'EVO Tuned results are not enabled on this page yet');
  assert.equal(evoReasonLabel('some_new_code'), 'Some new code');
  assert.equal(evoReasonLabel(null), 'Incomplete configuration');
});
