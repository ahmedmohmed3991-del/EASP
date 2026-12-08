// T23: one delivery per logical request, proven without a database by testing the seam directly.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { oncePerLogicalRequest } = require('../src/services/gatewayService');

const counter = () => { let calls = 0; return { run: async value => { calls += 1; return { value, call: calls }; }, calls: () => calls }; };

test('two submissions with the same logical request id run the work once', async () => {
  const work = counter();
  const [first, second] = await Promise.all([
    oncePerLogicalRequest('t23-key-alpha', () => work.run('alpha')),
    oncePerLogicalRequest('t23-key-alpha', () => work.run('alpha')),
  ]);
  assert.equal(work.calls(), 1, 'the second submission must not run the work again');
  assert.deepEqual(first, second, 'both submissions receive the same delivery');
});

test('different logical request ids each run the work', async () => {
  const work = counter();
  await oncePerLogicalRequest('t23-key-beta', () => work.run('beta'));
  await oncePerLogicalRequest('t23-key-gamma', () => work.run('gamma'));
  assert.equal(work.calls(), 2);
});

test('a failed delivery is not cached, so a retry runs again', async () => {
  let calls = 0;
  const failing = async () => { calls += 1; throw new Error('provider unavailable'); };
  await assert.rejects(oncePerLogicalRequest('t23-key-delta', failing));
  await assert.rejects(oncePerLogicalRequest('t23-key-delta', failing));
  assert.equal(calls, 2, 'a failure must not be replayed as a delivery');
});

test('no logical request id means every call runs the work', async () => {
  const work = counter();
  await oncePerLogicalRequest('', () => work.run('none'));
  await oncePerLogicalRequest('', () => work.run('none'));
  assert.equal(work.calls(), 2);
});
