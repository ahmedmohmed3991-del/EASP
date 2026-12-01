// Local synthetic integration checks. Never prints credentials or reference fingerprints.
const path = require('node:path');
const assert = require('node:assert/strict');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env.gateway'), quiet: true });
const origin = process.argv[2] || 'http://localhost:3080';
async function api(route, token, body, method = 'POST') {
  const response = await fetch(origin + '/api/v1/' + route, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { code: response.status, body: await response.json() };
}
async function login(role) { const result = await api('auth/login', null, { email: role + '@easp.local', password: process.env['GATEWAY_' + role.toUpperCase() + '_PASSWORD'] }); assert.equal(result.code, 200); return result.body.token; }
async function main() {
  const admin = await login('admin'), employee = await login('employee');
  const label = 'Synthetic demo document reference';
  const text = 'Project Aurora internal launch schedule includes confidential milestones for next quarter and unreleased product plans';
  let listed = await api('confidential', admin, null, 'GET'); assert.equal(listed.code, 200);
  let rule = listed.body.data.find(r => r.name === label);
  if (!rule) {
    const form = new FormData(); form.append('name', label); form.append('file', new Blob([text]), 'synthetic-reference.txt');
    const response = await fetch(origin + '/api/v1/confidential/documents', { method: 'POST', headers: { Authorization: 'Bearer ' + admin }, body: form });
    assert.equal(response.status, 201); rule = (await response.json()).data;
  }
  assert.ok(!JSON.stringify(rule).includes(text)); assert.equal(rule.hashes, undefined);
  assert.equal((await api('confidential', employee, null, 'GET')).code, 403);
  assert.equal((await api('confidential', employee, { name: 'Unauthorized', kind: 'PHRASE', text: 'Private draft' })).code, 403);
  await api('confidential/' + rule._id, admin, { isActive: true }, 'PATCH');
  const excerpt = 'Please summarize: internal launch schedule includes confidential milestones for next quarter';
  const stopped = await api('gateway/browser/inspect', employee, { message: excerpt });
  assert.equal(stopped.code, 200); assert.equal(stopped.body.data.action, 'BLOCK'); assert.equal(stopped.body.data.forwarded, false); assert.equal(stopped.body.data.protectedPrompt, undefined);
  const form = new FormData(); form.append('file', new Blob([excerpt]), 'synthetic-copy.txt');
  const document = await fetch(origin + '/api/v1/gateway/documents/scan', { method: 'POST', headers: { Authorization: 'Bearer ' + employee }, body: form });
  assert.equal(document.status, 200); assert.equal((await document.json()).data.action, 'BLOCK');
  const sim = await api('policies/simulate', admin, { text: excerpt, source: 'BROWSER_EXTENSION', destination: 'external' });
  assert.equal(sim.code, 200); assert.equal(sim.body.data.action, 'BLOCK');
  const pii = await api('gateway/browser/inspect', employee, { message: 'Contact customer@example.com' });
  assert.equal(pii.code, 200); assert.equal(pii.body.data.action, 'REDACT'); assert.equal(pii.body.data.forwarded, false); assert.ok(!pii.body.data.protectedPrompt.includes('customer@example.com'));
  await api('confidential/' + rule._id, admin, { isActive: false }, 'PATCH');
  try {
    const released = await api('gateway/browser/inspect', employee, { message: excerpt });
    assert.equal(released.code, 200); assert.equal(released.body.data.action, 'ALLOW');
  } finally { await api('confidential/' + rule._id, admin, { isActive: true }, 'PATCH'); }
  const events = await api('gateway/events', admin, null, 'GET');
  const event = events.body.data.events.find(e => e.requestId === stopped.body.data.requestId && e.stage === 'INPUT_BLOCKED');
  assert.ok(event?.incidentId); assert.equal(event.destination, 'external'); assert.ok(!JSON.stringify(event).includes(excerpt));
  console.log(JSON.stringify({ origin, passed: true, reference: label, checks: ['document reference upload', 'metadata only reference response', 'administrator-only registration', 'copied excerpt blocked', 'uploaded copy blocked', 'policy simulator parity', 'website PII redaction without AI', 'disable/re-enable enforcement', 'linked metadata-only incident'] }));
}
main().catch(error => { console.error('Confidential integration verification failed:', error.message); process.exitCode = 1; });
