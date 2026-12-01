const Rule = require('../models/ConfidentialRule');
const sealed = require('./sealedValue');
const ai = require('./aiServiceClient');
function score(candidate, reference) {
  let best = -1;
  for (const a of candidate) for (const b of reference) {
    const norm = Math.sqrt(a.reduce((s, x) => s + x * x, 0) * b.reduce((s, x) => s + x * x, 0));
    if (a.length !== b.length || !norm) continue;
    best = Math.max(best, a.reduce((sum, v, i) => sum + v * b[i], 0) / norm);
  }
  return Math.min(1, best);
}
async function inspect(text) {
  if (Rule.db.readyState !== 1) return { available: false, advisoryOnly: true, matches: [] };
  const rules = await Rule.find({ isActive: true, sealedVectors: { $exists: true } }).select('+sealedVectors').limit(20).lean();
  if (!rules.length) return { available: true, advisoryOnly: true, matches: [], registered: 0 };
  const result = await ai.embed(text);
  if (!result.success) return { available: false, advisoryOnly: true, matches: [], reason: 'Local similarity model unavailable or input exceeds limits' };
  const matches = []; let incompatible = 0;
  for (const rule of rules) {
    if (rule.similarityRevision !== result.data.revision) { incompatible++; continue; }
    const vectors = JSON.parse(sealed.open(rule.sealedVectors, `similarity:${rule._id}`));
    const similarity = score(result.data.vectors, vectors);
    if (similarity >= 0.80) matches.push({ referenceId: String(rule._id), score: Math.round(similarity * 1000) / 1000 });
  }
  return { available: incompatible === 0, advisoryOnly: true, matches, registered: rules.length, incompatible, threshold: 0.80 };
}
module.exports = { inspect, score };
