// EASP Incidents Routes - Phase 11 / 12
// Role-restricted incident management for Security Analysts and Administrators.

const express = require('express');
const Incident = require('../models/Incident');
const AuditLog = require('../models/AuditLog');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const { rateLimit } = require('express-rate-limit');

const router = express.Router();

// Apply common middleware
router.use(authenticateJWT);
router.use(authorizeRoles('Analyst', 'Administrator'));
// Polling analysts share the API proxy IP; budget by authenticated account.
router.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 400,
  keyGenerator: req => req.user.id.toString(), standardHeaders: 'draft-8', legacyHeaders: false,
  message: { status: 'error', error: 'Incident request limit reached. Try again later.' } }));

const mongoose = require('mongoose');

function findIncidentByIdOrCode(id) {
  const isObjectId = mongoose.Types.ObjectId.isValid(id) && id.length === 24;
  return Incident.findOne({
    $or: [
      { incidentId: id },
      ...(isObjectId ? [{ _id: id }] : [])
    ]
  });
}

function formatIncident(i) {
  return {
    _id: i._id,
    id: i._id,
    incidentId: i.incidentId || `INC-${i._id.toString().slice(-4).toUpperCase()}`,
    createdAt: i.createdAt ? i.createdAt.toISOString() : new Date().toISOString(),
    resolvedAt: i.resolvedAt ? i.resolvedAt.toISOString() : null,
    category: i.category || (i.source === 'CALL_ANALYSIS' ? 'Voice Spoof Alert' : i.source === 'PROMPT_SCAN' ? 'DLP Credential Leak' : 'Policy Violation'),
    severity: i.severity,
    riskScore: i.riskScore,
    actionTaken: i.actionTaken,
    status: i.status,
    description: i.title || i.description || 'Security Incident',
    assignedTo: i.assignedAnalyst || null,
    dueAt: require('../services/incidentOperations').dueAt(i),
    overdue: ['OPEN', 'INVESTIGATING'].includes(i.status) && require('../services/incidentOperations').dueAt(i) < new Date(),
    escalatedAt: i.escalatedAt || null,
    assignedAnalystId: i.assignedAnalystId?.toString() || null,
    triggeredBy: i.username || 'anonymous',
    source: i.source,
    deviceId: i.deviceId?.toString() || null,
    fileRef: i.fileRef || null,
    requestId: i.gatewayRequestId || null,
    gatewayStage: i.gatewayStage || null,
    entityTypes: i.entityTypes || [],
    entityCount: i.entityCount || 0,
    auditLogId: i.auditLogId ? i.auditLogId.toString() : null,
    riskBreakdown: {
      voiceRisk: i.contributingFactors?.voiceRisk || 0,
      socialRisk: i.contributingFactors?.socialRisk || 0,
      dlpRisk: i.contributingFactors?.dlpSensitivity || 0
    },
    notes: (i.notes || []).map(n => ({
      author: n.author || 'Analyst',
      note: n.text || n.note || '',
      text: n.text || n.note || '',
      timestamp: n.createdAt ? n.createdAt.toISOString() : new Date().toISOString(),
      createdAt: n.createdAt ? n.createdAt.toISOString() : new Date().toISOString()
    }))
  };
}

