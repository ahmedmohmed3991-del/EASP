const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepare, detect, view } = require('../src/services/confidentialDetection');
test('confidential phrases match normalized whole tokens without retaining originals', () => {
  const phrase = 'Internal Project Neptune';
  const rule = prepare({ name: 'Internal reference', kind: 'PHRASE', text: phrase });
  assert.ok(!JSON.stringify(rule).includes(phrase));
  assert.equal(detect('Please discuss INTERNAL project, NEPTUNE.', [rule])[0].entity_type, 'CONFIDENTIAL_PHRASE');
  assert.equal(detect('Internal Project NeptuneExtra', [rule]).length, 0);
  assert.equal(detect(phrase, [{ ...rule, isActive: false }]).length, 0);
  assert.ok(!JSON.stringify(view(rule)).includes(rule.hashes[0]));
});
test('document fingerprints match copied excerpts but not unrelated or short text', () => {
  const text = 'Our internal launch schedule contains confidential milestones for the upcoming product release next month';
  const rule = prepare({ name: 'Launch reference', kind: 'DOCUMENT', text });
  const hits = detect('Please summarize: internal launch schedule contains confidential milestones for the upcoming product release', [rule]);
  assert.equal(hits.length, 1); assert.equal(hits[0].entity_type, 'CONFIDENTIAL_DOCUMENT');
  assert.equal(detect('internal launch schedule', [rule]).length, 0);
  assert.equal(detect('These public notes contain entirely different material that can be shared', [rule]).length, 0);
  assert.ok(!Object.keys(hits[0]).includes('text'));
});
test('Arabic references preserve code-point positions with preceding emoji', () => {
  const phrase = 'مشروع داخلي سري';
  const rule = prepare({ name: 'Arabic reference', kind: 'PHRASE', text: phrase });
  const text = '🔒 ' + phrase + ' فقط', hit = detect(text, [rule])[0];
  assert.equal(Array.from(text).slice(hit.start, hit.end).join(''), phrase);
});
test('invalid or excessively large reference inputs are rejected', () => {
  for (const input of [{ name: '', kind: 'PHRASE', text: 'secret' }, { name: 'x', kind: 'DOCUMENT', text: 'too short' }, { name: 'x', kind: 'PHRASE', text: 'x' }, { name: 'x', kind: 'DOCUMENT', text: 'word '.repeat(1032) }]) assert.throws(() => prepare(input));
});
