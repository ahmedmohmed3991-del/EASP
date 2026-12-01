const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const app = require('../src/server');
const env = require('../src/config/env');
const User = require('../src/models/User');
const Conversation = require('../src/models/Conversation');
const sealed = require('../src/services/sealedValue');
const service = require('../src/services/conversationService');
const user = { _id: '507f1f77bcf86cd799439011', username: 'test', role: 'Employee', isActive: true };
const id = '507f1f77bcf86cd799439012';
const server = app.listen(0, '127.0.0.1');
after(() => server.close());
async function request(method, suffix, body) {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/conversations${suffix}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: user._id, role: 'Employee' }, env.JWT_SECRET)}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() };
}
test('renaming is owner-scoped, expiry-scoped and stores an authenticated encrypted name', async t => {
  t.mock.method(User, 'findById', async () => user);
  const row = { _id: id, userId: user._id };
  t.mock.method(Conversation, 'findOne', async filter => { assert.equal(filter.userId, user._id); assert.ok(filter.expiresAt.$gt instanceof Date); return row; });
  t.mock.method(Conversation, 'updateOne', async (filter, update) => {
    assert.equal(filter.userId, user._id); assert.ok(filter.expiresAt.$gt instanceof Date);
    assert.ok(!update.$set.sealedTitle.includes('Project notes'));
    assert.equal(sealed.open(update.$set.sealedTitle, `${service.context(row)}:title`), 'Project notes');
    assert.throws(() => sealed.open(update.$set.sealedTitle, 'another-account'));
    return { matchedCount: 1 };
  });
  const result = await request('PATCH', '/' + id, { title: ' Project notes ' });
  assert.equal(result.status, 200); assert.equal(result.body.data.title, 'Project notes');
});
test('renaming rejects invalid input and unavailable conversations', async t => {
  t.mock.method(User, 'findById', async () => user);
  for (const body of [{ title: '' }, { title: ' ' }, { title: 'x'.repeat(81) }, { title: {} }, { title: 'Name', userId: 'other' }]) assert.equal((await request('PATCH', '/' + id, body)).status, 400);
  t.mock.method(Conversation, 'findOne', async () => null);
  assert.equal((await request('PATCH', '/' + id, { title: 'Name' })).status, 404);
});
test('search finds renamed conversations and preserves old automatic titles', async t => {
  t.mock.method(User, 'findById', async () => user);
  const row = { _id: id, userId: user._id };
  row.sealedEntries = sealed.seal(JSON.stringify([{ protectedPrompt: 'First protected message' }]), service.context(row));
  row.sealedTitle = sealed.seal('Project notes', `${service.context(row)}:title`);
  t.mock.method(Conversation, 'find', () => ({ sort: () => ({ limit: () => ({ select: async () => [row] }) }) }));
  assert.equal((await request('GET', '?q=project')).body.data[0].title, 'Project notes');
  assert.equal((await request('GET', '?q=unmatched')).body.data.length, 0);
  delete row.sealedTitle;
  assert.equal((await request('GET', '?q=protected')).body.data[0].title, 'First protected message');
});
