const router = require('express').Router();
const App = require('../models/ApprovedApplication');
const records = require('../services/protectedRecords');
router.use(require('../middleware/rbac').authorizeRoles('Administrator'));
router.all('/:id',async(req,res)=>{
  if (!/^[a-f0-9]{24}$/.test(req.params.id)) return res.sendStatus(400);
  try {
    const scope = {_id:req.params.id,revoked:false};
    const app = await App.findOne(scope);
    if (!app) return res.sendStatus(404);
    let config = app.records;
    if(req.method==='POST'){
      if(req.body.operation==='import'){
        if(config) return res.status(409).json({error:'Records already imported'});
        if(typeof req.body.exemptOrders !== 'boolean') return res.sendStatus(400);
        let hashes;
        if(!/^[a-f0-9]{64}$/i.test(process.env.PROTECTED_RECORDS_KEY || '')) return res.status(503).json({error:'Configure PROTECTED_RECORDS_KEY on the gateway.'});
        try {hashes=records.importCsv(req.params.id,req.body.csv);}catch{return res.status(400).json({error:'Use a customer_id column and 1–2000 six-digit IDs.'});}
        config={hashes,active:false,exemptOrders:req.body.exemptOrders,keyCheck:records.hashId(req.params.id,'configuration')};
        if(!(await App.updateOne({...scope,records:null},{$set:{records:config}})).modifiedCount) return res.sendStatus(409);
      }else if(req.body.operation==='activate' && config){
        if(config.keyCheck!==records.hashId(req.params.id,'configuration')) return res.sendStatus(503);
        await App.updateOne({...scope,'records.active':false},{$set:{'records.active':true}});
        config.active=true;
      }else return res.sendStatus(400);
    }else if(req.method!=='GET') return res.sendStatus(405);
    res.json({name:app.name,count:config?.hashes.length || 0,mode:config ? config.active?'Active':'Simulating':'Awaiting import',exemptOrders:config?.exemptOrders});
  }catch{res.status(503).json({error:'Record store unavailable'});}
});
module.exports=router;
