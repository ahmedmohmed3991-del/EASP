const { randomUUID } = require('crypto');
const Conversation = require('../models/Conversation');
const sealed = require('./sealedValue');
const gateway = require('./gatewayService');
const context = row => `conversation:${row.userId}:${row._id}`;
const decode = row => JSON.parse(sealed.open(row.sealedEntries, context(row)));
function historyText(entries) {
  const selected = []; let length = 0;
  for (const entry of [...entries].reverse()) {
    if (!entry.reply || !entry.protectedPrompt) continue;
    const pair = `Previous user message:\n${entry.protectedPrompt}\nPrevious assistant reply:\n${entry.reply}`;
    if (length + pair.length > 10000 || selected.length === 6) break;
    selected.unshift(pair); length += pair.length;
  }
  return selected.join('\n\n');
}
function historyMessages(entries) {
  const selected = []; let length = 0;
  for (const entry of [...entries].reverse()) {
    if (!entry.reply || !entry.protectedPrompt) continue;
    const size = `Previous user message:\n${entry.protectedPrompt}\nPrevious assistant reply:\n${entry.reply}`.length;
    if (length + size > 10000 || selected.length === 6) break;
    selected.unshift(entry); length += size;
  }
  return selected.flatMap(entry => [{ role: 'user', content: entry.protectedPrompt }, { role: 'assistant', content: entry.reply }]);
}
function entryView(result) {
  return Object.fromEntries(['requestId', 'action', 'forwarded', 'reply', 'protectedPrompt', 'inputEntityCount',
    'outputEntityCount', 'entityTypes', 'policyName', 'reason', 'outputProtection', 'durationMs', 'model', 'similarity', 'protectionEvidence'].map(key => [key, result[key]]));
}
async function send({ id, user, message, answerStyle, ipAddress, clientRequestId = randomUUID() }) {
  const lease = randomUUID();
  const leaseMs = 120000;
  const digest = require('crypto').createHmac('sha256', require('../config/env').ENCRYPTION_SECRET_KEY)
    .update(JSON.stringify([String(user.id), String(id), message, answerStyle || 'balanced'])).digest('hex');
  const row = await Conversation.findOneAndUpdate({ _id: id, userId: user.id, expiresAt: { $gt: new Date() },
    $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lt: new Date() } }] },
    { $set: { lease, leaseUntil: new Date(Date.now() + leaseMs) } }, { new: true }).select('+sealedEntries');
  if (!row) throw new gateway.GatewayError('Conversation unavailable or another reply is in progress.', 409);
  let lost = false;
  const heartbeat = setInterval(() => {
    Conversation.updateOne({ _id: id, lease, leaseUntil: { $gt: new Date() } },
      { $set: { leaseUntil: new Date(Date.now() + leaseMs) } }).then(result => { if (!result.modifiedCount) lost = true; }).catch(() => { lost = true; });
  }, 20000);
  heartbeat.unref();
  try {
    const entries = decode(row);
    const prior = entries.find(entry => entry.clientRequestId === clientRequestId);
    if (prior) {
      if (prior.requestDigest !== digest) throw new gateway.GatewayError('Request key already used for different content.', 409);
      return entryView(prior);
    }
    const attempt = (row.attempts || []).find(value => value.key === clientRequestId);
    if (attempt && attempt.digest !== digest) throw new gateway.GatewayError('Request key already used for different content.', 409);
    if (attempt?.forwarded) throw new gateway.GatewayError('Previous delivery outcome is uncertain. Review conversation history before starting a new request.', 409);
    if (!attempt) {
      if ((row.attempts || []).length >= 60) throw new gateway.GatewayError('Start a new conversation to continue.', 409);
      await Conversation.updateOne({ _id: id, lease }, { $push: { attempts: { key: clientRequestId, digest, forwarded: false } } });
    }
    if (entries.length >= 60) throw new gateway.GatewayError('This conversation has 60 exchanges. Start a new conversation.', 400);
    const authorizeDelivery = async () => {
      if (lost) throw new gateway.GatewayError('Conversation lock expired. Nothing new was delivered.', 409);
      const authorized = await Conversation.updateOne({ _id: id, lease, leaseUntil: { $gt: new Date() }, expiresAt: { $gt: new Date() }, 'attempts.key': clientRequestId },
        { $set: { 'attempts.$.forwarded': true } });
      if (!authorized.modifiedCount) throw new gateway.GatewayError('Conversation lock expired. Nothing new was delivered.', 409);
    };
    const result = await gateway.chat({ message, user, ipAddress, answerStyle, history: historyText(entries), contextMessages: historyMessages(entries), authorizeDelivery });
    if (lost) throw new gateway.GatewayError('Conversation lock expired; reply was not saved.', 409);
    entries.push({ ...entryView(result), clientRequestId, requestDigest: digest });
    const saved = await Conversation.updateOne({ _id: id, userId: user.id, lease, leaseUntil: { $gt: new Date() }, expiresAt: { $gt: new Date() } },
      { $set: { sealedEntries: sealed.seal(JSON.stringify(entries), context(row)) }, $inc: { revision: 1 }, $unset: { lease: 1, leaseUntil: 1 } });
    if (!saved.modifiedCount) throw new gateway.GatewayError('Conversation was deleted or expired; the reply was not saved.', 409);
    return result;
  } finally { clearInterval(heartbeat); await Conversation.updateOne({ _id: id, lease }, { $unset: { lease: 1, leaseUntil: 1 } }); }
}
module.exports = { context, decode, historyText, historyMessages, entryView, send };
