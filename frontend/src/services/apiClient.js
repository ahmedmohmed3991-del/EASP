import { validateSecurityResponse } from './securityContract';
// EASP Frontend API Client - Phase 11
// Handles authenticated HTTP communication with the Node.js backend.

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || '';

export function getAuthToken() {
  return localStorage.getItem('easp_jwt_token');
}

export function setAuthToken(token) {
  if (token) {
    localStorage.setItem('easp_jwt_token', token);
  } else {
    localStorage.removeItem('easp_jwt_token');
  }
}

export function getCurrentUser() {
  const userJson = localStorage.getItem('easp_user');
  try {
    return userJson ? JSON.parse(userJson) : null;
  } catch {
    return null;
  }
}

export function setCurrentUser(user) {
  if (user) {
    localStorage.setItem('easp_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('easp_user');
  }
}

async function request(path, options = {}) {
  const token = getAuthToken();
  const headers = {
    Accept: 'application/json',
    ...(options.headers || {})
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Handle JSON vs FormData
  if (options.body && !(options.body instanceof FormData) && typeof options.body === 'object') {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }

  let response;
  try { response = await fetch(`${BACKEND_URL}${path}`, { ...options, headers }); }
  catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Could not connect. Check your connection and try again.');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // A request from an expired session may finish after another tab signs in
    // or Account security replaces the token. Only clear the session it used.
    if (response.status === 401 && token && getAuthToken() === token) {
      setAuthToken(null);
      setCurrentUser(null);
      window.dispatchEvent(new Event('auth:logout'));
    }
    throw new Error(data.error || `HTTP error ${response.status}`);
  }
  if (path.endsWith('/scan-prompt') || path.endsWith('/analyze-call')) {
    validateSecurityResponse(data, path.endsWith('/analyze-call'));
  }
  return data;
}

// Authentication API
export const authApi = {
  logout: () => request('/api/v1/auth/logout', { method: 'POST', body: {} }),
  login: (email, password, otp) =>
    request('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password, ...(otp ? { otp } : {}) }
    }),
  getMe: () => request('/api/v1/auth/me')
};

export const mfaApi = {
  status: () => request('/api/v1/mfa'),
  action: (action, password, otp) => request(`/api/v1/mfa/${action}`, { method: 'POST', body: { password, ...(otp ? { otp } : {}) } })
};
export const approvalApi = {
  list: signal => request('/api/v1/approvals', { signal }),
  create: message => request('/api/v1/approvals', { method: 'POST', body: { message } }),
  review: (id, decision, minutes) => request(`/api/v1/approvals/${id}/review`, { method: 'POST', body: { decision, minutes } }),
  use: id => request(`/api/v1/approvals/${id}/use`, { method: 'POST', body: {} })
};
export const evaluationApi = {
  voiceBatch: body => request('/api/v1/evaluation/voice-batch', { method: 'POST', body }),
  list: signal => request('/api/v1/evaluation', { signal }),
  run: fixtures => request('/api/v1/evaluation/run', { method: 'POST', body: fixtures ? { fixtures } : {} }),
  compare: (current, baseline) => request(`/api/v1/evaluation/compare?current=${current}&baseline=${baseline}`),
  voice: body => request('/api/v1/evaluation/voice', { method: 'POST', body })
};
export async function downloadIncidentReport(id, format) {
  const response = await fetch(`${BACKEND_URL}/api/v1/incidents/${encodeURIComponent(id)}/report?format=${format}`, { headers: { Authorization: `Bearer ${getAuthToken()}` } });
  if (!response.ok) throw Error('Incident report unavailable');
  const blob = await response.blob();
  downloadBlob(blob, `easp-incident.${format}`);
}
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Security API
export const securityApi = {
  scanPrompt: (prompt) =>
    request('/api/v1/security/scan-prompt', {
      method: 'POST',
      body: { prompt }
    }),
  restoreToken: (tokenId) =>
    request('/api/v1/security/restore-token', {
      method: 'POST',
      body: { tokenId }
    }),
  analyzeCall: (formData) =>
    request('/api/v1/security/analyze-call', {
      method: 'POST',
      body: formData
    }),
  getSpeakerProfiles: () =>
    request('/api/v1/security/speaker-profiles'),
  evaluateRisk: (voiceScore, socialScore, dlpScore) =>
    request('/api/v1/security/evaluate-risk', {
      method: 'POST',
      body: { voiceScore, socialScore, dlpScore }
    })
};

