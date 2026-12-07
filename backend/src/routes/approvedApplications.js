const express = require('express');
const { randomBytes, createHash } = require('node:crypto');
const App = require('../models/ApprovedApplication');
const { authorizeRoles } = require('../middleware/rbac');
const Audit = require('../models/AuditLog');
const router = express.Router();
router.use(authorizeRoles('Administrator'));
router.get('/', async (req, res) => {
  try { res.json(await App.find({}, 'name revoked version').sort({ name: 1 })); }
  catch { res.status(503).json({error:'Application registry unavailable'}); }
});
router.post(['/', '/:id/:operation'], async (req, res) => {
  const { id, operation } = req.params;
  const name = req.body?.name?.trim?.();
  if (id ? !/^[a-f0-9]{24}$/.test(id) || !['rotate','revoke'].includes(operation) || !Number.isSafeInteger(req.body?.version)
    : !name || name.length > 80) return res.status(400).json({error:'Invalid application settings'});
  const key = operation === 'revoke' ? null : randomBytes(32).toString('hex');
  const digest = key && createHash('sha256').update(key).digest('hex');
  try {
    const appId = id || new (require('mongoose').Types.ObjectId)().toString();
    await Audit.logEvent({eventType:'AI_GATEWAY', userId:req.user.id, username:req.user.username, userRole:req.user.role,
      actionTaken:'INFO', details:{applicationId:appId, operation:operation || 'register', stage:'APPLICATION_CHANGE_REQUESTED'}});
    const app = id ? await App.findOneAndUpdate({_id:id, revoked:false, version:req.body.version},
      { $set: key ? {digest} : {revoked:true}, ...(key ? {} : {$unset:{digest:1}}), $inc:{version:1} }, {new:true})
      : await App.create({_id:appId, name, digest});
    if (!app) return res.status(409).json({error:'Refresh the application list'});
    res.status(id ? 200 : 201).json({id:String(app._id), version:app.version, key});
  } catch (error) { res.status(error.code === 11000 ? 409 : 503).json({error:'Application change unavailable'}); }
});
module.exports = router;
