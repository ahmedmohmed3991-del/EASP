import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanReceipt } from '../src/services/scanReceipt.js';

test('scan receipts retain decision evidence without copying content, filenames or raw entity values', () => {
  const receipt = scanReceipt({ requestId: 'synthetic-id', action: 'REDACT', forwarded: false,
    documentFormat: 'pdf', extractionMethod: 'ocr', textCharacters: 123,
    protectedPrompt: 'private document body', reply: 'private model reply', filename: 'private-name.pdf',
    inputEntities: [{ type: 'EMAIL_ADDRESS', start: 10, end: 25, original: 'private@example.test' }, { type: 'EMAIL_ADDRESS' }],
    outputProtection: { inspected: true, action: 'REDACT', entityCount: 1, secret: 'output-original' } });
  assert.equal(receipt.sensitiveFieldCount, 2);
  assert.deepEqual(receipt.entityTypes, ['EMAIL_ADDRESS']);
  assert.deepEqual(receipt.outputProtection, { inspected: true, action: 'REDACT', entityCount: 1 });
  const encoded = JSON.stringify(receipt);
  for (const value of ['private document body', 'private model reply', 'private-name.pdf', 'private@example.test', 'output-original']) assert.ok(!encoded.includes(value));
});
