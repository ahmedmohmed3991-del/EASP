import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedbackWorklist } from '../src/services/feedbackWorklist.js';

test('improvement exports include only reviewed metadata and omit user data', () => {
  const result = feedbackWorklist([
    { status: 'OPEN', reason: 'MISSED_DATA', entityTypes: ['PASSWORD'] },
    { status: 'REVIEWED', reason: 'MISSED_DATA', entityTypes: ['CREDENTIAL_FIELD', 'CREDENTIAL_FIELD', 'private@example.test'],
      userId: 'private-user', requestId: 'private-request', policyName: 'private-policy', text: 'private-source' }
  ]);
  assert.equal(result.cases.length, 1);
  assert.deepEqual(result.cases[0].entityTypes, ['CREDENTIAL_FIELD']);
  assert.equal(result.cases[0].id, 'review-1');
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.match(result.scope, /Not training data/);
});
