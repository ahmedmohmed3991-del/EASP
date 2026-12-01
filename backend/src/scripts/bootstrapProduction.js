const User = require('../models/User');
const Policy = require('../models/Policy');

async function bootstrapProduction() {
  // Never seed demonstration accounts or reset an existing administrator password.
  if (await User.exists({ role: 'Administrator', isActive: true })) return;
  const email = process.env.INITIAL_ADMIN_EMAIL;
  const password = process.env.INITIAL_ADMIN_PASSWORD;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length < 16 || Buffer.byteLength(password) > 72) {
    throw new Error('Configure a valid initial administrator email and a 16–72 byte password');
  }
  if (await User.exists({ email: email.toLowerCase() })) throw new Error('Initial administrator email already belongs to another account');
  if (!await Policy.exists({})) {
    await Policy.create([
      { name: 'Production high risk block', description: 'Block high fused risk; credentials are independently blocked', minRiskScore: .7, maxRiskScore: 1, action: 'BLOCK', priority: 10, targetRole: 'All', requireDlpRedaction: false, isActive: true },
      { name: 'Production protected delivery', description: 'Deliver inspected requests after replacing any detected personal data', minRiskScore: 0, maxRiskScore: .6999, action: 'ALLOW', priority: 20, targetRole: 'All', requireDlpRedaction: false, isActive: true }
    ]);
  }
  await User.create({ username: 'Administrator', email: email.toLowerCase(), role: 'Administrator', passwordHash: await User.hashPassword(password) });
}
module.exports = { bootstrapProduction };
