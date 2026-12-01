function compare(current, baseline) {
  if (!current || !baseline || !current.results?.datasetHash || current.results.datasetHash !== baseline.results?.datasetHash) return { comparable: false, reason: 'Choose two completed runs with the same dataset fingerprint.' };
  const groups = {};
  for (const [key, now] of Object.entries(current.results.groups)) {
    const before = baseline.results.groups[key];
    if (!before || typeof now.accuracy !== 'number' || typeof before.accuracy !== 'number') continue;
    const sameCoverage = now.unavailable === 0 && before.unavailable === 0 && now.samples === before.samples;
    groups[key] = { comparable: sameCoverage, accuracyDelta: sameCoverage ? now.accuracy - before.accuracy : null,
      missesDelta: sameCoverage ? now.missedThreats - before.missedThreats : null,
      falseAlarmsDelta: sameCoverage ? now.falsePositives - before.falsePositives : null,
      p95DeltaMs: sameCoverage ? now.p95Ms - before.p95Ms : null };
  }
  return { comparable: true, groups };
}
module.exports = { compare };
