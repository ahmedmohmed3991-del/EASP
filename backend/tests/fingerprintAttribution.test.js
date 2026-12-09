// Document fingerprinting with source attribution: a copied passage names the registered
// document it came from and how much of that document it reproduces.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const detection = require('../src/services/confidentialDetection');
const gateway = require('../src/services/gatewayService');

const payroll = `Payroll schedule for the fourth quarter. Salaries are released on the twenty fifth of each month.
The finance team holds the reconciliation sheet. Overtime for the operations group is approved by the duty
manager before the fifteenth. Any correction after release needs the head of finance to sign the adjustment
note. Bonuses are calculated from the performance review that closes in the second week of the month.`;

const rule = (name, text, id) => ({ ...detection.prepare({ name, kind: 'DOCUMENT', text }), _id: id });

test('a copied document is attributed to its source with full coverage', () => {
  const source = rule('Q4 payroll', payroll, 'a'.repeat(24));
  const hits = detection.detect(payroll, [source]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].ruleName, 'Q4 payroll');
  assert.equal(hits[0].kind, 'DOCUMENT');
  assert.equal(hits[0].entity_type, 'CONFIDENTIAL_DOCUMENT');
  assert.equal(hits[0].coverage, 1);
  assert.equal(hits[0].matchedWindows, source.fingerprintCount);
  assert.equal(hits[0].start, 0);
  assert.ok(hits[0].end > 0);
});

test('a copied excerpt is attributed with partial coverage', () => {
  const source = rule('Q4 payroll', payroll, 'a'.repeat(24));
  const excerpt = 'Overtime for the operations group is approved by the duty manager before the fifteenth.';
  const hits = detection.detect(excerpt, [source]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].ruleName, 'Q4 payroll');
  assert.ok(hits[0].coverage > 0 && hits[0].coverage < 1, `coverage was ${hits[0].coverage}`);
  assert.ok(hits[0].matchedWindows >= 1 && hits[0].matchedWindows < source.fingerprintCount);
});

test('two registered documents are told apart, and unrelated text matches neither', () => {
  const first = rule('Q4 payroll', payroll, 'a'.repeat(24));
  const second = rule('Board pack', 'The board pack carries the capital plan, the hiring plan and the currency exposure note for the coming year.', 'b'.repeat(24));
  const both = detection.detect(`${payroll} The board pack carries the capital plan, the hiring plan and the currency exposure note for the coming year.`, [first, second]);
  assert.equal(both.length, 2);
  assert.deepEqual(both.map(hit => hit.ruleName).sort(), ['Board pack', 'Q4 payroll']);
  assert.equal(detection.detect('Lunch is at one and the room is on the third floor.', [first, second]).length, 0);
});

test('the gateway names the source in the block reason', async t => {
  const hit = { ruleId: 'a'.repeat(24), ruleName: 'Q4 payroll', kind: 'DOCUMENT', entity_type: 'CONFIDENTIAL_DOCUMENT',
    category: 'CONFIDENTIAL', start: 0, end: 40, matchedWindows: 4, sourceWindows: 40, coverage: 0.1 };
  t.mock.method(detection, 'inspect', async () => [hit]);
  t.mock.method(require('../src/services/llmProvider'), 'configuration', () => ({ model: 'test-model', destination: 'local' }));
  t.mock.method(require('../src/models/GatewayEvent'), 'create', async value => value);
  t.mock.method(require('../src/models/AuditLog'), 'logEvent', async () => ({ _id: 'audit-1' }));
  t.mock.method(require('../src/services/aiServiceClient'), 'scanDlp', async text => ({ success: true,
    data: { sensitivity_score: 0, has_sensitive_data: false, redacted_text: text, entities: [], mappings: [] } }));
  t.mock.method(require('../src/models/Incident'), 'findOneAndUpdate', async (filter, update) => ({ _id: 'incident-1', ...update.$setOnInsert }));
  const user = { _id: '507f1f77bcf86cd799439011', id: '507f1f77bcf86cd799439011', username: 'employee', role: 'Employee', isActive: true };
  const result = await gateway.chat({ message: 'here is the overtime rule from the payroll schedule', user, ipAddress: '127.0.0.1' });
  assert.equal(result.action, 'BLOCK');
  assert.match(result.reason, /Q4 payroll/);
  assert.match(result.reason, /10% of it/);
  assert.deepEqual(result.sources, [{ name: 'Q4 payroll', kind: 'DOCUMENT', coverage: 0.1 }]);
});
