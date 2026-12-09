// Destination-aware classification policy for the AI gateway.
//
// A classification describes the content: PUBLIC, INTERNAL or CONFIDENTIAL, taken from markings,
// registered confidential references and detected entities. The destination describes where the
// content is going: the local model on this machine, or an external provider.
//
// The matrix is a floor. An administrator rule may tighten the result, never weaken it, and an
// unknown label or destination fails closed instead of defaulting to ALLOW.

const DESTINATIONS = ['local', 'external'];
const RANK = { ALLOW: 0, REDACT: 1, ESCALATE: 2, BLOCK: 3 };

const DEFAULT_MATRIX = {
  PUBLIC: { local: 'ALLOW', external: 'ALLOW' },
  INTERNAL: { local: 'REDACT', external: 'REDACT' },
  CONFIDENTIAL: { local: 'REDACT', external: 'ESCALATE' }
};

function normaliseDestination(destination) {
  return DESTINATIONS.includes(destination) ? destination : 'external';
}

function validateMatrix(matrix) {
  if (!matrix || typeof matrix !== 'object') throw Error('Invalid classification policy');
  const allowed = { PUBLIC: ['ALLOW', 'REDACT', 'ESCALATE', 'BLOCK'], INTERNAL: ['REDACT', 'ESCALATE', 'BLOCK'], CONFIDENTIAL: ['REDACT', 'ESCALATE', 'BLOCK'] };
  for (const label of Object.keys(allowed)) {
    const row = matrix[label];
    if (!row || typeof row !== 'object') throw Error('Invalid classification policy');
    for (const destination of DESTINATIONS) {
      if (!allowed[label].includes(row[destination])) throw Error(`Invalid classification policy for ${label}/${destination}`);
    }
  }
  return { PUBLIC: { ...matrix.PUBLIC }, INTERNAL: { ...matrix.INTERNAL }, CONFIDENTIAL: { ...matrix.CONFIDENTIAL } };
}

function decide(classification, entities = [], destination = 'local', matrix = DEFAULT_MATRIX) {
  if (classification?.hardBlock) return 'BLOCK';
  const row = matrix?.[classification?.label];
  if (!row) throw Error('Classification policy unavailable');
  const action = row[normaliseDestination(destination)];
  if (!action) throw Error('Classification policy unavailable');
  // A marking alone gives no safe fields to redact; require analyst review instead.
  if (action === 'REDACT' && !entities.length) return 'ESCALATE';
  return action;
}

// Raise an action to the floor. Never lowers a decision the policy engine already made.
function raise(action, floor) {
  if (!floor) return action;
  const current = Object.hasOwn(RANK, action) ? RANK[action] : RANK.BLOCK;
  if (!Object.hasOwn(RANK, floor)) return 'BLOCK';
  return RANK[floor] > current ? floor : action;
}

module.exports = { DESTINATIONS, DEFAULT_MATRIX, decide, raise, validateMatrix, normaliseDestination };
