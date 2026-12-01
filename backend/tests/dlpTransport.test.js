const { test } = require('node:test');
const assert = require('node:assert/strict');
const transport = require('../src/services/dlpTransport');
test('DLP failures retain only fixed diagnoses and discard upstream content', async () => {
  for (const [error, expected] of [
    [{ response: { status: 422 } }, 'INVALID_INPUT'],
    [{ response: { status: 429 } }, 'BUSY'],
    [{ response: { status: 503 } }, 'UNAVAILABLE'],
    [{ code: 'ECONNABORTED' }, 'TIMEOUT'],
    [{ code: 'ETIMEDOUT' }, 'TIMEOUT'],
    [{ code: 'ECONNREFUSED' }, 'UNAVAILABLE'],
    [{ response: { status: 401 } }, 'UNAVAILABLE']
  ]) {
    error.message = 'private text and service token';
    error.config = { headers: { Authorization: 'private' }, data: 'private' };
    const result = await transport.scan({ post: async () => { throw error; } }, () => true, 'private', 'private');
    assert.deepEqual(result, { success: false, failure: expected });
    assert.ok(!JSON.stringify(result).includes('private'));
  }
});
test('malformed successful responses fail closed; valid responses retain data', async () => {
  const client = { post: async () => ({ data: { status: 'success', data: { marker: true } } }) };
  assert.deepEqual(await transport.scan(client, () => false, 'text', 'user'), { success: false, failure: 'INVALID_RESPONSE' });
  assert.deepEqual(await transport.scan(client, () => true, 'text', 'user'), { success: true, data: { marker: true } });
});
