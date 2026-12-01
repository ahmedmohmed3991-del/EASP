// Summarize existing incidents; never create duplicate cases or copy prompt values.
function summarize(incidents, now = Date.now()) {
  const groups = new Map(), cutoff = now - 15 * 60 * 1000;
  for (const incident of incidents) {
    if (!incident.gatewayRequestId || !incident.userId || new Date(incident.createdAt).getTime() < cutoff || incident.status === 'DISMISSED') continue;
    const key = incident.userId.toString();
    if (!groups.has(key)) groups.set(key, { userId: key, username: incident.username, requestIds: new Set(), incidentIds: [], entityTypes: new Set(), lastSeen: incident.createdAt });
    const group = groups.get(key); group.requestIds.add(incident.gatewayRequestId); group.incidentIds.push(incident.incidentId);
    for (const type of incident.entityTypes || []) group.entityTypes.add(type);
    if (new Date(incident.createdAt) > new Date(group.lastSeen)) group.lastSeen = incident.createdAt;
  }
  return [...groups.values()].filter(g => g.requestIds.size >= 3).map(g => ({ ...g, requestIds: [...g.requestIds],
    entityTypes: [...g.entityTypes], count: g.requestIds.size, windowMinutes: 15, severity: 'HIGH',
    description: 'Three or more blocked requests in 15 minutes. Review the related incidents; this is an activity signal, not a judgment of intent.' }));
}
module.exports = { summarize };
