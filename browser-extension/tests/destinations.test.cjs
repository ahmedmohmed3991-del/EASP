const { test } = require('node:test');
const assert = require('node:assert/strict');
const { compileDestinations } = require('../destination-rules');
test('destination rules only block explicit domains and use stable owned IDs', () => {
  const rules = compileDestinations({ enabled: true, approvedDomains: ['chatgpt.com'], blockedDomains: ['example.test', 'example.test', 'another.test'] }, 'https://gateway.example.org');
  assert.deepEqual(rules.map(r => r.condition.requestDomains[0]), ['another.test', 'example.test']);
  assert.deepEqual(rules.map(r => r.id), [1000, 1001]);
  assert.ok(rules.every(r => r.action.type === 'block'));
  assert.deepEqual(compileDestinations({ enabled: false }, 'https://gateway.example.org'), []);
});
test('destination rules reject gateway blocking, overlap and malformed hosts', () => {
  for (const blockedDomains of [['example.org'], ['gateway.example.org'], ['sub.chatgpt.com'], ['https://example.test/path']]) assert.throws(() => compileDestinations({ enabled: true, approvedDomains: ['chatgpt.com'], blockedDomains }, 'https://gateway.example.org'));
});
