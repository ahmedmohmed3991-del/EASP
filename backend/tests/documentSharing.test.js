const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDecision, DEFAULT_POLICIES } = require('../src/services/documentSharing');
const { generateKeyPairSync, verify } = require('node:crypto');
const { signReceipt } = require('../src/services/exportReceipt');

test('recipient decision removes excluded and hidden values while retaining row provenance', () => {
  const cell = (address, row, column, value, hidden = []) => ({ address, row, column, value, hidden });
  const book = { sheets: [{ name: 'Students', state: 'visible', hiddenRows: [3], hiddenColumns: [[3, 3]], cells: [
    cell('A1', 1, 1, 'Name'), cell('B1', 1, 2, 'Major'), cell('C1', 1, 3, 'Notes', ['column']),
    cell('A2', 2, 1, 'Demo Person'), cell('B2', 2, 2, 'Computing'), cell('C2', 2, 3, 'private', ['column']),
    cell('A3', 3, 1, 'Hidden Person', ['row'])
  ] }, { name: 'Archive', state: 'hidden', hiddenRows: [], hiddenColumns: [], cells: [] }] };
  const result = buildDecision(book, 'Students', DEFAULT_POLICIES[0]);
  assert.deepEqual(result.rows, [['Name', 'Major'], ['Demo Person', 'Computing']]);
  assert.deepEqual(result.sourceRows, [1, 2]);
  assert.ok(result.decision.affectedFields.some(field => field.reason === 'hidden_sheet'));
  assert.ok(result.decision.affectedFields.some(field => field.reason === 'hidden_column'));
  assert.ok(result.decision.affectedFields.some(field => field.reason === 'hidden_row'));
});

test('signed receipt binds exact payload to an independently trusted key', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const receipt = signReceipt({ requestId: 'test', exportSha256: 'a'.repeat(64) }, privateKey);
  const payload = Buffer.from(receipt.proof.payload, 'base64');
  const signature = Buffer.from(receipt.proof.signature, 'base64');
  assert.equal(verify(null, payload, publicKey, signature), true);
  assert.equal(verify(null, Buffer.concat([payload, Buffer.from('!')]), publicKey, signature), false);
});

