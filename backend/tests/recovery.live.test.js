process.env.NODE_ENV = 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const Conversation = require('../src/models/Conversation');
const service = require('../src/services/conversationService');
const gateway = require('../src/services/gatewayService');
const sealed = require('../src/services/sealedValue');
const Run = require('../src/models/EvaluationRun');
test('real database recovery fences stale requests and preserves live evaluation workers', async t => {
  const database = 'easp_recovery_test_' + randomUUID().replaceAll('-', '');
  await mongoose.connect('mongodb://127.0.0.1:27017', { dbName: database });
  let calls = 0;
  t.mock.method(gateway, 'chat', async options => {
    await options.authorizeDelivery(); calls++;
    return { requestId: randomUUID(), action: 'ALLOW', forwarded: true, protectedPrompt: 'safe', reply: 'safe reply' };
  });
  try {
    const user = { id: new mongoose.Types.ObjectId() };
    const row = new Conversation({ userId: user.id, expiresAt: new Date(Date.now() + 3600000),
      lease: 'crashed-worker', leaseUntil: new Date(Date.now() - 1) });
    row.sealedEntries = sealed.seal('[]', service.context(row)); await row.save();
    const request = { id: row._id, user, message: 'hello', clientRequestId: randomUUID() };
    const first = await service.send(request);
    const retry = await service.send(request);
    assert.equal(first.requestId, retry.requestId); assert.equal(calls, 1);
    await assert.rejects(service.send({ ...request, message: 'different' }), /different content/);
    await Conversation.updateOne({ _id: row._id }, { $set: { lease: 'live-worker', leaseUntil: new Date(Date.now() + 120000) } });
    await assert.rejects(service.send({ ...request, clientRequestId: randomUUID() }), /in progress/);
    await Conversation.updateOne({ _id: row._id }, { $set: { leaseUntil: new Date(Date.now() - 1), sealedEntries: sealed.seal('[]', service.context(row)) } });
    await assert.rejects(service.send(request), /outcome is uncertain/);
    assert.equal(calls, 1);
    await Run.init();
    const stale = await Run.create({ leaseUntil: new Date(Date.now() - 1) });
    await require('../src/services/evaluationRecovery').recover();
    assert.equal((await Run.findById(stale._id)).status, 'INTERRUPTED');
    const live = await Run.create({ leaseUntil: new Date(Date.now() + 120000) });
    await require('../src/services/evaluationRecovery').recover();
    assert.equal((await Run.findById(live._id)).status, 'RUNNING');
  } finally {
    assert.equal(mongoose.connection.name, database);
    await mongoose.connection.dropDatabase(); await mongoose.disconnect();
  }
});
