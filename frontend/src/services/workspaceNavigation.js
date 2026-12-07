const shared = new Set(['secure-chat', 'document-sharing', 'prompt-scanner', 'voice-deepfake', 'approvals', 'account-security', 'protection-scope', 'system-status']);
const analyst = new Set(['endpoint-devices', 'detection-quality', 'evaluation-lab', 'live-activity', 'incident-desk', 'audit-chain', 'policy-engine', 'platform-metrics']);
export function readRoute(hash, role, demoEnabled = false) {
  const params = new URLSearchParams((hash || '').replace(/^#/, ''));
  const tab = params.get('page') || 'secure-chat';
  const allowed = shared.has(tab) || (['Analyst', 'Administrator'].includes(role) && analyst.has(tab)) ||
    (role === 'Administrator' && tab === 'team-settings') || (demoEnabled && tab === 'demo');
  const incident = params.get('incident');
  return { tab: allowed ? tab : 'secure-chat', incidentId: allowed && tab === 'incident-desk' && /^[a-f0-9]{24}$/i.test(incident || '') ? incident : null };
}
export function routeHash(route) {
  const params = new URLSearchParams({ page: route.tab });
  if (route.tab === 'incident-desk' && route.incidentId) params.set('incident', route.incidentId);
  return '#' + params;
}
