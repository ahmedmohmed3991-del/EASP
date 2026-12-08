// T23 invariants: one delivery per logical request, stable three-repeat verdicts, MFA-toggle race.
// WRITTEN BUT NOT EXECUTED by the author: needs a running MongoDB at TEST_MONGO_URI naming a
// dedicated _test database, plus the seeded fixtures. The first two tests also drive the gateway,
// so they need the Python inspection service reachable at AI_SERVICE_URL (default 127.0.0.1:8080).
// Run with:
//   TEST_MONGO_URI=mongodb://127.0.0.1:27017/easp_test node --test tests/t23_invariants.mongo.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const GatewayEvent = require('../src/models/GatewayEvent');
const User = require('../src/models/User');
const gatewayService = require('../src/services/gatewayService');

const uri = () => {
  const value = process.env.TEST_MONGO_URI;
  assert.ok(value && new URL(value).pathname.endsWith('_test'), 'TEST_MONGO_URI must name a dedicated _test database');
  return value;
};

test('a repeated logical request delivers once', async () => {
  await mongoose.connect(uri(), { serverSelectionTimeoutMS: 5000 });
  try {
    assert.equal(await GatewayEvent.countDocuments(), 0, 'Use a fresh dedicated test database');
    const user = await User.create({ username: 't23-delivery', email: 't23-delivery@example.test', passwordHash: await User.hashPassword('X'.repeat(32)), role: 'Employee' });
    const logicalRequestId = '9f1d3c62-0000-4000-8000-000000000001';
    const submit = () => gatewayService.chat({ message: 'Quarterly summary for the workshop', user, ipAddress: '127.0.0.1', logicalRequestId });
    const results = await Promise.allSettled([submit(), submit()]);
    const delivered = results.filter(result => result.status === 'fulfilled' && !result.value?.preview);
    assert.equal(delivered.length, 2, 'both submissions must be answered');
    assert.equal(delivered[0].value.requestId, delivered[1].value.requestId, 'both submissions receive the same delivery');
    assert.equal(await GatewayEvent.countDocuments({ requestId: delivered[0].value.requestId }), 1, 'one gateway event per logical request');
  } finally { await mongoose.disconnect(); }
});

test('three repeats of the same payload give the same verdict and the same entities', async () => {
  await mongoose.connect(uri(), { serverSelectionTimeoutMS: 5000 });
  try {
    const user = await User.findOne({ username: 't23-delivery' }) || await User.create({ username: 't23-delivery', email: 't23-delivery@example.test', passwordHash: await User.hashPassword('X'.repeat(32)), role: 'Employee' });
    const message = 'Contact 29001010123456 or finance@example.test about the invoice';
    const verdicts = [];
    for (let repeat = 0; repeat < 3; repeat += 1) verdicts.push(await gatewayService.checkedDlp(message, user));
    const shape = verdicts.map(verdict => ({ action: verdict.action, entities: (verdict.entities || []).map(entity => `${entity.type}:${entity.value}`).sort() }));
    assert.deepEqual(shape[1], shape[0], 'repeat 2 must match repeat 1');
    assert.deepEqual(shape[2], shape[0], 'repeat 3 must match repeat 1');
  } finally { await mongoose.disconnect(); }
});

test('an MFA toggle racing itself changes the account version exactly once', async () => {
  await mongoose.connect(uri(), { serverSelectionTimeoutMS: 5000 });
  try {
    const user = await User.create({ username: 't23-race', email: 't23-race@example.test', passwordHash: await User.hashPassword('X'.repeat(32)), role: 'Employee', authVersion: 7 });
    const sessionFilter = { _id: user._id, isActive: true, authVersion: user.authVersion };
    const toggle = () => User.updateOne({ ...sessionFilter, mfaEnabled: user.mfaEnabled }, { $set: { mfaEnabled: !user.mfaEnabled }, $inc: { authVersion: 1 } });
    const outcomes = await Promise.all([toggle(), toggle()]);
    const winners = outcomes.filter(outcome => outcome.modifiedCount === 1).length;
    assert.equal(winners, 1, 'exactly one of two racing toggles may win');
    const after = await User.findById(user._id).lean();
    assert.equal(after.authVersion, 8, 'the account version must move by exactly one');
  } finally { await mongoose.disconnect(); }
});
