const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

async function panel() {
  const elements = {}, requests = [], local = {}, stored = {};
  const element = id => elements[id] ||= { value: '', textContent: '', hidden: false, disabled: false, dataset: {}, files: [], listeners: {},
    addEventListener(type, callback) { this.listeners[type] = callback; } };
  const context = vm.createContext({ console, URL, Blob, FormData, AbortSignal, setTimeout,
    document: { getElementById: element, querySelectorAll: () => Object.values(elements), createElement: () => ({ click() {} }) },
    chrome: {
      storage: { session: { async get() { return stored; }, async set(data) { Object.assign(stored, data); }, async remove(key) { delete stored[key]; } },
        local: { async get() { return local; }, async set(data) { Object.assign(local, data); } } },
      permissions: { async request() { return true; } },
      tabs: { async query() { return [{ id: 1 }]; } },
      scripting: { async executeScript() { return [{ result: 'Synthetic selected contact customer@example.com' }]; } }
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, status: 200, async json() { return url.endsWith('/login') ? { token: 'test-token' } :
        { data: { action: 'REDACT', protectedPrompt: '<REDACTED_EMAIL>', reply: '<script>unsafe()</script>', requestId: 'test-request', reason: 'Protected', forwarded: !url.endsWith('/scan') } }; } };
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../panel.js'), 'utf8') + '\n globalThis.hooks = {gatewayAddress, api, task, documentRequest, logout, show};', context);
  await new Promise(resolve => setImmediate(resolve));
  async function login() {
    element('gateway').value = 'http://localhost:3080'; element('email').value = 'demo@example.test'; element('password').value = 'DemoOnly_Test123!';
    element('login').listeners.submit({ preventDefault() {} });
    await new Promise(resolve => setImmediate(resolve));
  }
  return { context, element, requests, local, stored, login };
}

test('gateway validation rejects external HTTP, credentials and URL paths', async () => {
  const { context } = await panel();
  for (const bad of ['http://example.com', 'https://user:secret@example.com', 'https://example.com/path', 'https://example.com?key=secret', 'file:///tmp/x']) {
    assert.throws(() => context.hooks.gatewayAddress(bad));
  }
  assert.equal(context.hooks.gatewayAddress('https://gateway.example.test'), 'https://gateway.example.test');
  assert.equal(context.hooks.gatewayAddress('http://192.168.1.17:3080'), 'http://192.168.1.17:3080');
});

test('sign-in retains token only in session storage and clears passwords and content on logout', async () => {
  const state = await panel(); await state.login();
  assert.equal(state.stored.easpSession.token, 'test-token');
  assert.deepEqual(state.local, { gatewayOrigin: 'http://localhost:3080' });
  assert.equal(state.element('password').value, '');
  assert.equal(state.element('workspace').hidden, false);
  assert.equal(state.requests[0].options.redirect, 'error');
  state.element('message').value = 'private draft';
  await state.context.hooks.logout();
  assert.equal(state.stored.easpSession, undefined); assert.equal(state.element('message').value, '');
});

test('selection import makes no network call and protected chat renders replies as plain text', async () => {
  const state = await panel(); await state.login();
  await state.element('selection').listeners.click();
  assert.equal(state.requests.length, 1);
  assert.match(state.element('message').value, /customer@example.com/);
  await state.element('send').listeners.click();
  assert.equal(state.requests[1].url, 'http://localhost:3080/api/v1/gateway/browser/chat');
  assert.equal(state.requests[1].options.headers.Authorization, 'Bearer test-token');
  assert.equal(state.element('reply').textContent, '<script>unsafe()</script>');
  assert.equal(state.element('message').value, '');
  assert.equal(JSON.stringify([state.local, state.stored]).includes('customer@example.com'), false);
});

test('MFA codes are sent for sign-in and immediately cleared without storage retention', async () => {
  const state = await panel(); state.element('otp').value = '123456'; await state.login();
  assert.equal(JSON.parse(state.requests[0].options.body).otp, '123456');
  assert.equal(state.element('otp').value, '');
  assert.ok(!JSON.stringify([state.local, state.stored]).includes('123456'));
});

test('document delivery requires preview and resubmits the same original for server inspection', async () => {
  const state = await panel(); await state.login();
  const file = new Blob(['customer@example.com']); state.element('file').files = [file];
  await assert.rejects(state.context.hooks.documentRequest(true), /Scan this document/);
  await state.context.hooks.documentRequest(false);
  await state.context.hooks.documentRequest(true);
  assert.ok(state.requests[1].url.endsWith('/documents/scan'));
  assert.ok(state.requests[2].url.endsWith('/documents/chat'));
  assert.equal(await state.requests[2].options.body.get('file').text(), 'customer@example.com');
  state.element('file').files = [new Blob(['different file'])];
  await assert.rejects(state.context.hooks.documentRequest(true), /Scan this document/);
});

test('draft previews do not send chat, edited content clears the preview, and clear removes temporary content', async () => {
  const state = await panel(); await state.login();
  state.element('message').value = 'customer@example.com';
  await state.element('check-draft').listeners.click();
  assert.ok(state.requests[1].url.endsWith('/browser/preview'));
  assert.equal(state.element('message').value, 'customer@example.com');
  assert.equal(state.element('result').hidden, false);
  state.element('message').listeners.input();
  assert.equal(state.element('result').hidden, true);
  state.element('clear-workspace').listeners.click();
  assert.equal(state.element('message').value, '');
  assert.equal(state.element('preview').textContent, '');
  assert.equal(state.element('reply').textContent, '');
  assert.equal(state.element('document-send').disabled, true);
  assert.ok(!JSON.stringify([state.local, state.stored]).includes('customer@example.com'));
});
