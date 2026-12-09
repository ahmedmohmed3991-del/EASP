// EASP Backend - Enterprise AI Security Platform
// Security-hardened Express entry point wiring all 15 project phases.

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');

const env = require('./config/env');
const { connectDB } = require('./config/db');
const { corsOptions } = require('./config/cors');
const { helmetOptions } = require('./config/helmet');
const { requestLogger } = require('./middleware/requestLogger');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

// Route modules
const healthRoutes = require('./routes/health');
const authRoutes = require('./routes/auth');
const securityRoutes = require('./routes/security');
const incidentsRoutes = require('./routes/incidents');
const auditLogsRoutes = require('./routes/auditLogs');
const policiesRoutes = require('./routes/policies');
const metricsRoutes = require('./routes/metrics');
const gatewayRoutes = require('./routes/gateway');

const app = express();
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 2); // Caddy -> Nginx -> API; neither API nor Nginx is publicly published.

// 1. Helmet security headers (Content-Security-Policy, HSTS, X-Frame-Options, etc.)
app.use(helmet(helmetOptions));

// 2. Strict CORS allow-list
app.use(cors(corsOptions));

// 3. Request Logging & Security Audit Hook
app.use(requestLogger);

// 4. Request Body Parsers (bounded size to mitigate DoS)
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 5. Application Routes
app.use('/health', healthRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/security', securityRoutes);
app.use('/api/v1/incidents', incidentsRoutes);
app.use('/api/v1/audit-logs', auditLogsRoutes);
app.use('/api/v1/policies', policiesRoutes);
app.use('/api/v1/metrics', metricsRoutes);
app.use('/api/v1/gateway', gatewayRoutes);
app.use('/api/v1/conversations', require('./routes/conversations'));
app.use('/api/v1/pdf-protection', require('./routes/pdfProtection'));
app.use('/api/v1/incident-operations', require('./routes/incidentOperations'));
app.use('/api/v1/similarity', require('./routes/similarity'));
app.use('/api/v1/detection-feedback', require('./routes/detectionFeedback'));
app.use('/api/v1/governance', require('./routes/governance'));
app.use('/api/v1/confidential', require('./routes/confidential'));
app.use('/api/v1/endpoints', require('./routes/endpoints'));
app.use('/api/v1/mfa', require('./routes/mfa'));
app.use('/api/v1/approvals', require('./routes/approvals'));
app.use('/api/v1/sensitive-actions', require('./routes/sensitiveActions'));
app.use('/api/v1/outbound-email', require('./routes/outboundEmail'));
app.use('/api/v1/coaching', require('./routes/coaching'));
app.use('/api/v1/exposure', require('./routes/exposure'));
app.use('/api/v1/evaluation', require('./routes/evaluation'));

app.get('/', (req, res) => {
  res.status(200).json({
    service: 'easp-backend',
    status: 'running',
    version: '1.0.0',
    message: 'EASP Enterprise AI Security Platform Backend is active.',
    architecture: 'Two-Branch Defense: Voice Anti-Spoofing & Reversible Generative AI DLP'
  });
});

// 6. Centralized Error Handling
app.use(notFoundHandler);
app.use(errorHandler);

async function start() {
  await connectDB();
  require('./services/incidentOperations').start();
  await require('./services/evaluationRecovery').recover();
  if (env.NODE_ENV === 'production') await require('./scripts/bootstrapProduction').bootstrapProduction();
  const settings = await require('./models/Governance').findOne({ key: 'platform' });
  if (settings) {
    process.env.GATEWAY_EVENT_RETENTION_DAYS = String(settings.activityRetentionDays);
    process.env.TOKEN_RETENTION_HOURS = String(settings.tokenRetentionHours);
  }

  // Auto-seed policies & initial data if policies are empty
  try {
    const Policy = require('./models/Policy');
    const policyCount = await Policy.countDocuments();
    if (policyCount === 0 && env.NODE_ENV !== 'production') {
      console.log('[EASP Backend] Initializing database baseline...');
      if (process.env.EASP_GATEWAY_ONLY === 'true') {
        const { seedGateway } = require('./scripts/seedGateway');
        await seedGateway();
      } else {
        const { seedAll } = require('./scripts/seedAll');
        await seedAll();
      }
    }
  } catch (err) {
    console.error('[EASP Backend] Auto-seed check warning:', err.message);
  }

  app.listen(env.PORT, env.API_HOST, () => {
    console.log(`[EASP Backend] Listening on port ${env.PORT} (${env.NODE_ENV})`);
  });
}

if (require.main === module) {
  start();
}

module.exports = app;
