const { test } = require('node:test');
const assert = require('node:assert/strict');
const { historyText, entryView } = require('../src/services/conversationService');
const { compare } = require('../src/services/evaluationComparison');
const { score } = require('../src/services/similarityReview');
const { publicAddress, payload, dueAt } = require('../src/services/incidentOperations');
const { validRegion } = require('../src/routes/pdfProtection');
test('inspection evidence distinguishes pre-DLP blocks and excludes original content', () => {
  const { create } = require('../src/services/protectionEvidence');
  const blocked = create({ injection: { blocked: true }, protectedPrompt: 'private', reply: 'private' }, { message: 'private', source: 'CHAT', preview: true });
  assert.equal(blocked.inputDlpInspected, false);
  assert.equal(blocked.outputDlpInspected, false);
  assert.equal(blocked.preview, true);
  assert.ok(!JSON.stringify(blocked).includes('private'));
  const inspected = create({ model: 'generation-only', outputProtection: { inspected: true } }, { source: 'DOCUMENT' });
  assert.equal(inspected.inputDlpInspected, true);
  assert.equal(inspected.outputDlpInspected, true);
  assert.equal(inspected.generationModel, 'generation-only');
  assert.equal(inspected.accuracyClaim, 'not-established-by-this-inspection');
  assert.deepEqual(entryView({ protectionEvidence: inspected }).protectionEvidence, inspected);
});
test('context uses only complete protected pairs and respects the size and turn budget', () => {
  const entries = Array.from({ length: 10 }, (_, i) => ({ protectedPrompt: 'Safe ' + i, reply: 'Answer ' + i }));
  entries.push({ protectedPrompt: 'BLOCKED INPUT', reply: null });
  const text = historyText(entries);
  assert.ok(!text.includes('Safe 3')); assert.ok(text.includes('Safe 4')); assert.ok(!text.includes('BLOCKED'));
  assert.equal(historyText([{ protectedPrompt: 'x'.repeat(11000), reply: 'y' }]), '');
  assert.ok(!JSON.stringify(entryView({ reply: 'safe', reviewPreview: 'private', message: 'original' })).includes('private'));
});
test('evaluation comparison rejects different fixtures and partial measurements', () => {
  const run = (hash, unavailable, accuracy) => ({ results: { datasetHash: hash, groups: { dlp: { samples: 10, unavailable, accuracy, missedThreats: 1, falsePositives: 0, p95Ms: 20 } } } });
  assert.equal(compare(run('a', 0, .9), run('b', 0, .8)).comparable, false);
  assert.equal(compare(run('a', 1, .9), run('a', 0, .8)).groups.dlp.comparable, false);
  assert.ok(Math.abs(compare(run('a', 0, .9), run('a', 0, .8)).groups.dlp.accuracyDelta - .1) < 1e-8);
});
test('PDF masks reject invalid coordinates and never permit out-of-page rectangles', () => {
  const region = { page: 1, left: .1, top: .2, width: .2, height: .1 };
  assert.equal(validRegion(region, 1), true);
  for (const change of [{ page: 2 }, { width: 0 }, { left: NaN }, { top: -.1 }, { height: .9 }, { arbitrary: 1 }]) assert.equal(validRegion({ ...region, ...change }, 1), false);
});
test('webhook routing rejects loopback/private/reserved addresses and payloads omit raw data', () => {
  for (const value of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.0.1', '100.64.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(publicAddress(value), false);
  assert.equal(publicAddress('8.8.8.8'), true);
  const incident = { _id: 'id', severity: 'CRITICAL', status: 'OPEN', createdAt: new Date('2026-01-01'), title: 'private', notes: ['secret'] };
  assert.equal(dueAt(incident).toISOString(), '2026-01-01T00:30:00.000Z');
  assert.ok(!JSON.stringify(payload(incident, { _id: 'notice', kind: 'OVERDUE' })).includes('private'));
});
test('similarity is normalized, bounded and keeps the strongest window match', () => {
  assert.equal(score([[2, 0]], [[4, 0]]), 1);
  assert.equal(score([[1, 0]], [[0, 1]]), 0);
  assert.equal(score([[1, 0], [0, 1]], [[0, 1]]), 1);
});
