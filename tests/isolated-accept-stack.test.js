import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('isolated stack resolves repo root from the env file before starting UI or API', async () => {
  const src = await readFile(new URL('../scripts/gl-isolated-accept-stack.sh', import.meta.url), 'utf8');
  const loadAt = src.indexOf('load_env()');
  const rootAt = src.indexOf('resolve_repo_root()');
  assert.ok(loadAt >= 0, 'load_env is required');
  assert.ok(rootAt >= 0, 'resolve_repo_root is required');
  assert.match(src, /GL_ISOLATED_REPO_ROOT/);
  assert.match(src, /load_env\nresolve_repo_root/);
  assert.match(src, /resolve_repo_root\(\) \{\n(?:.*\n)*?  REPO_ROOT="\$\{GL_ISOLATED_REPO_ROOT:-\/Users\/tom\/garageledger-rc\}"/);
});

test('isolated status reports the live UI and API working directories', async () => {
  const src = await readFile(new URL('../scripts/gl-isolated-accept-stack.sh', import.meta.url), 'utf8');
  assert.match(src, /api_cwd=/);
  assert.match(src, /ui_cwd=/);
  assert.match(src, /listener_cwd/);
});

test('isolated ensure restarts a healthy API when the process cwd or server code is stale', async () => {
  const src = await readFile(new URL('../scripts/gl-isolated-accept-stack.sh', import.meta.url), 'utf8');
  assert.match(src, /api_is_stale/);
  assert.match(src, /ui_is_stale/);
  assert.match(src, /if ! api_healthy \|\| api_is_stale; then/);
  assert.match(src, /if ! ui_healthy \|\| ui_is_stale; then/);
  assert.match(src, /ensure_ui\n  ensure_api/);
});
