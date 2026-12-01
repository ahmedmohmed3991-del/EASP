const Run = require('../models/EvaluationRun');
const LEASE_MS = 120000;
async function recover(now = new Date()) {
  return Run.updateMany({ status: 'RUNNING', $or: [
    { leaseUntil: { $lt: now } },
    { leaseUntil: { $exists: false }, createdAt: { $lt: new Date(now.getTime() - 1800000) } }
  ] }, { $set: { status: 'INTERRUPTED', completedAt: now,
    error: 'Evaluation worker stopped responding. Run again.' } });
}
async function execute(run, operation) {
  const beat = async () => Run.updateOne({ _id: run._id, status: 'RUNNING', leaseUntil: { $gt: new Date() } },
    { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } });
  const timer = setInterval(() => { beat().catch(() => {}); }, 20000);
  timer.unref();
  try { return await operation(); } finally { clearInterval(timer); }
}
module.exports = { recover, execute };
