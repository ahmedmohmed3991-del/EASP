import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const require = createRequire(import.meta.url);
const compiled = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/services/apiClient.js', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs',
  define: { 'import.meta.env': '{}' }
}).outputFiles[0].text;

function client() {
  const values = new Map(), pending = [], events = [];
  const storage = { getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'localStorage', 'window', 'fetch', compiled)(
    require, module, module.exports, storage, { dispatchEvent: event => events.push(event.type) },
    () => new Promise(resolve => pending.push(resolve)));
  return { api: module.exports, pending, events };
}

test('a late unauthorized response cannot log out a newer signed-in session', async () => {
  const { api, pending, events } = client();
  api.setAuthToken('old-session');
  const request = api.authApi.getMe();
  api.setAuthToken('new-session');
  api.setCurrentUser({ email: 'new-session@example.test' });
  pending[0](new Response(JSON.stringify({ error: 'Expired session' }), { status: 401 }));
  await assert.rejects(request, /Expired session/);
  assert.equal(api.getAuthToken(), 'new-session');
  assert.equal(api.getCurrentUser().email, 'new-session@example.test');
  assert.deepEqual(events, []);
});

test('an unauthorized response for the current session clears its local credentials', async () => {
  const { api, pending, events } = client();
  api.setAuthToken('current-session');
  api.setCurrentUser({ email: 'current@example.test' });
  const request = api.authApi.getMe();
  pending[0](new Response(JSON.stringify({ error: 'Expired session' }), { status: 401 }));
  await assert.rejects(request, /Expired session/);
  assert.equal(api.getAuthToken(), null);
  assert.equal(api.getCurrentUser(), null);
  assert.deepEqual(events, ['auth:logout']);
});
