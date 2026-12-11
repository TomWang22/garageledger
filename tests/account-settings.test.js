import './helpers/component-dom.js';
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {createServer} from 'vite';

let server, PasswordField, LocalAccountSettings;
before(async () => {
  server = await createServer({configFile: false, optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: false, watch: null}});
  ({PasswordField} = await server.ssrLoadModule('/src/PasswordField.jsx'));
  ({LocalAccountSettings} = await server.ssrLoadModule('/src/LocalAccountForm.jsx'));
});
after(() => server?.close());

function render(t, element) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  act(() => root.render(element));
  t.after(() => { act(() => root.unmount()); container.remove(); });
  return container;
}

test('password toggles target only their labelled input and never submit', (t) => {
  let submissions = 0;
  const form = render(t, createElement('form', {onSubmit(e) { e.preventDefault(); submissions++; }},
    ...['First', 'Second'].map((label) => createElement(PasswordField, {key: label, label}))));
  const [first, second] = form.querySelectorAll('input');
  const button = form.querySelector('button');
  assert.equal(first.labels[0].textContent, 'First');
  assert.equal(second.labels[0].textContent, 'Second');
  assert.equal(button.getAttribute('aria-controls'), first.id);
  assert.equal(button.type, 'button');
  for (const [type, name, pressed] of [['password', 'Show password', 'false'], ['text', 'Hide password', 'true']]) {
    assert.equal(first.type, type);
    assert.equal(second.type, 'password');
    assert.equal(button.getAttribute('aria-label'), name);
    assert.equal(button.getAttribute('aria-pressed'), pressed);
    act(() => button.click());
  }
  assert.equal(first.type, 'password');
  assert.equal(submissions, 0);
});

test('mismatched confirmation focuses the field and never calls changePassword', async (t) => {
  let changes = 0;
  const settings = render(t, createElement(LocalAccountSettings, {
    session: {username: 'synthetic', ownerKey: 'fixture', csrfToken: 'fixture'},
    client: {changePassword() { changes++; return {ok: true}; }},
    onSignedOut() {},
  }));
  const fields = settings.querySelectorAll('input');
  function type(input, value) {
    act(() => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new window.Event('input', {bubbles: true}));
    });
  }
  for (const [index, input] of fields.entries()) type(input, `disposable field ${index}`);
  const form = settings.querySelector('form');
  act(() => form.requestSubmit());
  assert.equal(changes, 0);
  assert.equal(document.activeElement, fields[2]);
  assert.match(settings.querySelector('[role=alert]').textContent, /do not match/);
  type(fields[2], fields[1].value);
  await act(async () => form.requestSubmit());
  assert.equal(changes, 1);
});
