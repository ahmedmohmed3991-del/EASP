const express = require('express');
const path = require('node:path');
const { createHash, timingSafeEqual } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');

function supportApp({ gatewayOrigin, appKey, deskPassword }) {
  const gateway = new URL('/api/v1/gateway/support/chat', gatewayOrigin);
  if (gateway.protocol !== 'https:' && !(gateway.protocol === 'http:' && gateway.hostname === '127.0.0.1')) throw Error('Use HTTPS or loopback HTTP');
  if (!/^[a-f0-9]{64}$/i.test(appKey || '') || !deskPassword || deskPassword.length < 20) throw Error('Configure application key and desk login');
  const digest = value => createHash('sha256').update(value).digest();
  const login = digest(deskPassword);
  const app = express();
  const assets = path.resolve(__dirname, '../../frontend/public');
  app.get(['/', '/support-desk.html'], (req, res) => res.sendFile(path.join(assets, 'support-desk.html')));
  app.get('/support-desk.mjs', (req, res) => res.sendFile(path.join(assets, 'support-desk.mjs')));
  app.post('/draft', rateLimit({ windowMs: 60000, limit: 30 }), express.json({limit:'128kb'}), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!timingSafeEqual(login, digest(req.get('X-Desk-Login') || ''))) return res.sendStatus(403);
    try {
      const response = await fetch(gateway, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90000),
        headers: { 'Content-Type': 'application/json', Authorization: req.get('Authorization') || '', 'X-Support-App-Key': appKey },
        body: JSON.stringify({message: req.body.message, answerStyle: 'brief'}) });
      res.status(response.status).json(await response.json());
    } catch { res.status(502).json({error:'Gateway unavailable'}); }
  });
  return app;
}
module.exports = { supportApp };
if (require.main === module) {
  supportApp({ gatewayOrigin: process.env.NUVORA_GATEWAY_ORIGIN, appKey: process.env.SUPPORT_APP_KEY,
    deskPassword: process.env.SUPPORT_DESK_PASSWORD }).listen(3081, '127.0.0.1');
}
