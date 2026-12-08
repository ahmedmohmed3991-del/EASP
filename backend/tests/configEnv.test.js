// A production start must refuse a development secret, name the variable and never print its value.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const path = require('node:path');

const BACKEND = path.resolve(__dirname, '..');
const DEV_JWT = 'easp_dev_jwt_access_secret_do_not_use_in_prod_1234567890';
const DEV_REFRESH = 'easp_dev_jwt_refresh_secret_do_not_use_in_prod_0987654321';
const DEV_AES = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const STRONG = {
  JWT_SECRET: crypto.randomBytes(32).toString('hex'),
  JWT_REFRESH_SECRET: crypto.randomBytes(32).toString('hex'),
  ENCRYPTION_SECRET_KEY: crypto.randomBytes(32).toString('hex'),
  AI_SERVICE_TOKEN: crypto.randomBytes(32).toString('hex')
};

function start(overrides) {
  const environment = { ...process.env, NODE_ENV: 'production', ...overrides };
  for (const [name, value] of Object.entries(environment)) {
    if (value === undefined) delete environment[name];
  }
  const result = spawnSync(process.execPath, ['-e', "require('./src/config/env.js')"], {
    cwd: BACKEND,
    env: environment,
    encoding: 'utf8'
  });
  return { status: result.status, output: `${result.stdout || ''}${result.stderr || ''}` };
}

test('a production start with a development secret exits non-zero and names the variable', () => {
  const cases = [
    ['JWT_SECRET', { ...STRONG, JWT_SECRET: undefined }],
    ['JWT_SECRET', { ...STRONG, JWT_SECRET: DEV_JWT }],
    ['JWT_REFRESH_SECRET', { ...STRONG, JWT_REFRESH_SECRET: undefined }],
    ['JWT_REFRESH_SECRET', { ...STRONG, JWT_REFRESH_SECRET: DEV_REFRESH }],
    ['ENCRYPTION_SECRET_KEY', { ...STRONG, ENCRYPTION_SECRET_KEY: undefined }],
    ['ENCRYPTION_SECRET_KEY', { ...STRONG, ENCRYPTION_SECRET_KEY: DEV_AES }],
    ['AI_SERVICE_TOKEN', { ...STRONG, AI_SERVICE_TOKEN: undefined }]
  ];
  for (const [name, overrides] of cases) {
    const { status, output } = start(overrides);
    assert.notEqual(status, 0, `${name} must refuse the production start`);
    assert.match(output, new RegExp(name), `${name} must be named in the failure`);
    for (const value of [DEV_JWT, DEV_REFRESH, DEV_AES, STRONG.JWT_SECRET, STRONG.ENCRYPTION_SECRET_KEY]) {
      assert.ok(!output.includes(value), 'the secret value must never be printed');
    }
  }
});

test('a production start with two identical secrets is refused and both are named', () => {
  const shared = crypto.randomBytes(32).toString('hex');
  const { status, output } = start({ ...STRONG, JWT_SECRET: shared, JWT_REFRESH_SECRET: shared });
  assert.notEqual(status, 0);
  assert.match(output, /JWT_SECRET/);
  assert.match(output, /JWT_REFRESH_SECRET/);
  assert.ok(!output.includes(shared));
});

test('a production start with strong, independent secrets is accepted', () => {
  const { status, output } = start(STRONG);
  assert.equal(status, 0, output);
});

test('a development start keeps the development defaults', () => {
  const { status, output } = start({
    NODE_ENV: 'development',
    JWT_SECRET: undefined,
    JWT_REFRESH_SECRET: undefined,
    ENCRYPTION_SECRET_KEY: undefined,
    AI_SERVICE_TOKEN: undefined
  });
  assert.equal(status, 0, output);
});
