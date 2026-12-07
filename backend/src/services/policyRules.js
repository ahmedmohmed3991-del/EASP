const ROLES = ['All', 'Employee', 'Analyst', 'Administrator'];
const SOURCES = ['All', 'CHAT', 'SUPPORT_DESK', 'DOCUMENT', 'BROWSER_EXTENSION', 'PROMPT_SCAN', 'CALL_ANALYSIS', 'AI_GATEWAY'];
const DESTINATIONS = ['All', 'local', 'external'];
const ACTIONS = ['ALLOW', 'REDACT', 'ESCALATE', 'BLOCK'];

function validateRule(body) {
  const fields = ['name', 'description', 'applicationId', 'targetRole', 'source', 'destination', 'entityTypes', 'minOccurrences', 'minRiskScore', 'maxRiskScore', 'action', 'requireDlpRedaction', 'priority', 'isActive'];
  if (!body || Object.keys(body).some(key => !fields.includes(key))) throw new Error('Unknown policy field');
  const rule = { name: body.name, applicationId: body.applicationId || null, description: body.description || 'Administrator policy', targetRole: body.targetRole ?? 'All',
    source: body.source ?? 'All', destination: body.destination ?? 'All', entityTypes: body.entityTypes ?? [],
    minOccurrences: body.minOccurrences ?? 1, minRiskScore: body.minRiskScore ?? 0, maxRiskScore: body.maxRiskScore ?? 1, action: body.action,
    requireDlpRedaction: body.requireDlpRedaction ?? true, priority: body.priority ?? 100, isActive: body.isActive ?? true };
  if (typeof rule.name !== 'string' || !rule.name.trim() || rule.name.length > 100 ||
      typeof rule.description !== 'string' || rule.description.length > 1000 || !ROLES.includes(rule.targetRole) ||
      !SOURCES.includes(rule.source) || !DESTINATIONS.includes(rule.destination) || !ACTIONS.includes(rule.action) ||
      !Array.isArray(rule.entityTypes) || rule.entityTypes.length > 30 || rule.entityTypes.some(t => typeof t !== 'string' || !/^[A-Z][A-Z0-9_]{1,60}$/.test(t)) ||
      (rule.applicationId !== null && (typeof rule.applicationId !== 'string' || !/^[a-f0-9]{24}$/.test(rule.applicationId))) ||
      !Number.isInteger(rule.minOccurrences) || rule.minOccurrences < 1 || rule.minOccurrences > 10000 ||
      (rule.minOccurrences > 1 && !rule.entityTypes.length) ||
      !Number.isFinite(rule.minRiskScore) || !Number.isFinite(rule.maxRiskScore) || rule.minRiskScore < 0 || rule.maxRiskScore > 1 || rule.minRiskScore > rule.maxRiskScore ||
      !Number.isInteger(rule.priority) || rule.priority < 0 || rule.priority > 10000 || typeof rule.isActive !== 'boolean' || typeof rule.requireDlpRedaction !== 'boolean') {
    throw new Error('Invalid policy settings: check role, source, entity types, action and risk range');
  }
  rule.name = rule.name.trim(); rule.entityTypes = [...new Set(rule.entityTypes)];
  return rule;
}

function decide(policies, { applicationId = null, userRole = 'Employee', source = 'PROMPT_SCAN', destination = 'local', riskScore = 0, dlpFindings = [] }) {
  if (dlpFindings.some(e => e.category === 'CREDENTIAL')) return { action: 'BLOCK', policyName: 'Credential protection', policyId: null,
    requireDlpRedaction: true, reason: 'Credentials are always blocked; administrator rules cannot override this protection.' };
  const counts = new Map();
  for (const { entity_type } of dlpFindings) counts.set(entity_type, (counts.get(entity_type) || 0) + 1);
  const rule = [...policies].sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100) || (a.name || '').localeCompare(b.name || '')).find(p => p.isActive !== false &&
    (!p.applicationId || p.applicationId === applicationId) &&
    (!p.targetRole || p.targetRole === 'All' || p.targetRole === userRole) &&
    (!p.source || p.source === 'All' || p.source === source) &&
    (!p.destination || p.destination === 'All' || p.destination === destination) &&
    (!(p.entityTypes?.length) || p.entityTypes.some(type => (counts.get(type) || 0) >= (p.minOccurrences ?? 1))) && riskScore >= p.minRiskScore && riskScore <= p.maxRiskScore);
  let action = rule?.action || 'BLOCK';
  if (!['BLOCK', 'ESCALATE'].includes(action) && (dlpFindings.length || rule?.requireDlpRedaction)) action = 'REDACT';
  return { action, policyName: rule?.name || 'No matching rule: fail closed', policyId: rule?._id?.toString() || null,
    requireDlpRedaction: action === 'REDACT', reason: rule ? `Matched ${rule.name}; evaluated role, source, destination, entity types and risk range.` : 'No active rule matches this request.' };
}
module.exports = { validateRule, decide, ROLES, SOURCES, DESTINATIONS, ACTIONS };
