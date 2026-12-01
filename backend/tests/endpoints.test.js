const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const env = require('../src/config/env');
const app = require('../src/server');
const User = require('../src/models/User');
const Device = require('../src/models/EndpointDevice');
const Scan = require('../src/models/EndpointScan');
const Policy = require('../src/models/ClassificationPolicy');
const Audit = require('../src/models/AuditLog');
const Incident = require('../src/models/Incident');
const Event = require('../src/models/GatewayEvent');
const inspection = require('../src/services/endpointInspection');
const rules = require('../src/services/documentClassification');
const owner = { id: '507f1f77bcf86cd799439011', _id: '507f1f77bcf86cd799439011', username: 'Verifier', role: 'Administrator', isActive: true };
const deviceId = '507f1f77bcf86cd799439012', raw = 'a'.repeat(64), credential = 'ep_' + deviceId + '.' + raw;
const device = { _id: deviceId, ownerId: owner.id, credentialHash: createHash('sha256').update(raw).digest('hex') };
const server = app.listen(0, '127.0.0.1'); after(() => server.close());
async function request(route, body, token, method = 'POST') { if (!server.listening) await new Promise(r => server.once('listening', r)); const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/endpoints/' + route, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}) }); return { code: response.status, body: await response.json() }; }
function auth(t, overrides = {}) { t.mock.method(Device, 'findById', () => ({ select: async () => ({ ...device, ...overrides }) })); t.mock.method(User, 'findById', async () => owner); }
function upload(content, scanId) { const form = new FormData(); form.append('scanId', scanId); form.append('fileRef', 'b'.repeat(64)); form.append('file', new Blob([content]), 'private-filename.txt'); return form; }

test('classification respects reference/credential priority and cannot downgrade them', () => {
  assert.equal(rules.classify('public notes').label, 'PUBLIC');
  assert.equal(rules.classify('Classification: CONFIDENTIAL\nDraft').label, 'CONFIDENTIAL');
  assert.equal(rules.classify('Please explain confidentiality.').label, 'PUBLIC');
  const personal = [{ category: 'PII' }]; assert.equal(rules.classify('Public\nNotes', personal).label, 'INTERNAL');
  assert.equal(rules.decide(rules.classify('Internal use only\nNotes'), []), 'ESCALATE');
  for (const c of [rules.classify('Public', [{ category: 'CREDENTIAL' }]), rules.classify('Public', [], [{}])]) assert.equal(rules.decide(c, [], { CONFIDENTIAL: 'ESCALATE' }), 'BLOCK');
  assert.throws(() => rules.validate({ ...rules.defaults, CONFIDENTIAL: 'ALLOW' }));
});
test('revoked devices and disabled owners cannot heartbeat or scan', async t => {
  auth(t, { revokedAt: new Date() }); assert.equal((await request('heartbeat', { health: 'READY', monitoredFiles: 1 }, credential)).code, 401);
  Device.findById.mock.mockImplementation(() => ({ select: async () => device })); User.findById.mock.mockImplementation(async () => ({ ...owner, isActive: false }));
  assert.equal((await request('scan', upload('synthetic', randomUUID()), credential)).code, 401);
  assert.equal((await request('heartbeat', {}, 'ep_' + deviceId + '.' + '0'.repeat(64))).code, 401);
});
test('device credentials cannot read SOC APIs and employees cannot enroll devices', async t => {
  t.mock.method(User, 'findById', async () => ({ ...owner, role: 'Employee' }));
  assert.equal((await request('devices', null, credential, 'GET')).code, 401);
  assert.equal((await request('devices', { name: 'Invalid owner' }, jwt.sign({ userId: owner.id }, env.JWT_SECRET))).code, 403);
});
test('single-use enrollment refuses a competing or repeated claim', async t => {
  t.mock.method(Device, 'findOne', () => ({ lean: async () => ({ ...device }) })); t.mock.method(User, 'findById', async () => owner); t.mock.method(Audit, 'logEvent', async () => ({}));
  let used = false; t.mock.method(Device, 'findOneAndUpdate', async () => { if (used) return null; used = true; return { ...device, enrolledAt: new Date() }; });
  const data = { deviceId, enrollmentToken: raw }; const replies = await Promise.all([request('claim', data), request('claim', data)]);
  assert.deepEqual(replies.map(r => r.code).sort(), [201, 400]);
});
test('scan retries are idempotent, changed bytes are rejected and fingerprints are withheld', async t => {
  auth(t); let stored = null, inspections = 0, increments = 0;
  t.mock.method(Scan, 'findOne', () => ({ select: () => ({ lean: async () => stored }) }));
  t.mock.method(Scan, 'create', async input => { stored = { ...input, _id: owner.id, requestId: randomUUID() }; return stored; });
  t.mock.method(Scan, 'findByIdAndUpdate', async (id, update) => { Object.assign(stored, update.$set); return stored; });
  t.mock.method(Device, 'updateOne', async () => { increments++; });
  t.mock.method(inspection, 'inspect', async input => { inspections++; assert.equal(input.buffer.toString(), 'synthetic content'); return { classification: 'PUBLIC', action: 'ALLOW', entityTypes: [] }; });
  const scanId = randomUUID(); const first = await request('scan', upload('synthetic content', scanId), credential); const repeated = await request('scan', upload('synthetic content', scanId), credential);
  assert.equal(first.code, 200); assert.equal(repeated.code, 200); assert.equal(inspections, 1); assert.equal(increments, 1);
  assert.equal((await request('scan', upload('changed content', scanId), credential)).code, 409);
  assert.ok(!JSON.stringify(first.body).includes('private-filename')); assert.equal(first.body.data.contentFingerprint, undefined); assert.equal(repeated.body.data.contentFingerprint, undefined);
});
test('confidential endpoint inspection logs metadata only and persistence outages withhold verdicts', async t => {
  const ai = require('../src/services/aiServiceClient'), confidential = require('../src/services/confidentialDetection');
  const text = 'Synthetic secret reference text';
  t.mock.method(ai, 'extractDocument', async () => ({ success: true, data: { text } }));
  t.mock.method(ai, 'scanDlp', async () => ({ success: true, data: { sensitivity_score: 0, has_sensitive_data: false, entities: [], mappings: [], redacted_text: text } }));
  t.mock.method(confidential, 'inspect', async () => [{ entity_type: 'CONFIDENTIAL_DOCUMENT', category: 'CONFIDENTIAL', start: 0, end: 10 }]);
  t.mock.method(Policy, 'findOne', () => ({ lean: async () => null }));
  const metadata = []; t.mock.method(Audit, 'logEvent', async d => { metadata.push(d); return { _id: owner.id }; });
  t.mock.method(Incident, 'findOneAndUpdate', async (f, d) => { metadata.push(d); return { _id: owner.id }; }); t.mock.method(Event, 'create', async d => { metadata.push(d); return d; });
  const model = t.mock.method(require('../src/services/llmProvider'), 'complete', async () => { throw Error('Model must not be called'); });
  const input = { device, scan: { scanId: randomUUID(), requestId: randomUUID(), fileRef: 'b'.repeat(64) }, buffer: Buffer.from(text), format: 'txt' };
  const result = await inspection.inspect(input); assert.equal(result.action, 'BLOCK'); assert.equal(result.classification, 'CONFIDENTIAL'); assert.ok(result.incidentId); assert.ok(!JSON.stringify(metadata).includes(text)); assert.equal(model.mock.callCount(), 0);
  Audit.logEvent.mock.mockImplementation(async () => { throw Error('Unavailable'); }); await assert.rejects(inspection.inspect(input));
});
