import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRoute, routeHash } from '../src/services/workspaceNavigation.js';
test('workspace links preserve authorized destinations and reject forbidden or malformed routes', () => {
  assert.equal(readRoute('#page=evaluation-lab', 'Employee').tab, 'secure-chat');
  assert.equal(readRoute('#page=evaluation-lab', 'Analyst').tab, 'evaluation-lab');
  assert.equal(readRoute('#page=team-settings', 'Analyst').tab, 'secure-chat');
  assert.equal(readRoute('#page=team-settings', 'Administrator').tab, 'team-settings');
  assert.equal(readRoute('#page=made-up', 'Administrator').tab, 'secure-chat');
  const route = { tab: 'incident-desk', incidentId: 'a'.repeat(24) };
  assert.deepEqual(readRoute(routeHash(route), 'Analyst'), route);
  assert.equal(readRoute('#page=incident-desk&incident=bad', 'Analyst').incidentId, null);
});