// Incidents API
export const incidentApi = {
    operations: () => request('/api/v1/incident-operations'),
    saveOperations: body => request('/api/v1/incident-operations', { method: 'PUT', body }),
    groups: () => request('/api/v1/incidents/groups'),
    deadline: (id, dueAt) => request(`/api/v1/incidents/${id}`, { method: 'PATCH', body: { dueAt } }),
    getIncident: id => request(`/api/v1/incidents/${encodeURIComponent(id)}`),
    timeline: (id, signal) => request(`/api/v1/incidents/${encodeURIComponent(id)}/timeline`, { signal }),
    getIncidents: (params = {}, signal) => {
    const query = new URLSearchParams(params).toString();
      return request(`/api/v1/incidents${query ? '?' + query : ''}`, { signal });
  },
    updateIncident: (id, status, note, assignToMe) =>
    request(`/api/v1/incidents/${id}`, {
      method: 'PATCH',
        body: { status, note, assignToMe }
    })
};

// Audit Logs API
export const auditApi = {
  getLogs: (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return request(`/api/v1/audit-logs${query ? '?' + query : ''}`);
  },
  verifyChain: () => request('/api/v1/audit-logs/verify')
};

// Policies API
export const policyApi = {
  updatePolicy: (id, policy) => request(`/api/v1/policies/${id}`, { method: 'PUT', body: policy }),
  simulate: body => request('/api/v1/policies/simulate', { method: 'POST', body }),
  getPolicies: () => request('/api/v1/policies'),
  createPolicy: (policy) =>
    request('/api/v1/policies', {
      method: 'POST',
      body: policy
    })
};

export const governanceApi = {
  alerts: signal => request('/api/v1/governance/alerts', { signal }),
  settings: () => request('/api/v1/governance/settings'),
  saveSettings: body => request('/api/v1/governance/settings', { method: 'PUT', body }),
  invites: () => request('/api/v1/governance/invites'),
  createInvite: body => request('/api/v1/governance/invites', { method: 'POST', body }),
  revokeInvite: id => request(`/api/v1/governance/invites/${id}`, { method: 'DELETE' }),
  acceptInvite: body => request('/api/v1/governance/invites/accept', { method: 'POST', body })
};

export const confidentialApi = {
  list: () => request('/api/v1/confidential'),
  create: body => request('/api/v1/confidential', { method: 'POST', body }),
  setActive: (id, isActive) => request(`/api/v1/confidential/${id}`, { method: 'PATCH', body: { isActive } }),
  document: (name, file) => { const body = new FormData(); body.append('name', name); body.append('file', file); return request('/api/v1/confidential/documents', { method: 'POST', body }); }
};

// Metrics API
export const endpointApi = {
  devices: signal => request('/api/v1/endpoints/devices', { signal }),
  scans: (deviceId, signal) => request('/api/v1/endpoints/scans' + (deviceId ? '?deviceId=' + encodeURIComponent(deviceId) : ''), { signal }),
  enroll: name => request('/api/v1/endpoints/devices', { method: 'POST', body: { name } }),
  revoke: id => request(`/api/v1/endpoints/devices/${id}/revoke`, { method: 'POST', body: {} }),
  classification: () => request('/api/v1/endpoints/classification'),
  saveClassification: body => request('/api/v1/endpoints/classification', { method: 'PUT', body }),
  quality: () => request('/api/v1/endpoints/quality')
};

export const metricsApi = {
  getMetrics: () => request('/api/v1/metrics')
};

