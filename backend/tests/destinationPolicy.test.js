// Destination-aware classification: content decides the label, the destination decides the floor.
// These are pure functions; no database or inspection service is needed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../src/services/destinationPolicy');
const classification = require('../src/services/documentClassification');

const nationalId = { entity_type: 'EGYPT_NATIONAL_ID', category: 'PII' };

test('confidential content escalates to an external destination and redacts locally', () => {
  const marked = classification.classify('Classification: CONFIDENTIAL\nDraft plan', [nationalId]);
  assert.equal(marked.label, 'CONFIDENTIAL');
  assert.equal(policy.decide(marked, [nationalId], 'external'), 'ESCALATE');
  assert.equal(policy.decide(marked, [nationalId], 'local'), 'REDACT');
});

test('public content is not tightened by the matrix', () => {
  const open = classification.classify('Explain how solar panels work in one sentence.', []);
  assert.equal(open.label, 'PUBLIC');
  assert.equal(policy.decide(open, [], 'external'), 'ALLOW');
  assert.equal(policy.decide(open, [], 'local'), 'ALLOW');
});

test('credentials and registered references stay blocked at every destination', () => {
  const credential = classification.classify('password=DemoOnly_123', [{ category: 'CREDENTIAL' }]);
  assert.equal(credential.hardBlock, true);
  for (const destination of ['local', 'external']) {
    assert.equal(policy.decide(credential, [{ category: 'CREDENTIAL' }], destination), 'BLOCK');
  }
});

test('an unknown destination takes the stricter column and an unknown label fails closed', () => {
  const marked = classification.classify('Classification: CONFIDENTIAL\nDraft plan', [nationalId]);
  assert.equal(policy.decide(marked, [nationalId], 'somewhere-else'), 'ESCALATE');
  assert.throws(() => policy.decide({ label: 'SECRET' }, [nationalId], 'local'), /Classification policy unavailable/);
  assert.throws(() => policy.decide(null, [nationalId], 'local'), /Classification policy unavailable/);
});

test('a REDACT floor with no fields to redact escalates instead of releasing', () => {
  const marked = classification.classify('Internal use only\nNotes', []);
  assert.equal(marked.label, 'INTERNAL');
  assert.equal(policy.decide(marked, [], 'local'), 'ESCALATE');
  assert.equal(policy.decide(marked, [nationalId], 'local'), 'REDACT');
});

test('a rule may tighten the floor but the floor never lowers a decision', () => {
  assert.equal(policy.raise('BLOCK', 'REDACT'), 'BLOCK');
  assert.equal(policy.raise('ALLOW', 'ESCALATE'), 'ESCALATE');
  assert.equal(policy.raise('REDACT', 'REDACT'), 'REDACT');
  assert.equal(policy.raise('REDACT', null), 'REDACT');
  assert.equal(policy.raise('ALLOW', undefined), 'ALLOW');
  assert.equal(policy.raise('ALLOW', 'not-an-action'), 'BLOCK');
});

test('the matrix refuses a policy that would allow confidential content out', () => {
  assert.throws(() => policy.validateMatrix({
    PUBLIC: { local: 'ALLOW', external: 'ALLOW' },
    INTERNAL: { local: 'REDACT', external: 'REDACT' },
    CONFIDENTIAL: { local: 'ALLOW', external: 'ALLOW' }
  }), /Invalid classification policy/);
  assert.throws(() => policy.validateMatrix({ PUBLIC: { local: 'ALLOW', external: 'ALLOW' } }), /Invalid classification policy/);
  const copy = policy.validateMatrix(policy.DEFAULT_MATRIX);
  assert.deepEqual(copy, policy.DEFAULT_MATRIX);
  assert.notEqual(copy.CONFIDENTIAL, policy.DEFAULT_MATRIX.CONFIDENTIAL);
});

// Wiring: the policy engine raises a matched rule to the destination floor, and the gateway passes
// the classification through end to end. Database and inspection service are mocked.
const Policy = require('../src/models/Policy');
const AuditLog = require('../src/models/AuditLog');
const Incident = require('../src/models/Incident');
const { evaluatePolicy } = require('../src/services/policyEngine');

const allowRule = { _id: 'p1', name: 'Allow employee chat', action: 'ALLOW', priority: 10, isActive: true,
  targetRole: 'All', source: 'All', destination: 'All', entityTypes: [], minRiskScore: 0, maxRiskScore: 1,
  requireDlpRedaction: false, toObject() { return { name: this.name, action: this.action }; } };

