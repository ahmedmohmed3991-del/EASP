// Read-only endpoint storage verification; outputs counts only.
const mongoose = require('mongoose');
const assert = require('node:assert/strict');
async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const devices = await db.collection('endpointdevices').find({}).toArray();
  const scans = await db.collection('endpointscans').find({}).toArray();
  const events = await db.collection('gatewayevents').find({ source: 'ENDPOINT_AGENT' }).toArray();
  const incidents = await db.collection('incidents').find({ source: 'ENDPOINT_AGENT' }).toArray();
  const audits = await db.collection('auditlogs').find({ 'details.deviceId': { $exists: true } }).toArray();
  assert.ok(devices.length >= 2 && scans.length >= 7 && incidents.length >= 5);
  for (const scan of scans) assert.match(scan.contentFingerprint, /^[a-f0-9]{64}$/);
  for (const device of devices) {
    assert.equal(device.credential, undefined); assert.equal(device.enrollmentToken, undefined);
    if (device.revokedAt) assert.equal(device.credentialHash, undefined);
    else if (device.enrolledAt) assert.match(device.credentialHash, /^[a-f0-9]{64}$/);
  }
  const serialized = JSON.stringify({ devices, scans, events, incidents, audits });
  for (const secret of ['customer@example.com', 'Synthetic_AgentOnly123!', 'public-demo.txt', 'synthetic-private-name.txt', 'Project Aurora internal launch schedule']) assert.ok(!serialized.includes(secret));
  console.log(JSON.stringify({ database: db.databaseName, passed: true, devices: devices.length, scans: scans.length, events: events.length, incidents: incidents.length, audits: audits.length, rawSampleValuesStored: false }));
}
main().catch(() => { console.error('Endpoint storage verification failed'); process.exitCode = 1; }).finally(() => mongoose.disconnect());