// GET /api/v1/incidents - List incidents with optional status & severity filtering
router.get('/', async (req, res) => {
  try {
    const { status, severity, limit = 50, skip = 0 } = req.query;
    if ((status && !['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'].includes(status)) ||
        (severity && !['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(severity)) ||
        !/^\d+$/.test(String(limit)) || !/^\d+$/.test(String(skip)) ||
        Number(limit) < 1 || Number(limit) > 100 || Number(skip) > 100000) {
      return res.status(400).json({ status: 'error', error: 'Invalid incident filters or pagination' });
    }
    const filter = {};
    if (status) filter.status = status;
    if (severity) filter.severity = severity;

    const incidents = await Incident.find(filter)
      .sort({ createdAt: -1 })
      .skip(parseInt(skip, 10))
      .limit(parseInt(limit, 10));

    const total = await Incident.countDocuments(filter);

    res.status(200).json({
      status: 'success',
      data: {
        total,
        incidents: incidents.map(formatIncident)
      }
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      error: 'Failed to retrieve incidents'
    });
  }
});

// GET /api/v1/incidents/:id - Get single incident
router.get('/groups', async (req, res) => {
  try {
    const rows = await Incident.aggregate([
      { $match: { createdAt: { $gte: new Date(Date.now() - 86400000) } } },
      { $group: { _id: { userId: '$userId', deviceId: '$deviceId', category: '$category', source: '$source' }, count: { $sum: 1 }, latest: { $max: '$createdAt' }, open: { $sum: { $cond: [{ $in: ['$status', ['OPEN', 'INVESTIGATING']] }, 1, 0] } } } },
      { $match: { count: { $gt: 1 } } }, { $sort: { count: -1 } }, { $limit: 30 }
    ]);
    res.json({ data: rows });
  } catch { res.status(503).json({ error: 'Incident groups unavailable' }); }
});
router.get('/:id/timeline', async (req, res) => {
  try {
    const incident = await findIncidentByIdOrCode(req.params.id);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });
    const Event = require('../models/GatewayEvent');
    const start = new Date(new Date(incident.createdAt).getTime() - 24 * 3600000);
    const end = new Date(new Date(incident.createdAt).getTime() + 24 * 3600000);
    const filter = incident.deviceId ? { deviceId: incident.deviceId } : incident.userId ? { userId: incident.userId, source: { $ne: 'ENDPOINT_AGENT' } } : null;
    const requestEvents = incident.gatewayRequestId ? await Event.find({ requestId: incident.gatewayRequestId }).sort({ timestamp: 1 }).limit(30).lean() : [];
    const related = filter ? await Event.find({ ...filter, requestId: { $ne: incident.gatewayRequestId }, timestamp: { $gte: start, $lte: end } }).sort({ timestamp: -1 }).limit(40).lean() : [];
    const updates = await AuditLog.find({ eventType: 'INCIDENT_UPDATED', 'details.incidentId': incident.incidentId }).sort({ timestamp: 1 }).limit(50).lean();
    const events = [...requestEvents.map(e => ({ at: e.timestamp, kind: 'REQUEST', source: e.source, action: e.action, detail: e.reason, requestId: e.requestId, entityTypes: e.entityTypes })),
      { at: incident.createdAt, kind: 'CASE', action: incident.actionTaken, detail: 'Incident opened' },
      ...updates.map(e => ({ at: e.timestamp, kind: 'TRIAGE', action: e.details.newStatus, detail: e.details.assignedTo ? 'Case assigned or updated by analyst' : 'Case updated by analyst' }))].sort((a, b) => new Date(a.at) - new Date(b.at));
    res.json({ status: 'success', data: { events, related: related.map(e => ({ at: e.timestamp, source: e.source, action: e.action, requestId: e.requestId, entityTypes: e.entityTypes })), correlation: incident.deviceId ? 'Same device, within 24 hours of the case' : 'Same account, within 24 hours of the case', limited: true } });
  } catch { res.status(503).json({ error: 'Incident timeline unavailable' }); }
});
router.get('/:id/report', async (req, res) => {
  try {
    if (req.query.format && !['html', 'json'].includes(req.query.format)) return res.status(400).json({ error: 'Choose HTML or JSON' });
    const incident = await findIncidentByIdOrCode(req.params.id);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });
    const events = incident.gatewayRequestId ? await require('../models/GatewayEvent').find({ requestId: incident.gatewayRequestId }).sort({ timestamp: 1 }).limit(100).lean() : [];
    const updates = await AuditLog.find({ eventType: 'INCIDENT_UPDATED', 'details.incidentId': incident.incidentId }).sort({ timestamp: 1 }).limit(500).lean();
    await AuditLog.logEvent({ eventType: 'REPORT_EXPORTED', userId: req.user.id, username: req.user.username,
      userRole: req.user.role, details: { incidentId: incident.incidentId || String(incident._id) } });
    const verification = await AuditLog.verifyChain();
    const report = require('../services/incidentReport');
    const data = report.reportData(incident, events, updates, verification);
    res.set('Cache-Control', 'no-store');
    res.set('Content-Disposition', `attachment; filename="easp-incident-${incident._id}.${req.query.format === 'json' ? 'json' : 'html'}"`);
    if (req.query.format === 'json') return res.json(data);
    res.type('html').send(report.htmlReport(data));
  } catch { res.status(503).json({ error: 'Incident report unavailable' }); }
});
router.get('/:id', async (req, res) => {
  try {
    const incident = await findIncidentByIdOrCode(req.params.id);
    if (!incident) {
      return res.status(404).json({
        status: 'error',
        error: 'Incident not found'
      });
    }

    res.status(200).json({
      status: 'success',
      data: formatIncident(incident)
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      error: 'Failed to retrieve incident'
    });
  }
});

