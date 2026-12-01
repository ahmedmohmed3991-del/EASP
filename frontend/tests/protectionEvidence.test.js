import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const compiled = buildSync({
  stdin: {
    contents: `export { default as Evidence } from './components/ProtectionEvidence.jsx';
      export { default as Coverage } from './pages/ProtectionScopePage.jsx';
      export { DetectionQualityResults as Quality } from './pages/DetectionQualityPage.jsx';
      export { LocaleProvider } from './components/Locale.jsx';`,
    resolveDir: fileURLToPath(new URL('../src', import.meta.url)), loader: 'jsx'
  },
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['react'],
  define: { 'import.meta.env': '{}' }
}).outputFiles[0].text;
function render(component, props = {}, locale = 'en') {
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'localStorage', compiled)(require, module, module.exports, {
    getItem: key => key === 'easp_language' ? locale : null
  });
  const components = module.exports;
  return renderToStaticMarkup(React.createElement(components.LocaleProvider, null, React.createElement(components[component], props)));
}

test('evidence distinguishes generation from detection and never renders source content', () => {
  const html = render('Evidence', { result: { requestId: 'test-request', protectedPrompt: 'PRIVATE-SOURCE', reply: 'PRIVATE-REPLY',
    protectionEvidence: { schema: 'nuvora-protection-evidence-v1', source: 'CHAT', preview: true,
      inputDlpInspected: true, outputDlpInspected: false, generationModel: 'generator-example', checkedAt: '2026-10-20T12:00:00Z' } } });
  assert.match(html, /Reply generation model/);
  assert.match(html, /not an accuracy score/);
  assert.match(html, /Preview only/);
  assert.ok(!html.includes('PRIVATE-SOURCE'));
  assert.ok(!html.includes('PRIVATE-REPLY'));
  assert.match(render('Evidence', { result: {} }), /older result has no inspection evidence/);
});

test('Arabic coverage and result evidence expose limits in the selected language', () => {
  const html = render('Coverage', {}, 'ar');
  assert.match(html, /اعرف ما الذي تتم حمايته/);
  assert.match(html, /قد يقرأ الموقع النص أثناء كتابته/);
  assert.match(html, /لم تثبت دقة مستقلة للصوت العربي/);
  assert.match(html, /XLS-R/);
  assert.ok(!html.includes('Know what is protected'));
  assert.match(render('Evidence', { result: {} }, 'ar'), /تفاصيل الفحص وحدوده/);
});

test('evidence explains preview and blocked delivery without implying an unchecked reply exists', () => {
  const receipt = { schema: 'nuvora-protection-evidence-v1', source: 'CHAT', inputDlpInspected: true, outputDlpInspected: false };
  const preview = render('Evidence', { result: { forwarded: false, protectionEvidence: { ...receipt, preview: true } } });
  assert.match(preview, /preview does not generate a reply/);
  assert.match(preview, /Review the protected text before sending/);
  const blocked = render('Evidence', { result: { action: 'BLOCK', forwarded: false, protectionEvidence: receipt } });
  assert.match(blocked, /request was not delivered/);
  assert.match(blocked, /stopped before delivery/);
  const withheld = render('Evidence', { result: { action: 'BLOCK', forwarded: true, protectionEvidence: receipt } }, 'ar');
  assert.match(withheld, /وصل الطلب إلى النموذج، لكن الرد حُجب/);
  assert.ok(!withheld.includes('لم يُرسل الطلب'));
});

test('incomplete evidence keeps inspection and delivery status unknown', () => {
  const html = render('Evidence', { result: { action: 'BLOCK', protectionEvidence: { schema: 'nuvora-protection-evidence-v1' } } });
  assert.match(html, /Inspection not recorded/);
  assert.match(html, /does not establish whether delivery occurred/);
  assert.ok(!html.includes('Stopped before DLP inspection'));
  assert.ok(!html.includes('request was not delivered'));
});

test('Arabic detection quality preserves zero metrics and discloses saved synthetic scope', () => {
  const html = render('Quality', { report: {
    samples: 2, generatedAt: '2026-10-20T12:00:00Z', contextualArabicConfigured: false,
    true_positives: 0, false_positives: 0, missed_entities: 1, precision: null, recall: 0,
    latencyMs: { median: 0, p95: 1, maximum: 1 }, languageGroups: [], failures: []
  } }, 'ar');
  assert.match(html, /نتائج اختبار الكشف الموسوم/);
  assert.match(html, /ليس مراقبة حية/);
  assert.match(html, /٠%/);
  assert.ok(!html.includes('NaN'));
});
