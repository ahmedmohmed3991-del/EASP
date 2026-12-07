const express = require('express');
const Policy = require('../models/Policy');
const App = require('../models/ApprovedApplication');
const Audit = require('../models/AuditLog');
const { authorizeRoles } = require('../middleware/rbac');
const router = express.Router();
router.use(authorizeRoles('Administrator'));
router.all('/:id', async (req, res) => {
  const id = req.params.id;
  if (!/^[a-f0-9]{24}$/.test(id)) return res.sendStatus(400);
  try {
    const app = await App.findOne({_id:id, revoked:false});
    if (!app) return res.status(404).json({error:'Select an approved application.'});
    const scope = {applicationId:id, source:'SUPPORT_DESK', deskSimulation:true};
    const name = 'Bulk national ID protection · ' + id;
    if (req.method === 'POST') {
      const operation = req.body?.operation;
      if (!['start','activate','rollback'].includes(operation)) return res.sendStatus(400);
      await Audit.logEvent({eventType:'POLICY_DECISION',userId:req.user.id,username:req.user.username,userRole:req.user.role,
        actionTaken:'INFO',details:{applicationId:id,operation,policyName:name,stage:'POLICY_CHANGE_REQUESTED'}});
      const entry = {operation, actor:req.user.username, actorId:req.user.id, at:new Date()};
      if (operation === 'start') {
        await Policy.create({...scope,name,description:'Block support requests containing two or more Egyptian national ID occurrences.',
          entityTypes:['EGYPT_NATIONAL_ID'], minOccurrences:2, action:'BLOCK', priority:0, isActive:false, revision:1, revisions:[{...entry,version:1,active:false}]});
      } else {
        const rollback = operation === 'rollback';
        const candidate = await Policy.findOne({...scope,isActive:rollback});
        if (!candidate || req.body.revision !== candidate.revision) return res.status(409).json({error:'Policy changed. Refresh the page.'});
        if (!rollback && !await Audit.exists({'details.simulation.ruleId':String(candidate._id),'details.applicationId':id})) {
          return res.status(409).json({error:'Collect simulation evidence before activation.'});
        }
        const version = candidate.revision + 1;
        const revisionFilter = candidate.revision === 0 ? {$in:[0,null]} : candidate.revision;
        const history = {...entry,version,previousActive:candidate.isActive,active:!rollback};
        if (rollback) history.restoredVersion = Math.max(0,candidate.revision - 1);
        const result = await Policy.updateOne({_id:candidate._id,isActive:rollback,revision:revisionFilter,...scope},
          {$set:{isActive:!rollback,revision:version},$push:{revisions:history}});
        if (!result.modifiedCount) return res.sendStatus(409);
      }
    } else if (req.method !== 'GET') return res.sendStatus(405);
    const rule = await Policy.findOne(scope);
    const groups = rule ? await Audit.aggregate([
      {$match:{eventType:'POLICY_DECISION','details.applicationId':id,'details.simulation.ruleId':String(rule._id)}},
      {$group:{_id:{actual:'$actionTaken',predicted:'$details.simulation.predictedAction',reason:'$details.simulation.reason'},count:{$sum:1}}}
    ]) : [];
    res.json({application:app.name,revision:rule?.revision || 0,history:rule?.revisions || [],mode:rule ? (rule.isActive ? 'Active':'Simulating') : 'Draft',groups});
  } catch (error) {res.status(error.code === 11000 ? 409 : 503).json({error:'Policy operation unavailable. Refresh and retry.'});}
});
module.exports = router;
