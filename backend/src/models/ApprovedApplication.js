const mongoose = require('mongoose');

module.exports = mongoose.model('ApprovedApplication', new mongoose.Schema({
  records: {type: new mongoose.Schema({hashes:[String],active:Boolean,exemptOrders:Boolean,keyCheck:String},{_id:false}),default:null},
  name: { type: String, required: true, unique: true, maxlength: 80 },
  digest: { type: String, select: false },
  version: { type: Number, required: true, default: 1 },
  revoked: { type: Boolean, required: true, default: false }
}, { timestamps: true }));
