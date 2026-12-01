const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const Conversation = require('../models/Conversation');
const service = require('../services/conversationService');
const sealed = require('../services/sealedValue');
const { authenticateJWT } = require('../middleware/auth');
router.use(authenticateJWT, (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(rateLimit({ windowMs: 15 * 60000, limit: 150, keyGenerator: req => req.user.id, standardHeaders: true, legacyHeaders: false }));
const deliveryLimit = rateLimit({ windowMs: 15 * 60000, limit: 30, keyGenerator: req => req.user.id, standardHeaders: true, legacyHeaders: false });
const filter = req => ({ userId: req.user.id, expiresAt: { $gt: new Date() } });
const wrap = fn => async (req, res) => { try { await fn(req, res); } catch (error) { res.status(error.statusCode || 503).json({ error: error.statusCode ? error.message : 'Conversation unavailable' }); } };
router.param('id', (req, res, next, id) => /^[a-f\d]{24}$/i.test(id) ? next() : res.status(400).json({ error: 'Invalid conversation' }));
router.get('/', wrap(async (req, res) => {
  if (req.query.q !== undefined && (typeof req.query.q !== 'string' || req.query.q.length > 100)) return res.status(400).json({ error: 'Search up to 100 characters' });
  const rows = await Conversation.find(filter(req)).sort({ updatedAt: -1 }).limit(100).select('+sealedEntries +sealedTitle');
  const q = (req.query.q || '').toLocaleLowerCase();
  const data = rows.flatMap(row => {
    const entries = service.decode(row);
    const title = row.sealedTitle ? sealed.open(row.sealedTitle, `${service.context(row)}:title`) : entries.find(e => e.protectedPrompt)?.protectedPrompt.slice(0, 70) || 'New conversation';
    if (q && !title.toLocaleLowerCase().includes(q) && !entries.some(e => `${e.protectedPrompt || ''} ${e.reply || ''}`.toLocaleLowerCase().includes(q))) return [];
    return [{ _id: row._id, title,
      updatedAt: row.updatedAt, expiresAt: row.expiresAt, retentionDays: row.retentionDays, exchanges: entries.length }];
  });
  res.json({ data, scope: 'Most recent 100 conversations; search covers protected content only.' });
}));
router.post('/', wrap(async (req, res) => {
  const days = req.body.retentionDays ?? 30;
  if (Object.keys(req.body).some(k => k !== 'retentionDays') || !Number.isInteger(days) || days < 1 || days > 90) return res.status(400).json({ error: 'Choose retention between 1 and 90 days' });
  if (await Conversation.countDocuments(filter(req)) >= 100) return res.status(409).json({ error: 'Delete an old conversation before creating another (limit 100).' });
  const row = new Conversation({ userId: req.user.id, retentionDays: days, expiresAt: new Date(Date.now() + days * 86400000) });
  row.sealedEntries = sealed.seal('[]', service.context(row)); await row.save();
  res.status(201).json({ data: { _id: row._id, entries: [], expiresAt: row.expiresAt } });
}));
router.get('/:id', wrap(async (req, res) => {
  const row = await Conversation.findOne({ ...filter(req), _id: req.params.id }).select('+sealedEntries +sealedTitle');
  if (!row) return res.status(404).json({ error: 'Conversation not found' });
  res.json({ data: { _id: row._id, entries: service.decode(row).map(service.entryView), expiresAt: row.expiresAt, retentionDays: row.retentionDays } });
}));
router.patch('/:id', wrap(async (req, res) => {
  const { title } = req.body;
  if (Object.keys(req.body).some(key => key !== 'title') || typeof title !== 'string' || !title.trim() || title.trim().length > 80) return res.status(400).json({ error: 'Enter a conversation name between 1 and 80 characters.' });
  const row = await Conversation.findOne({ ...filter(req), _id: req.params.id });
  if (!row) return res.status(404).json({ error: 'Conversation not found' });
  const saved = await Conversation.updateOne({ ...filter(req), _id: row._id }, { $set: { sealedTitle: sealed.seal(title.trim(), `${service.context(row)}:title`) } });
  if (!saved.matchedCount) return res.status(404).json({ error: 'Conversation not found' });
  res.json({ data: { _id: row._id, title: title.trim() } });
}));
router.delete('/:id', wrap(async (req, res) => {
  await Conversation.deleteOne({ _id: req.params.id, userId: req.user.id }); res.json({ status: 'success' });
}));
router.post('/:id/messages', deliveryLimit, wrap(async (req, res) => {
  const { message, answerStyle = 'balanced', clientRequestId } = req.body;
  if (typeof message !== 'string' || !message.trim() || message.length > 8000 || !['balanced', 'brief', 'detailed'].includes(answerStyle) || Object.keys(req.body).some(k => !['message', 'answerStyle', 'clientRequestId'].includes(k)) || (clientRequestId !== undefined && (typeof clientRequestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(clientRequestId)))) return res.status(400).json({ error: 'Enter a message up to 8,000 characters and a supported response style' });
  res.json({ data: await service.send({ id: req.params.id, user: req.user, message, answerStyle, clientRequestId, ipAddress: req.ip }) });
}));
module.exports = router;
