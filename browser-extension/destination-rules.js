/* Shared pure rules compiler, used by the panel, worker and tests. */
function compileDestinations(policy, gatewayOrigin) {
  if (!policy?.enabled) return [];
  const gateway = new URL(gatewayOrigin).hostname;
  if (!Array.isArray(policy.blockedDomains) || policy.blockedDomains.length > 30) throw new Error('Invalid destination policy');
  return [...new Set(policy.blockedDomains)].sort().map((domain, i) => {
    if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) || gateway === domain || gateway.endsWith('.' + domain)) throw new Error('Policy cannot block the gateway or an invalid domain');
    if ((policy.approvedDomains || []).some(a => a === domain || a.endsWith('.' + domain) || domain.endsWith('.' + a))) throw new Error('Approved and blocked destinations overlap');
    return { id: 1000 + i, priority: 1, action: { type: 'block' }, condition: { requestDomains: [domain] } };
  });
}
if (typeof module !== 'undefined') module.exports = { compileDestinations };
