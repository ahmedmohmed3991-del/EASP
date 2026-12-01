const https = require('node:https');
const dns = require('node:dns').promises;
const net = require('node:net');
const crypto = require('node:crypto');
const Incident = require('../models/Incident');
const Settings = require('../models/IncidentOperations');
const Notice = require('../models/IncidentNotification');
const defaults = { criticalMinutes: 30, highMinutes: 240, mediumMinutes: 1440, lowMinutes: 4320, webhookEnabled: false };
const isOpen = row => ['OPEN', 'INVESTIGATING'].includes(row.status);
const dueAt = (row, settings = defaults) => row.dueAt || new Date(new Date(row.createdAt).getTime() + settings[row.severity.toLowerCase() + 'Minutes'] * 60000);
function publicAddress(ip) {
  if (net.isIP(ip) !== 4) return false; // IPv4-only delivery keeps private/mapped ranges unambiguous.
  const [a, b] = ip.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && [0, 168].includes(b) || a === 100 && b >= 64 && b <= 127 || a === 198 && [18, 19, 51].includes(b) || a === 203 && b === 0);
}
function payload(row, notice) {
  return { eventId: String(notice._id), kind: notice.kind, incidentId: String(row._id), severity: row.severity,
    status: row.status, action: row.actionTaken, dueAt: dueAt(row), createdAt: row.createdAt };
}
async function deliver(data) {
  const url = new URL(process.env.INCIDENT_WEBHOOK_URL || '');
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.port && url.port !== '443') throw Error('Invalid webhook');
  const addresses = await dns.lookup(url.hostname, { all: true, family: 4 });
  if (!addresses.length || addresses.some(a => !publicAddress(a.address))) throw Error('Webhook must resolve to a public address');
  const body = JSON.stringify(data);
  const signature = crypto.createHmac('sha256', process.env.INCIDENT_WEBHOOK_SECRET || '').update(body).digest('hex');
  if ((process.env.INCIDENT_WEBHOOK_SECRET || '').length < 32) throw Error('Webhook signing key required');
  await new Promise((resolve, reject) => {
    const request = https.request(url, { method: 'POST', lookup: (_host, _options, cb) => cb(null, addresses[0].address, 4), timeout: 10000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Nuvora-Signature': signature, 'Idempotency-Key': data.eventId } }, response => {
      response.resume(); response.statusCode >= 200 && response.statusCode < 300 ? resolve() : reject(Error('Delivery rejected'));
    });
    request.on('timeout', () => request.destroy(Error('Delivery timed out'))); request.on('error', reject); request.end(body);
  });
}
let running = false;
async function tick(sender = deliver) {
  if (running) return;
  running = true;
  try {
    const settings = await Settings.findOne({ key: 'platform' }).lean() || defaults;
    const rows = await Incident.find({ status: { $in: ['OPEN', 'INVESTIGATING'] }, $or: [{ dueAt: { $exists: false } }, { dueAt: { $lte: new Date() }, escalatedAt: { $exists: false } }, { severity: 'CRITICAL', notificationConsidered: { $ne: true } }] }).sort({ createdAt: 1 }).limit(200);
    for (const row of rows) {
      const deadline = dueAt(row, settings), overdue = deadline <= new Date();
      const updated = await Incident.findOneAndUpdate({ _id: row._id, status: { $in: ['OPEN', 'INVESTIGATING'] } },
        { $set: { dueAt: deadline, notificationConsidered: true, ...(overdue ? { escalatedAt: row.escalatedAt || new Date() } : {}) } }, { new: true });
      if (!updated) continue;
      if (settings.webhookEnabled && process.env.INCIDENT_WEBHOOK_URL) for (const kind of [...(row.severity === 'CRITICAL' ? ['CRITICAL'] : []), ...(overdue ? ['OVERDUE'] : [])]) {
        await Notice.updateOne({ incidentId: row._id, kind }, { $setOnInsert: { nextAttemptAt: new Date() } }, { upsert: true });
      }
    }
    if (!settings.webhookEnabled || !process.env.INCIDENT_WEBHOOK_URL) return;
    for (let n = 0; n < 10; n++) {
      const notice = await Notice.findOneAndUpdate({ status: 'PENDING', nextAttemptAt: { $lte: new Date() }, $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lt: new Date() } }] },
        { $set: { leaseUntil: new Date(Date.now() + 60000) }, $inc: { attempts: 1 } }, { new: true });
      if (!notice) break;
      const incident = await Incident.findById(notice.incidentId);
      if (!incident || !isOpen(incident)) { await Notice.updateOne({ _id: notice._id }, { $set: { status: 'CANCELLED' }, $unset: { leaseUntil: 1 } }); continue; }
      try {
        await sender(payload(incident, notice));
        await Notice.updateOne({ _id: notice._id }, { $set: { status: 'SENT', sentAt: new Date() }, $unset: { leaseUntil: 1 } });
      } catch {
        await Notice.updateOne({ _id: notice._id }, { $set: { status: notice.attempts >= 5 ? 'FAILED' : 'PENDING', nextAttemptAt: new Date(Date.now() + Math.min(3600, 30 * 2 ** notice.attempts) * 1000) }, $unset: { leaseUntil: 1 } });
      }
    }
  } finally { running = false; }
}
function start() { tick().catch(() => {}); const timer = setInterval(() => tick().catch(() => {}), 30000); timer.unref(); return timer; }
module.exports = { defaults, dueAt, publicAddress, payload, tick, start };
