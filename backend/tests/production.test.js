const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { checkProduction } = require('../src/config/productionReadiness');
const controller = require('../src/controllers/authController');
const env = require('../src/config/env');
const User = require('../src/models/User');
const jwt = require('jsonwebtoken');
const app = require('../src/server');

test('production preflight blocks placeholders, reused keys and mutable images without exposing values', () => {
  const valid = { EASP_DOMAIN: 'nuvora.company.com', INITIAL_ADMIN_EMAIL: 'admin@company.com', INITIAL_ADMIN_PASSWORD: crypto.randomBytes(32).toString('hex'), OLLAMA_IMAGE: 'ollama/ollama@sha256:' + 'a'.repeat(64) };
  for (const name of ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'ENCRYPTION_SECRET_KEY', 'AI_SERVICE_TOKEN', 'PRODUCTION_MONGO_PASSWORD', 'PRODUCTION_MONGO_APP_PASSWORD', 'BACKUP_KEY']) valid[name] = crypto.randomBytes(32).toString('hex');
  assert.deepEqual(checkProduction(valid), []);
  const invalid = { ...valid, EASP_DOMAIN: 'easp.example.invalid', INITIAL_ADMIN_EMAIL: 'admin@example.invalid', JWT_REFRESH_SECRET: valid.JWT_SECRET, OLLAMA_IMAGE: 'ollama/ollama:latest' };
  const blockers = checkProduction(invalid);
  assert.equal(blockers.length, 4);
  assert.ok(!blockers.join(' ').includes(valid.JWT_SECRET));
  assert.ok(checkProduction({ ...valid, ENCRYPTION_SECRET_KEY: '0123456789abcdef'.repeat(4) }).some(message => message.includes('ENCRYPTION_SECRET_KEY')));
});

test('token issuance is unique even within one second and refresh tokens carry a purpose', () => {
  const user = { _id: '507f1f77bcf86cd799439011', role: 'Employee' };
  const first = controller.generateTokens(user), second = controller.generateTokens(user);
  assert.notEqual(first.accessToken, second.accessToken); assert.notEqual(first.refreshToken, second.refreshToken);
  assert.equal(jwt.verify(first.refreshToken, env.JWT_REFRESH_SECRET).purpose, 'refresh');
});

test('refresh token rotation rejects replay and simultaneous reuse', async t => {
  const user = { _id: '507f1f77bcf86cd799439011', isActive: true, authVersion: 0 };
  const initial = controller.generateTokens(user); user.refreshToken = initial.refreshToken;
  t.mock.method(User, 'findById', () => ({ select: async () => ({ ...user }) }));
  t.mock.method(User, 'updateOne', async (filter, update) => {
    if (user.refreshToken !== filter.refreshToken) return { modifiedCount: 0 };
    user.refreshToken = update.$set.refreshToken; return { modifiedCount: 1 };
  });
  async function refresh(token) {
    const result = { status: 200 }; const res = { status(code) { result.status = code; return this; }, json(body) { result.body = body; } };
    await controller.refreshToken({ body: { refreshToken: token } }, res); return result;
  }
  const results = await Promise.all([refresh(initial.refreshToken), refresh(initial.refreshToken)]);
  assert.deepEqual(results.map(row => row.status).sort(), [200, 401]);
  assert.equal((await refresh(initial.refreshToken)).status, 401);
  const foreign = jwt.sign({ userId: user._id, purpose: 'access' }, env.JWT_REFRESH_SECRET);
  assert.equal((await refresh(foreign)).status, 401);
});

test('logout revokes captured tokens and remains available after MFA step-up expires', async t => {
  const user = { _id: '507f1f77bcf86cd799439011', username: 'admin', role: 'Administrator', isActive: true, authVersion: 0, mfaEnabled: true };
  t.mock.method(User, 'findById', async () => ({ ...user }));
  t.mock.method(User, 'updateOne', async () => { user.authVersion++; return { modifiedCount: 1 }; });
  const token = controller.generateTokens(user, Date.now() - 600000).accessToken;
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/v1/auth`;
    const response = await fetch(url + '/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal((await fetch(url + '/me', { headers: { Authorization: `Bearer ${token}` } })).status, 401);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('development binds to loopback while production and explicit container bindings remain available', () => {
  const { execFileSync } = require('node:child_process');
  const { mkdtempSync, rmdirSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const cwd = mkdtempSync(join(tmpdir(), 'nuvora-bind-test-'));
  const script = `const env = require(${JSON.stringify(require.resolve('../src/config/env'))});
    const server = require('node:http').createServer();
    server.listen(0, env.API_HOST, () => { process.stdout.write(server.address().address); server.close(); });`;
  try {
    for (const [settings, expected] of [
      [{}, '127.0.0.1'],
      [{ NODE_ENV: 'development', API_HOST: '0.0.0.0' }, '0.0.0.0'],
      [{ NODE_ENV: 'production' }, '0.0.0.0']
    ]) {
      const address = execFileSync(process.execPath, ['-e', script], { cwd, encoding: 'utf8', timeout: 10000,
        env: { SystemRoot: process.env.SystemRoot || '', JWT_SECRET: 'a'.repeat(64),
          JWT_REFRESH_SECRET: 'b'.repeat(64), ENCRYPTION_SECRET_KEY: 'c'.repeat(64),
          AI_SERVICE_TOKEN: 'd'.repeat(64), ...settings } });
      assert.equal(address.trim(), expected);
    }
  } finally { rmdirSync(cwd); }
});

test('authentication failures never return database exception details', async t => {
  const privateDetail = 'database-password-synthetic-secret';
  t.mock.method(User, 'findOne', () => ({ select: async () => { throw new Error(privateDetail); } }));
  const result = {};
  const res = { status(code) { result.status = code; return this; }, json(body) { result.body = body; } };
  await controller.login({ body: { email: 'test@example.test', password: 'synthetic-password' } }, res);
  assert.equal(result.status, 500);
  assert.ok(!JSON.stringify(result.body).includes(privateDetail));
});
