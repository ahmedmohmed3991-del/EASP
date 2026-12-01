import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const compiled = buildSync({ entryPoints: [fileURLToPath(new URL('../src/components/FormattedReply.jsx', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react'] }).outputFiles[0].text;
const module = { exports: {} };
new Function('require', 'module', 'exports', compiled)(createRequire(import.meta.url), module, module.exports);
const render = text => renderToStaticMarkup(React.createElement(module.exports.default, { text }));

test('checked replies render lists, tables and copyable code as semantic elements', () => {
  const html = render('## Summary\n\n- **One**\n- Two\n\n| Name | Value |\n| --- | --- |\n| A | B |\n\n```js\nconst value = "<safe>";\n```');
  for (const element of ['<h3>', '<ul>', '<strong>', '<table>', '<pre', '<code']) assert.ok(html.includes(element), element);
  assert.ok(html.includes('Copy code'));
  assert.ok(html.includes('&lt;safe&gt;'));
});

test('model output cannot execute HTML, fetch remote images, or create executable links', () => {
  const html = render('<script>alert(1)</script>\n\n<img src="https://tracking.test/x">\n\n![image](https://tracking.test/x)\n\n[unsafe](javascript:alert%281%29)\n\n[safe label](https://example.com)');
  assert.doesNotMatch(html, /<script|<img|href=|src=|onerror=/i);
  assert.ok(html.includes('safe label'));
});
