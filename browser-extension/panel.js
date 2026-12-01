const $ = id => document.getElementById(id);
let session = null, busy = false, scannedFile = null, protectedText = '', destinationPolicy = null;
let documentReceipt = null;

function gatewayAddress(value) {
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Enter only the gateway origin, without a path or credentials.');
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  const privateHost = /^10\.\d+\.\d+\.\d+$/.test(url.hostname) || /^192\.168\.\d+\.\d+$/.test(url.hostname) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (local || privateHost))) throw new Error('Use HTTPS or a local/private-network gateway.');
  return url.origin;
}

async function api(path, body, authenticated = true) {
  const headers = { Accept: 'application/json' };
  if (authenticated) headers.Authorization = `Bearer ${session.token}`;
  if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  const response = await fetch(`${session.origin}${path}`, { method: body ? 'POST' : 'GET', headers, body,
    credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(360000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && authenticated) await logout();
    throw new Error(data.error || 'Gateway request failed. Check the address and connection.');
  }
  return data.data;
}

function workspace() {
  $('login').hidden = !!session?.token; $('workspace').hidden = !session?.token;
  $('account').textContent = session?.email || '';
}
async function logout() {
  await chrome.storage.session.remove('easpSession'); session = null; scannedFile = null; protectedText = '';
  documentReceipt = null; $('receipt').hidden = true; $('connection-status').textContent = 'Signed out'; $('connection-detail').textContent = '';
  $('preview').textContent = ''; $('reply').textContent = ''; $('starter').value = '';
  $('message').value = ''; $('file').value = ''; $('result').hidden = true; $('document-send').disabled = true; workspace();
}
async function task(callback) {
  if (busy) return;
  busy = true; $('error').textContent = ''; $('status').textContent = 'Working through the protected gateway…';
  const buttons = [...document.querySelectorAll('button,input,textarea,select')];
  buttons.forEach(button => { button.dataset.wasDisabled = String(button.disabled); button.disabled = true; });
  try { await callback(); $('status').textContent = ''; }
  catch (error) { $('status').textContent = ''; $('error').textContent = error.message; }
  finally {
    busy = false; buttons.forEach(button => { button.disabled = button.dataset.wasDisabled === 'true'; });
    $('document-send').disabled = !scannedFile || scannedFile !== $('file').files[0];
  }
}
function show(result) {
  $('result').hidden = false; $('decision').textContent = result.action;
  $('reason').textContent = result.reason; $('request').textContent = `Request ${result.requestId} · ${result.forwarded ? 'AI delivery attempted' : 'Not sent to AI'}`;
  protectedText = result.protectedPrompt || '';
  $('preview').textContent = protectedText; $('reply').textContent = result.reply || '';
  $('preview-label').hidden = !protectedText; $('reply-label').hidden = !result.reply; $('download').hidden = !protectedText;
  $('copy-protected').hidden = !protectedText;
  $('protection-proof').textContent = `${result.inputEntityCount ?? result.inputEntities?.length ?? 0} sensitive fields detected · ${result.outputProtection?.inspected ? 'AI reply inspected before display' : 'No released AI reply'}${result.extractionMethod ? ' · ' + result.extractionMethod.toUpperCase() + ' extraction' : ''}`;
  documentReceipt = result.documentFormat ? {
    schema: 'document-inspection-receipt-v1', requestId: result.requestId, action: result.action,
    forwarded: result.forwarded === true, documentFormat: result.documentFormat,
    extractionMethod: result.extractionMethod, textCharacters: result.textCharacters,
    sensitiveFieldCount: result.inputEntityCount ?? result.inputEntities?.length ?? 0,
    entityTypes: [...new Set(result.entityTypes || (result.inputEntities || []).map(row => row.type))]
  } : null;
  $('receipt').hidden = !documentReceipt;
}

$('check-connection').addEventListener('click', () => task(async () => {
  const result = await api('/api/v1/gateway/status');
  $('connection-status').textContent = result.ready ? 'AI model connected' : 'AI model unavailable';
  $('connection-detail').textContent = `${result.model || ''} · ${result.destination === 'local' ? 'Local AI' : 'External AI'} · Checked ${new Date().toLocaleTimeString()}. Every send still requires DLP inspection.`;
}));
$('starter').addEventListener('change', () => { if ($('starter').value) { $('message').value = $('starter').value; $('result').hidden = true; protectedText = ''; documentReceipt = null; } });
$('message').addEventListener('input', () => { $('result').hidden = true; protectedText = ''; documentReceipt = null; });
$('check-draft').addEventListener('click', () => task(async () => {
  const message = $('message').value;
  if (!message.trim()) throw new Error('Enter a message or import selected text.');
  show(await api('/api/v1/gateway/browser/preview', { message }));
}));
$('clear-workspace').addEventListener('click', () => {
  if (busy) return;
  $('message').value = ''; $('file').value = ''; $('result').hidden = true;
  $('preview').textContent = ''; $('reply').textContent = ''; $('error').textContent = '';
  scannedFile = null; protectedText = ''; documentReceipt = null; $('document-send').disabled = true;
});
$('copy-protected').addEventListener('click', () => task(async () => {
  if (!protectedText) throw new Error('Inspect content before copying it.');
  await navigator.clipboard.writeText(protectedText);
}));
$('receipt').addEventListener('click', () => {
  if (!documentReceipt) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(documentReceipt, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'nuvora-scan-receipt.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('login').addEventListener('submit', event => {
  event.preventDefault();
  // Request host access directly from the user's click, before asynchronous work.
  let origin;
  try { origin = gatewayAddress($('gateway').value); } catch (error) { $('error').textContent = error.message; return; }
  const gatewayUrl = new URL(origin);
  const permission = chrome.permissions.request({ origins: [`${gatewayUrl.protocol}//${gatewayUrl.hostname}/*`] });
  task(async () => {
    if (!await permission) throw new Error('Gateway access permission was not granted.');
    session = { origin };
    let response;
    try { response = await fetch(`${origin}/api/v1/auth/login`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('email').value, password: $('password').value,
        ...($('otp').value ? { otp: $('otp').value } : {}) }),
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000) }); }
    finally { $('password').value = ''; $('otp').value = ''; }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.token) { session = null; throw new Error(data.error || 'Sign-in failed.'); }
    session = { origin, token: data.token, email: $('email').value };
    await chrome.storage.local.set({ gatewayOrigin: origin });
    await chrome.storage.session.set({ easpSession: session }); workspace();
  });
});
$('logout').addEventListener('click', () => task(logout));
$('send').addEventListener('click', () => task(async () => {
  const message = $('message').value;
  if (!message.trim()) throw new Error('Enter a message or import selected text.');
  show(await api('/api/v1/gateway/browser/chat', { message, answerStyle: $('answer-style').value || 'balanced' })); $('message').value = '';
}));
$('selection').addEventListener('click', () => task(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('Open a regular webpage and select some text.');
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id },
      func: () => { const text = window.getSelection()?.toString() || ''; return text.length <= 20000 ? text : null; } });
    if (result.result === null) throw new Error('Selection exceeds 20,000 characters.');
    if (!result.result?.trim()) throw new Error('Select text on the webpage first.');
    $('message').value = result.result;
    $('result').hidden = true; protectedText = ''; documentReceipt = null;
  } catch (error) { throw new Error(error.message || 'This browser page does not allow selected-text import.'); }
}));
$('file').addEventListener('change', () => { scannedFile = null; $('document-send').disabled = true; $('result').hidden = true; protectedText = ''; });
async function documentRequest(deliver) {
  const file = $('file').files[0];
  if (!file || file.size > 2 * 1024 * 1024) throw new Error('Choose one supported document up to 2 MB.');
  if (deliver && scannedFile !== file) throw new Error('Scan this document before sending it.');
  const body = new FormData(); body.append('file', file); if (deliver) body.append('instruction', $('instruction').value);
  const result = await api(`/api/v1/gateway/documents/${deliver ? 'chat' : 'scan'}`, body);
  scannedFile = ['ALLOW', 'REDACT'].includes(result.action) && result.protectedPrompt ? file : null;
  show(result);
}
$('scan').addEventListener('click', () => task(() => documentRequest(false)));
$('document-send').addEventListener('click', () => task(() => documentRequest(true)));
$('download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([protectedText], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'nuvora-protected-text.txt'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
async function initialize() {
  const stored = await chrome.storage.session.get('easpSession'); session = stored.easpSession || null;
  const settings = await chrome.storage.local.get('gatewayOrigin'); if (settings.gatewayOrigin) $('gateway').value = settings.gatewayOrigin;
  workspace();
  const destinationSettings = await chrome.storage.local.get(['destinationPolicy', 'destinationBlocking']);
  destinationPolicy = destinationSettings.destinationPolicy || null;
  $('destination-status').textContent = destinationSettings.destinationBlocking ? 'Destination blocking enabled. Last rules remain active while offline.' : 'Destination blocking is off.';
  $('approved-destinations').textContent = destinationPolicy ? `Approved: ${(destinationPolicy.approvedDomains || []).join(', ')}` : 'Sign in, then refresh your administrator policy.';
}
$('sync-destinations').addEventListener('click', () => task(async () => {
  if (!session?.token) throw new Error('Sign in to refresh browser policy.');
  destinationPolicy = await api('/api/v1/governance/browser');
  compileDestinations(destinationPolicy, session.origin);
  await chrome.storage.local.set({ destinationPolicy });
  $('approved-destinations').textContent = `Approved: ${destinationPolicy.approvedDomains.join(', ')} · Blocked: ${destinationPolicy.blockedDomains.join(', ') || 'None'}`;
  $('destination-status').textContent = 'Policy refreshed. Click Enable destination blocking to apply it to granted sites.';
}));
$('enable-destinations').addEventListener('click', () => {
  let rules;
  try {
    if (!session?.token || !destinationPolicy) throw new Error('Sign in and refresh the destination policy first.');
    rules = compileDestinations(destinationPolicy, session.origin);
    if (!destinationPolicy.enabled) throw new Error('Your administrator has not enabled destination blocking.');
  } catch (error) { $('error').textContent = error.message; return; }
  const permission = chrome.permissions.request({ permissions: ['declarativeNetRequestWithHostAccess'], origins: rules.flatMap(r => [`*://${r.condition.requestDomains[0]}/*`, `*://*.${r.condition.requestDomains[0]}/*`]) });
  task(async () => {
    if (!await permission) throw new Error('Destination access was not granted.');
    const old = await chrome.declarativeNetRequest.getDynamicRules();
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.filter(r => r.id >= 1000 && r.id < 1030).map(r => r.id), addRules: rules });
    await chrome.storage.local.set({ destinationBlocking: true, destinationPolicy });
    $('destination-status').textContent = `Blocking ${rules.length} listed domains and their subdomains. Content on other sites is not inspected.`;
  });
});
$('disable-destinations').addEventListener('click', () => task(async () => {
  if (await chrome.permissions.contains({ permissions: ['declarativeNetRequestWithHostAccess'] })) {
    const old = await chrome.declarativeNetRequest.getDynamicRules();
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.filter(r => r.id >= 1000 && r.id < 1030).map(r => r.id) });
  }
  await chrome.storage.local.set({ destinationBlocking: false }); $('destination-status').textContent = 'Destination blocking is off.';
}));
initialize().catch(() => { $('error').textContent = 'Unable to restore extension session. Reopen the panel.'; });
$('enable-website').addEventListener('click', () => {
  if (!session?.token) { $('error').textContent = 'Sign in before enabling website protection.'; return; }
  const key = $('website').value;
  const origin = key === 'demo' ? session.origin : ({ chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', gemini: 'https://gemini.google.com' })[key];
  const u = new URL(origin);
  const granted = chrome.permissions.request({ origins: [u.protocol + '//' + u.hostname + '/*'] });
  task(async () => {
    if (!await granted) throw Error('Website access was not granted.');
    const response = await chrome.runtime.sendMessage({ type: 'EASP_CONFIGURE_WEBSITE', key, enabled: true });
    if (!response?.ok) throw Error(response?.error || 'Website setup failed.');
    $('website-status').textContent = `Protection enabled for ${response.data.origin}. Reload that website tab. Supported submissions will be inspected before you confirm sending.`;
  });
});
$('disable-website').addEventListener('click', () => task(async () => {
  const response = await chrome.runtime.sendMessage({ type: 'EASP_CONFIGURE_WEBSITE', key: $('website').value, enabled: false });
  if (!response?.ok) throw Error(response?.error || 'Website setup failed.');
  $('website-status').textContent = 'Protection disabled for this website. Reload its open tabs to remove the existing guard.';
}));
