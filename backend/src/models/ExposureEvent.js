const mongoose = require('mongoose');

// One recorded act of data leaving, on any channel. The point of the record is that a single
// small act is harmless and a run of them is not: the ledger is what lets the platform look at
// the last hour instead of the last message.
const CHANNELS = ['OUTBOUND_EMAIL', 'COPILOT_PASTE', 'DOCUMENT_DOWNLOAD', 'SCREEN_CAPTURE', 'LOCAL_AGENT'];

const exposureEventSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  username: { type: String, required: true },
  channel: { type: String, enum: CHANNELS, required: true },
  entityCount: { type: Number, default: 0, min: 0 },
  entityTypes: { type: [String], default: [] },
  sensitivityScore: { type: Number, default: 0, min: 0, max: 1 },
  weight: { type: Number, default: 0, min: 0 },
  reference: { type: String, default: null },
  occurredAt: { type: Date, default: Date.now, index: true }
});

exposureEventSchema.index({ userId: 1, occurredAt: -1 });

module.exports = mongoose.model('ExposureEvent', exposureEventSchema);
module.exports.CHANNELS = CHANNELS;
