// Disposable local rehearsal; real MongoDB, inspection and local model.
process.env.NODE_ENV = 'test';
process.env.ALLOWED_ORIGINS = 'http://127.0.0.1:3097';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:8087';
process.env.LLM_BASE_URL = 'http://127.0.0.1:11434/v1';
process.env.LLM_MODEL = 'qwen3.5:0.8b';
process.env.JWT_SECRET = require('node:crypto').randomBytes(48).toString('hex');
process.env.JWT_REFRESH_SECRET = require('node:crypto').randomBytes(48).toString('hex');
process.env.ENCRYPTION_SECRET_KEY = require('node:crypto').randomBytes(32).toString('hex');
const mongoose = require('mongoose');
const app = require('../src/server');
async function main() {
  const database = 'easp_rehearsal_' + require('node:crypto').randomBytes(6).toString('hex');
  await mongoose.connect('mongodb://127.0.0.1:27017', { dbName: database });
  const User = require('../src/models/User');
  await User.create({ username: 'rehearsal', email: 'rehearsal@example.test', role: 'Analyst',
    passwordHash: await User.hashPassword('Synthetic_Rehearsal_Only123!') });
  await require('../src/models/Policy').create({ name: 'Rehearsal default', description: 'Synthetic test only',
    action: 'ALLOW', priority: 1000, targetRole: 'All', isActive: true, minRiskScore: 0, maxRiskScore: 1 });
  const server = app.listen(5087, '127.0.0.1', () => console.log('Rehearsal ready on 5087'));
  async function stop() {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name !== database || !database.startsWith('easp_rehearsal_')) throw new Error('Wrong database');
    await mongoose.connection.dropDatabase(); await mongoose.disconnect(); process.exit(0);
  }
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
main().catch(() => { console.error('Rehearsal startup failed'); process.exitCode = 1; });
