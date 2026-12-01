const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('../../backend/node_modules/dotenv');
const { checkProduction } = require('../../backend/src/config/productionReadiness');
const envPath = path.resolve(process.argv[2] || path.join(__dirname, '../../.env.production'));
try {
  const blockers = checkProduction(dotenv.parse(fs.readFileSync(envPath)));
  for (const blocker of blockers) console.log(`BLOCKED: ${blocker}`);
  if (blockers.length) process.exitCode = 1;
  else console.log('Production settings check passed. Next verify container builds, image scans, HTTPS, backup restore and deployed security behavior. This check does not publish the site.');
} catch { console.error('BLOCKED: Production environment file unavailable. Run prepare-production.ps1.'); process.exitCode = 1; }