// PATCH /api/v1/incidents/:id - Triage incident status and append notes
router.patch('/:id', async (req, res) => {
  try {
    const { status, note, assignToMe, dueAt } = req.body || {};
    if (!req.body || Array.isArray(req.body) ||
        Object.keys(req.body).some(key => !['status', 'note', 'assignToMe', 'dueAt'].includes(key)) ||
        (status !== undefined && (typeof status !== 'string' || !['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'].includes(status.toUpperCase()))) ||
        (note !== undefined && (typeof note !== 'string' || !note.trim() || note.length > 2000)) ||
        (assignToMe !== undefined && typeof assignToMe !== 'boolean') ||
        (dueAt !== undefined && (typeof dueAt !== 'string' || !Number.isFinite(Date.parse(dueAt)) || Date.parse(dueAt) <= Date.now() || Date.parse(dueAt) > Date.now() + 30 * 86400000)) ||
        (status === undefined && note === undefined && assignToMe === undefined && dueAt === undefined)) {
      return res.status(400).json({ status: 'error', error: 'Invalid incident update' });
    }
    const incident = await findIncidentByIdOrCode(req.params.id);

    if (!incident) {
      return res.status(404).json({
        status: 'error',
        error: 'Incident not found'
      });
    }

    if (status && ['OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED'].includes(status.toUpperCase())) {
      incident.status = status.toUpperCase();
      if (['RESOLVED', 'DISMISSED'].includes(incident.status)) {
        incident.resolvedAt = new Date();
      } else { incident.resolvedAt = undefined; }
    }

    if (assignToMe === true) {
      if (incident.assignedAnalystId && incident.assignedAnalystId.toString() !== req.user.id.toString() && req.user.role !== 'Administrator') {
        return res.status(409).json({ status: 'error', error: 'This case is assigned to another analyst' });
      }
      incident.assignedAnalystId = req.user.id;
      incident.assignedAnalyst = req.user.username;
    } else if (assignToMe === false) {
      if (incident.assignedAnalystId && incident.assignedAnalystId.toString() !== req.user.id.toString() && req.user.role !== 'Administrator') {
        return res.status(409).json({ status: 'error', error: 'Only the assigned analyst or an administrator can release this case' });
      }
      incident.assignedAnalystId = null;
      incident.assignedAnalyst = null;
    }

    if (dueAt !== undefined) {
      if (req.user.role !== 'Administrator' && incident.assignedAnalystId?.toString() !== req.user.id.toString()) return res.status(403).json({ error: 'Claim the case before changing its deadline' });
      incident.dueAt = new Date(dueAt); incident.escalatedAt = undefined;
    }
    if (note && typeof note === 'string') {
      incident.notes.push({
        author: req.user.username || 'Analyst',
        text: note,
        createdAt: new Date()
      });
    }

    await incident.save();

    // Audit log the status update
    await AuditLog.logEvent({
      eventType: 'INCIDENT_UPDATED',
      userId: req.user.id,
      username: req.user.username,
      userRole: req.user.role,
      actionTaken: 'INFO',
      riskScore: incident.riskScore,
      riskLevel: incident.riskLevel,
      details: {
        incidentId: incident.incidentId || incident._id,
        newStatus: incident.status,
        noteAdded: !!note,
        deadlineChanged: dueAt !== undefined,
        dueAt: incident.dueAt,
        assignedTo: incident.assignedAnalyst || null
      }
    });

    res.status(200).json({
      status: 'success',
      message: 'Incident updated successfully',
      data: formatIncident(incident)
    });
  } catch (err) {
    if (err.name === 'VersionError') return res.status(409).json({ status: 'error', error: 'Case changed during your update. Refresh and try again.' });
    res.status(500).json({
      status: 'error',
      error: 'Failed to update incident'
    });
  }
});

module.exports = router;
