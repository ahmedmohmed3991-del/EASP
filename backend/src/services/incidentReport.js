const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
function reportData(incident, events, updates, verification) {
  return { version: 1, generatedAt: new Date().toISOString(),
    incident: { id: incident.incidentId || String(incident._id), status: incident.status, severity: incident.severity,
      source: incident.source, action: incident.actionTaken, riskScore: incident.riskScore,
      createdAt: incident.createdAt, resolvedAt: incident.resolvedAt || null, assignedTo: incident.assignedAnalyst || null,
      requestId: incident.gatewayRequestId || null, entityTypes: incident.entityTypes || [], entityCount: incident.entityCount || 0,
      analystNoteCount: incident.notes?.length || 0 },
    timeline: [
      ...events.map(e => ({ at: e.timestamp, stage: e.stage, action: e.action, policy: e.policyName || null, entityTypes: e.entityTypes, entityCount: e.entityCount })),
      ...updates.map(e => ({ at: e.timestamp, stage: 'ANALYST_UPDATE', action: e.details.newStatus, assignedTo: e.details.assignedTo || null, noteAdded: e.details.noteAdded === true }))
    ].sort((a, b) => new Date(a.at) - new Date(b.at)),
    auditVerification: { valid: verification.chainValid === true, verifiedRecords: verification.verifiedRecords || 0,
      headHash: verification.headHash || null, checkedAt: new Date().toISOString() },
    privacy: 'Prompts, replies, filenames, original secrets and free-text analyst notes are excluded. Metadata may identify an account. Audit verification describes the ledger at export time.' };
}
function htmlReport(data) {
  const incident = data.incident, audit = data.auditVerification;
  const fields = [['Case', incident.id], ['Status', incident.status], ['Severity', incident.severity], ['Source', incident.source],
    ['Decision', incident.action], ['Risk score', typeof incident.riskScore === 'number' ? `${(incident.riskScore * 100).toFixed(1)}%` : 'Unavailable'],
    ['Opened', incident.createdAt], ['Closed', incident.resolvedAt || 'Open'], ['Assigned to', incident.assignedTo || 'Unassigned'],
    ['Detected types', incident.entityTypes.join(', ') || 'None'], ['Detected fields', incident.entityCount], ['Analyst notes recorded', incident.analystNoteCount]];
  const summary = fields.map(([label, value]) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join('');
  const timeline = data.timeline.map(row => `<tr><td>${escapeHtml(row.at)}</td><td>${escapeHtml(row.stage)}</td><td>${escapeHtml(row.action)}</td><td>${escapeHtml(row.policy || row.assignedTo || (row.noteAdded ? 'Analyst note added' : ''))}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nuvora incident report</title>
    <style>body{font:16px/1.6 system-ui,sans-serif;max-width:1000px;margin:40px auto;padding:24px;color:#152238}h1{font-size:32px;margin-bottom:8px}h2{margin-top:32px}header{border-bottom:3px solid #147d6c;padding-bottom:20px}.brand{color:#147d6c;font-weight:700;letter-spacing:.12em}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{text-align:left;vertical-align:top;padding:12px;border-bottom:1px solid #d6e0e9;overflow-wrap:anywhere}th{background:#f1f5f9;font-weight:600}code{display:block;overflow-wrap:anywhere;background:#f1f5f9;padding:12px}.privacy{font-size:14px;color:#475569}.integrity{padding:20px;border:1px solid #d6e0e9;border-radius:10px}@media print{body{margin:0;padding:10px;font-size:12px}.help{display:none}tr,.integrity{break-inside:avoid}thead{display:table-header-group}}</style>
    <header><span class="brand">Nuvora / SECURITY OPERATIONS</span><h1>Incident report</h1><p>${escapeHtml(incident.id)} · Generated ${escapeHtml(data.generatedAt)}</p></header>
    <p class="help">Use your browser's Print command to print or save as PDF.</p><h2>Case details</h2><table>${summary}</table>
    <h2>Activity timeline</h2><p>Available retained request stages and analyst actions. Free-text notes are excluded.</p><table><thead><tr><th>Time</th><th>Stage</th><th>Action</th><th>Policy or analyst action</th></tr></thead><tbody>${timeline || '<tr><td colspan="4">No retained timeline events.</td></tr>'}</tbody></table>
    <h2>Ledger integrity</h2><section class="integrity"><strong>${audit.valid ? 'Audit chain verified' : 'Audit chain verification failed'}</strong><p>${escapeHtml(audit.verifiedRecords)} records verified at ${escapeHtml(audit.checkedAt)}</p><p>Ledger head hash</p><code>${escapeHtml(audit.headHash || 'Unavailable')}</code></section>
    <h2>Privacy and scope</h2><p class="privacy">${escapeHtml(data.privacy)}</p></html>`;
}
module.exports = { reportData, htmlReport };