function mockStores(t) {
  t.mock.method(Policy, 'find', () => ({ sort: async () => [allowRule] }));
  t.mock.method(AuditLog, 'logEvent', async value => ({ _id: 'audit-1', ...value }));
  t.mock.method(Incident, 'create', async value => ({ _id: 'incident-1', ...value }));
  t.mock.method(Incident, 'findOneAndUpdate', async () => ({ _id: 'incident-1' }));
}

test('the policy engine raises a matched ALLOW rule to the destination floor', async t => {
  mockStores(t);
  const marked = { label: 'CONFIDENTIAL', reason: 'Confidential marking detected', hardBlock: false };
  const base = { userRole: 'Employee', riskScore: 0.1, riskLevel: 'LOW', dlpFindings: [nationalId], source: 'CHAT' };
  const external = await evaluatePolicy({ ...base, destination: 'external',
    classification: { ...marked, action: policy.decide(marked, [nationalId], 'external') } });
  assert.equal(external.action, 'ESCALATE');
  assert.equal(external.classification, 'CONFIDENTIAL');
  assert.equal(external.classificationFloor, 'ESCALATE');
  const local = await evaluatePolicy({ ...base, destination: 'local',
    classification: { ...marked, action: policy.decide(marked, [nationalId], 'local') } });
  assert.equal(local.action, 'REDACT');
  const plain = await evaluatePolicy({ ...base, destination: 'external' });
  assert.equal(plain.action, 'REDACT', 'findings alone still force redaction');
});

test('the gateway classifies the content and blocks an external destination end to end', async t => {
  const gateway = require('../src/services/gatewayService');
  const ai = require('../src/services/aiServiceClient');
  const provider = require('../src/services/llmProvider');
  const GatewayEvent = require('../src/models/GatewayEvent');
  const tokens = require('../src/services/tokenService');
  mockStores(t);
  const user = { _id: '507f1f77bcf86cd799439011', id: '507f1f77bcf86cd799439011', username: 'employee', role: 'Employee' };
  const delivered = [];
  let destination = 'external';
  t.mock.method(require('../src/services/confidentialDetection'), 'inspect', async () => []);
  t.mock.method(provider, 'configuration', () => ({ model: 'test-model', destination }));
  t.mock.method(provider, 'complete', async text => { delivered.push(text); return 'Helpful answer'; });
  t.mock.method(tokens, 'saveTokenMapping', async () => {});
  t.mock.method(GatewayEvent, 'create', async value => value);
  const placeholder = '<REDACTED_EGYPT_NATIONAL_ID_0123456789abcdef0123456789abcdef>';
  const id = '30201010112345';
  t.mock.method(ai, 'scanDlp', async text => {
    const matched = text.includes(id);
    const start = Array.from(text.slice(0, text.indexOf(id))).length;
    return { success: true, data: { sensitivity_score: matched ? 0.6 : 0, has_sensitive_data: matched,
      redacted_text: matched ? text.replace(id, placeholder) : text,
      entities: matched ? [{ entity_type: 'EGYPT_NATIONAL_ID', category: 'PII', severity: 'HIGH', start, end: start + id.length }] : [],
      mappings: matched ? [{ token_id: placeholder, entity_type: 'EGYPT_NATIONAL_ID', original_value: id }] : [] } };
  });
  t.mock.method(ai, 'classifyNlp', async () => ({ success: true, data: { social_engineering_score: 0.05, threats_detected: [] } }));
  const message = `Classification: CONFIDENTIAL\nEmployee record ${id}`;

  const blocked = await gateway.chat({ message, user, ipAddress: '127.0.0.1' });
  assert.equal(blocked.action, 'ESCALATE');
  assert.equal(blocked.forwarded, false);
  assert.equal(blocked.classification.label, 'CONFIDENTIAL');
  assert.equal(blocked.classification.destination, 'external');
  assert.equal(delivered.length, 0, 'nothing reaches an external provider');

  destination = 'local';
  const local = await gateway.chat({ message, user, ipAddress: '127.0.0.1' });
  assert.equal(local.action, 'REDACT');
  assert.equal(local.forwarded, true);
  assert.equal(local.classification.label, 'CONFIDENTIAL');
  assert.equal(local.classification.destination, 'local');
  assert.equal(delivered.length, 1);
  assert.ok(!delivered[0].includes(id), 'the local model never receives the identifier');
});
