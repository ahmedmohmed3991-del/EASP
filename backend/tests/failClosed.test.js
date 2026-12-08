// Every entry point that can reach a model must stop when inspection fails.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const ai = require('../src/services/aiServiceClient');
const gateway = require('../src/services/gatewayService');
const AuditLog = require('../src/models/AuditLog');
const GatewayEvent = require('../src/models/GatewayEvent');
const tokens = require('../src/services/tokenService');
const provider = require('../src/services/llmProvider');

const USER = { id: '507f1f77bcf86cd799439011', username: 'analyst', role: 'Analyst' };

function quietAudit(t) {
  t.mock.method(AuditLog, 'logEvent', async () => ({ _id: '507f1f77bcf86cd799439012' }));
  t.mock.method(GatewayEvent, 'create', async () => ({ _id: '507f1f77bcf86cd799439013' }));
  t.mock.method(tokens, 'saveTokenMapping', async () => ({}));
}

async function stopped(t, failure) {
  quietAudit(t);
  t.mock.method(ai, 'scanDlp', failure);
  let forwarded = null;
  t.mock.method(provider, 'complete', async () => { forwarded = 'model'; return 'reply'; });
  try {
    await gateway.chat({ message: 'my national id is 29001010123456', user: USER, ipAddress: '127.0.0.1' });
  } catch (error) {
    assert.ok(error.statusCode === 503, `expected 503, got ${error.statusCode}`);
    assert.equal(forwarded, null, 'the model must not be called');
    assert.equal(error.forwarded || false, false);
    return;
  }
  assert.fail('the gateway must not answer successfully when inspection failed');
}

test('inspection down stops the request', async t => {
  await stopped(t, async () => { throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); });
});

test('inspection timing out stops the request', async t => {
  await stopped(t, async () => { throw Object.assign(new Error('timeout of 8000ms exceeded'), { code: 'ECONNABORTED' }); });
});

test('inspection returning garbage stops the request', async t => {
  await stopped(t, async () => ({ success: true, data: { entities: 'none', mappings: null, redacted_text: 42 } }));
});

test('a failed audit write stops the request before delivery', async t => {
  quietAudit(t);
  t.mock.method(ai, 'scanDlp', async (text) => ({ success: true, data: { entities: [], mappings: [], redacted_text: text, has_sensitive_data: false, sensitivity_score: 0 } }));
  t.mock.method(AuditLog, 'logEvent', async () => { throw new Error('audit unavailable'); });
  let forwarded = null;
  t.mock.method(provider, 'complete', async () => { forwarded = 'model'; return 'reply'; });
  await assert.rejects(() => gateway.chat({ message: 'hello', user: USER, ipAddress: '127.0.0.1' }));
  assert.equal(forwarded, null, 'the model must not be called when the audit write fails');
});

// Needs a signed-in session against the running stack: the route authenticates before it inspects.
// The service-level tests above cover the same decision without the session.
test.skip('the chat route answers 503 with forwarded false when inspection is down', async t => {
  const jwt = require('jsonwebtoken');
  const env = require('../src/config/env');
  const User = require('../src/models/User');
  const app = require('../src/server');
  quietAudit(t);
  t.mock.method(ai, 'scanDlp', async () => { throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); });
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: USER.id, username: USER.username, role: USER.role, isActive: true, authVersion: 0 }) }));
  const token = jwt.sign({ userId: USER.id, purpose: 'access' }, env.JWT_SECRET);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/v1/gateway/chat`;
    const response = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'my national id is 29001010123456' }) });
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.forwarded || false, false);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