export const gatewayApi = {
  transcribe: (file, signal) => {
    const body = new FormData(); body.append('file', file, 'recording.wav');
    return request('/api/v1/gateway/voice/transcribe', { method: 'POST', body, signal });
  },
  document: (file, instruction, deliver = false) => {
    const body = new FormData(); body.append('file', file);
    if (deliver) body.append('instruction', instruction);
    return request(`/api/v1/gateway/documents/${deliver ? 'chat' : 'scan'}`, { method: 'POST', body });
  },
  status: signal => request('/api/v1/gateway/status', { signal }),
  events: signal => request('/api/v1/gateway/events', { signal }),
  preview: message => request('/api/v1/gateway/chat/preview', { method: 'POST', body: { message } }),
  chat: (message, answerStyle = 'balanced') => request('/api/v1/gateway/chat', { method: 'POST', body: { message, answerStyle } })
};

export const conversationApi = {
  list: (q = '', signal) => request('/api/v1/conversations?q=' + encodeURIComponent(q), { signal }),
  create: retentionDays => request('/api/v1/conversations', { method: 'POST', body: { retentionDays } }),
  get: id => request('/api/v1/conversations/' + id),
  rename: (id, title) => request('/api/v1/conversations/' + id, { method: 'PATCH', body: { title } }),
  remove: id => request('/api/v1/conversations/' + id, { method: 'DELETE' }),
  send: (id, message, answerStyle, clientRequestId) => request(`/api/v1/conversations/${id}/messages`, { method: 'POST', body: { message, answerStyle, clientRequestId } })
};
export const feedbackApi = {
  create: (requestId, reason) => request('/api/v1/detection-feedback', { method: 'POST', body: { requestId, reason } }),
  list: signal => request('/api/v1/detection-feedback', { signal }),
  review: id => request('/api/v1/detection-feedback/' + id, { method: 'PATCH', body: { status: 'REVIEWED' } })
};
export const assistantApi = {
  ask: body => request('/api/v1/assistant/ask', { method: 'POST', body })
};

const sharingRoot = '/api/v1/document-sharing';
export const sharingApi = {
  policies: () => request(sharingRoot + '/policies'),
  updatePolicy: (id, body) => request(sharingRoot + '/policies/' + encodeURIComponent(id), { method: 'PUT', body }),
  workbook: (action, file, options = {}) => {
    const body = new FormData();
    body.append('file', file);
    for (const [key, value] of Object.entries(options)) if (value !== undefined && value !== '') body.append(key, value);
    return request(sharingRoot + '/' + action, { method: 'POST', body });
  },
  history: () => request(sharingRoot + '/history'),
  review: (reference, body) => request(sharingRoot + '/exceptions/' + encodeURIComponent(reference) + '/review', { method: 'POST', body }),
  verify: (requestId, exportSha256) => request(sharingRoot + '/verify', { method: 'POST', body: { requestId, exportSha256 } }),
  publicKey: () => request(sharingRoot + '/public-key')
};

export const pdfApi = {
  verify: (requestId, exportSha256) => request('/api/v1/pdf-protection/verify', { method: 'POST', body: { requestId, exportSha256 } }),
  preview: file => { const body = new FormData(); body.append('file', file); return request('/api/v1/pdf-protection/preview', { method: 'POST', body }); },
  export: async (file, regions) => {
    const body = new FormData(); body.append('file', file); body.append('regions', JSON.stringify(regions));
    const result = await request('/api/v1/pdf-protection/export', { method: 'POST', body });
    const binary = atob(result.data.content);
    if (!binary.startsWith('%PDF-')) throw Error('PDF export unavailable');
    downloadBlob(new Blob([Uint8Array.from(binary, character => character.charCodeAt(0))], { type: 'application/pdf' }), 'nuvora-redacted.pdf');
    return result.data.receipt;
  }
};
export const similarityApi = {
  register: (id, text) => request('/api/v1/similarity/' + id, { method: 'POST', body: { text } }),
  check: text => request('/api/v1/similarity/check', { method: 'POST', body: { text } }),
  remove: id => request('/api/v1/similarity/' + id, { method: 'DELETE' }),
  alerts: () => request('/api/v1/similarity/alerts'),
  review: id => request('/api/v1/similarity/alerts/' + id, { method: 'PATCH', body: {} })
};
