const { test } = require('node:test');
const assert = require('node:assert/strict');
const { easpSite } = require('../website-adapters');
test('website adapters reject lookalike domains, external HTTP and unrelated local pages', () => {
  for (const url of ['https://chatgpt.com.attacker.test/', 'http://chatgpt.com/', 'https://example.test/', 'http://localhost:3080/', 'http://localhost:3080/extension-setup.html']) assert.equal(easpSite(url), null);
  assert.equal(easpSite('https://chatgpt.com/c/example'), 'chatgpt');
  assert.equal(easpSite('https://claude.ai/new'), 'claude');
  assert.equal(easpSite('https://gemini.google.com/app'), 'gemini');
  assert.equal(easpSite('http://localhost:3080/website-dlp-demo.html'), 'demo');
});
