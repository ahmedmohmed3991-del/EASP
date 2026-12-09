const express = require('express');
const exposure = require('../services/exposure');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');

const router = express.Router();

// Record one channel event and answer with the running window total. The event is the user's own
// act, so any authenticated user may record their own; the cumulative view is a reviewer surface.
router.post('/events', authenticateJWT, async (req, res) => {
  try {
    const { channel, entityCount, entityTypes, sensitivityScore, reference, occurredAt } = req.body || {};
    if (!channel) return res.status(400).json({ error: 'channel is required' });
    await exposure.record({ user: req.user, channel, entityCount: entityCount || 0, entityTypes: entityTypes || [],
      sensitivityScore: sensitivityScore || 0, reference: reference || null, occurredAt });
    const ledger = await exposure.ledgerFor(req.user.id || req.user._id);
    res.status(201).json({ status: 'success', data: ledger });
  } catch (error) {
    if (/Unknown channel|validation failed/i.test(error.message)) return res.status(400).json({ error: error.message });
    res.status(500).json({ error: 'The exposure ledger could not be updated.' });
  }
});

router.get('/ledger/:userId', authenticateJWT, authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  try {
    const windowMinutes = req.query.windowMinutes ? Number(req.query.windowMinutes) : undefined;
    const ledger = await exposure.ledgerFor(req.params.userId, { windowMinutes });
    res.json({ status: 'success', data: ledger });
  } catch (error) {
    res.status(500).json({ error: 'The exposure ledger could not be read.' });
  }
});

module.exports = router;
