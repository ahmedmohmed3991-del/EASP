const router = require('express').Router();
const Rule = require('../models/ConfidentialRule');
const Audit = require('../models/AuditLog');
const ai = require('../services/aiServiceClient');
const detection = require('../services/confidentialDetection');
const sealed = require('../services/sealedValue');
const review = require('../services/similarityReview');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const { rateLimit } = require('express-rate-limit');
router.use(authenticateJWT, authorizeRoles('Administrator'), (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(rateLimit({ windowMs: 15 * 60000, limit: 30, keyGenerator: req => req.user.id, standardHeaders: true, legacyHeaders: false }));
router.get('/alerts', async (req, res) => {
  try { res.json({ data: await require('../models/SimilarityAlert').find({ expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).limit(100).lean() }); }
  catch { res.status(503).json({ error: 'Similarity alerts unavailable' }); }
});
router.patch('/alerts/:id', async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ error: 'Invalid alert' });
  try { await require('../models/SimilarityAlert').updateOne({ _id: req.params.id }, { $set: { status: 'REVIEWED' } }); res.json({ status: 'success' }); }
  catch { res.status(503).json({ error: 'Alert review unavailable' }); }
});
router.post('/check', async (req, res) => {
  if (typeof req.body.text !== 'string' || !req.body.text.trim() || req.body.text.length > 8000 || Object.keys(req.body).length !== 1) return res.status(400).json({ error: 'Enter text up to 8,000 characters' });
  try { res.json({ data: await review.inspect(req.body.text) }); }
  catch { res.status(503).json({ error: 'Similarity review unavailable' }); }
});
router.post('/:id', async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id) || typeof req.body.text !== 'string' || req.body.text.length > 8000 || Object.keys(req.body).length !== 1) return res.status(400).json({ error: 'Choose a reference and its original text (up to 8,000 characters)' });
  try {
    const row = await Rule.findById(req.params.id).select('+hashes');
    if (!row) return res.status(404).json({ error: 'Reference not found' });
    const prepared = detection.prepare({ name: row.name, kind: row.kind, text: req.body.text });
    if (prepared.hashes.length !== row.hashes.length || prepared.hashes.some(h => !row.hashes.includes(h))) return res.status(400).json({ error: 'Text must match the registered reference' });
    const result = await ai.embed(req.body.text);
    if (!result.success) return res.status(503).json({ error: 'Prepare the local similarity model first' });
    await Audit.logEvent({ eventType: 'POLICY_DECISION', userId: req.user.id, username: req.user.username, userRole: req.user.role, details: { action: 'SIMILARITY_REFERENCE_REGISTERED', referenceId: String(row._id), revision: result.data.revision } });
    await Rule.updateOne({ _id: row._id }, { $set: { sealedVectors: sealed.seal(JSON.stringify(result.data.vectors), `similarity:${row._id}`), similarityRevision: result.data.revision } });
    res.json({ status: 'success' });
  } catch { res.status(503).json({ error: 'Similarity registration unavailable' }); }
});
router.delete('/:id', async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ error: 'Invalid reference' });
  try { await Rule.updateOne({ _id: req.params.id }, { $unset: { sealedVectors: 1, similarityRevision: 1 } }); res.json({ status: 'success' }); }
  catch { res.status(503).json({ error: 'Similarity update unavailable' }); }
});
module.exports = router;
