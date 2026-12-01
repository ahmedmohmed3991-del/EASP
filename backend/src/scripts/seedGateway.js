const User = require('../models/User');
const Policy = require('../models/Policy');

async function seedGateway() {
  for (const [username, role] of [['admin', 'Administrator'], ['analyst', 'Analyst'], ['employee', 'Employee']]) {
    const password = process.env[`GATEWAY_${username.toUpperCase()}_PASSWORD`];
    if (!password || password.length < 12) throw new Error(`Configure the ${username} gateway password with at least 12 characters`);
    const email = `${username}@easp.local`;
    if (!await User.findOne({ email })) {
      await User.create({ username, email, role, passwordHash: await User.hashPassword(password) });
    }
  }
  for (const rule of [
    { name: 'Gateway high risk block', minRiskScore: 0.7, maxRiskScore: 1, action: 'BLOCK', priority: 10 },
    { name: 'Gateway protected delivery', minRiskScore: 0, maxRiskScore: 0.6999, action: 'ALLOW', priority: 20 }
  ]) await Policy.findOneAndUpdate({ name: rule.name }, { ...rule, description: 'Gateway baseline; all matched PII is redacted and credentials are blocked before delivery',
    targetRole: 'All', isActive: true, requireDlpRedaction: false }, { upsert: true });
  // No fabricated incidents, audit records or live activity are seeded.
}
module.exports = { seedGateway };
