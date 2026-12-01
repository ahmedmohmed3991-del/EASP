const { createHmac } = require('node:crypto');
const env = require('../config/env');
const Rule = require('../models/ConfidentialRule');
const key = createHmac('sha256', Buffer.from(env.ENCRYPTION_SECRET_KEY, 'hex')).update('EASP confidential fingerprints v1').digest();
const hash = words => createHmac('sha256', key).update(words.join('\u0000')).digest('hex');
function tokenize(text) {
  return [...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].map(m => ({ word: m[0].normalize('NFKC').toLowerCase(), start: m.index, end: m.index + m[0].length }));
}
function prepare({ name, kind, text }) {
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || !['PHRASE', 'DOCUMENT'].includes(kind) || typeof text !== 'string' || !text.trim() || text.length > 20000) throw new Error('Use a label up to 80 characters and reference text up to 20,000 characters');
  const tokens = tokenize(text), windowSize = kind === 'DOCUMENT' ? 8 : tokens.length;
  if (kind === 'PHRASE' && (text.trim().length < 4 || tokens.length < 1 || tokens.length > 20)) throw new Error('A phrase needs 4 characters and 1–20 words');
  if (kind === 'DOCUMENT' && (tokens.length < 8 || tokens.length > 1031)) throw new Error('A document reference needs 8–1,031 words');
  const hashes = new Set();
  for (let i = 0; i <= tokens.length - windowSize; i++) hashes.add(hash(tokens.slice(i, i + windowSize).map(t => t.word)));
  return { name: name.trim(), kind, windowSize, hashes: [...hashes], fingerprintCount: hashes.size, isActive: true };
}
function detect(text, rules) {
  const tokens = tokenize(text), hits = [];
  for (const rule of rules) {
    const signatures = new Set(rule.hashes), size = rule.windowSize;
    if (!rule.isActive || !Number.isInteger(size) || size < 1 || size > 20) continue;
    for (let i = 0; i <= tokens.length - size; i++) {
      if (!signatures.has(hash(tokens.slice(i, i + size).map(t => t.word)))) continue;
      hits.push({ ruleId: String(rule._id || ''), entity_type: rule.kind === 'DOCUMENT' ? 'CONFIDENTIAL_DOCUMENT' : 'CONFIDENTIAL_PHRASE', category: 'CONFIDENTIAL',
        start: Array.from(text.slice(0, tokens[i].start)).length, end: Array.from(text.slice(0, tokens[i + size - 1].end)).length });
      break;
    }
  }
  return hits;
}
async function inspect(text) {
  const rules = await Rule.find({ isActive: true }).select('+hashes').limit(21).lean();
  if (rules.length > 20) throw new Error('Confidential reference limit exceeded');
  return detect(text, rules);
}
function view(rule) { return { _id: rule._id, name: rule.name, kind: rule.kind, similarityRevision: rule.similarityRevision || null, windowSize: rule.windowSize, fingerprintCount: rule.fingerprintCount, isActive: rule.isActive, createdAt: rule.createdAt }; }
module.exports = { prepare, detect, inspect, view };
