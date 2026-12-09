// Cumulative exposure across channels: the drip, not the drop.
//
// A single redacted record, a single pasted paragraph, a single screenshot: each one passes on its
// own. Together, inside one window, they add up to an exfiltration shape that no per-message check
// can see. This service keeps the running total for a user over a rolling window and reports when
// the total crosses the threshold, with the breakdown that explains why.

const WINDOW_MINUTES = 60;
const ENTITY_THRESHOLD = 25;
const SENSITIVITY_THRESHOLD = 1.5;

// Heavier channels count for more: a downloaded document carries more out than a pasted line.
const CHANNEL_WEIGHTS = {
  OUTBOUND_EMAIL: 1.0,
  COPILOT_PASTE: 0.8,
  DOCUMENT_DOWNLOAD: 1.2,
  SCREEN_CAPTURE: 0.6,
  LOCAL_AGENT: 1.0
};

function weightFor(channel, entityCount) {
  const base = CHANNEL_WEIGHTS[channel];
  if (base === undefined) throw new Error(`Unknown channel: ${channel}`);
  return Number((base * Math.max(0, entityCount)).toFixed(3));
}

function assess(events, options = {}) {
  const windowMinutes = options.windowMinutes || WINDOW_MINUTES;
  const entityThreshold = options.entityThreshold || ENTITY_THRESHOLD;
  const sensitivityThreshold = options.sensitivityThreshold || SENSITIVITY_THRESHOLD;
  const now = options.now ? new Date(options.now) : new Date();
  const windowStart = new Date(now.getTime() - windowMinutes * 60 * 1000);

  const inside = (events || []).filter(event => {
    const at = new Date(event.occurredAt);
    return at >= windowStart && at <= now;
  });

  const byChannel = {};
  const byType = {};
  let entityCount = 0;
  let weight = 0;
  let sensitivitySum = 0;
  for (const event of inside) {
    entityCount += event.entityCount || 0;
    weight += event.weight || 0;
    sensitivitySum += event.sensitivityScore || 0;
    byChannel[event.channel] = (byChannel[event.channel] || 0) + (event.entityCount || 0);
    for (const type of event.entityTypes || []) byType[type] = (byType[type] || 0) + 1;
  }
  weight = Number(weight.toFixed(3));
  sensitivitySum = Number(sensitivitySum.toFixed(3));

  const entityBreach = entityCount >= entityThreshold;
  const sensitivityBreach = sensitivitySum >= sensitivityThreshold;
  const exceeded = entityBreach || sensitivityBreach;
  const channels = Object.keys(byChannel);

  const reasons = [];
  if (entityBreach) reasons.push(`${entityCount} entities left over ${channels.length} channel(s) in ${windowMinutes} minutes, threshold ${entityThreshold}`);
  if (sensitivityBreach) reasons.push(`accumulated sensitivity ${sensitivitySum} crossed ${sensitivityThreshold}`);
  if (exceeded && channels.length > 1) reasons.push(`the run is spread across ${channels.join(', ')}`);

  return {
    windowMinutes,
    windowStart: windowStart.toISOString(),
    evaluatedAt: now.toISOString(),
    eventCount: inside.length,
    entityCount,
    weight,
    sensitivitySum,
    byChannel,
    byType,
    entityThreshold,
    sensitivityThreshold,
    exceeded,
    level: exceeded ? 'DRIP' : 'NORMAL',
    reasons
  };
}

function record({ user, channel, entityCount = 0, entityTypes = [], sensitivityScore = 0, reference = null, occurredAt }) {
  const ExposureEvent = require('../models/ExposureEvent');
  return ExposureEvent.create({
    userId: user.id || user._id,
    username: user.username,
    channel,
    entityCount,
    entityTypes,
    sensitivityScore,
    weight: weightFor(channel, entityCount),
    reference,
    occurredAt: occurredAt || new Date()
  });
}

async function ledgerFor(userId, options = {}) {
  const ExposureEvent = require('../models/ExposureEvent');
  const windowMinutes = options.windowMinutes || WINDOW_MINUTES;
  const now = options.now ? new Date(options.now) : new Date();
  const windowStart = new Date(now.getTime() - windowMinutes * 60 * 1000);
  const events = await ExposureEvent.find({ userId, occurredAt: { $gte: windowStart } }).lean();
  return assess(events, { ...options, now, windowMinutes });
}

module.exports = { assess, record, ledgerFor, weightFor, WINDOW_MINUTES, ENTITY_THRESHOLD, SENSITIVITY_THRESHOLD, CHANNEL_WEIGHTS };
