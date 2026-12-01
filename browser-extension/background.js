importScripts('destination-rules.js', 'website-adapters.js');
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  chrome.alarms.create('easp-destinations', { periodInMinutes: 5 });
});
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('easp-destinations', { periodInMinutes: 5 }));

async function syncDestinations() {
  const { destinationBlocking } = await chrome.storage.local.get('destinationBlocking');
  if (!destinationBlocking) return;
  if (!await chrome.permissions.contains({ permissions: ['declarativeNetRequestWithHostAccess'] })) return;
  const { easpSession } = await chrome.storage.session.get('easpSession');
  if (!easpSession?.token) return; // Keep last rules while logged out/offline; user can explicitly disable them.
  const response = await fetch(`${easpSession.origin}/api/v1/governance/browser`, { headers: { Authorization: `Bearer ${easpSession.token}` }, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) return;
  const policy = (await response.json()).data;
  const rules = compileDestinations(policy, easpSession.origin);
  // Background refresh never broadens host access; apply only to domains the user granted.
  for (const rule of rules) {
    if (!await chrome.permissions.contains({ origins: [`*://${rule.condition.requestDomains[0]}/*`, `*://*.${rule.condition.requestDomains[0]}/*`] })) return;
  }
  const old = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.filter(r => r.id >= 1000 && r.id < 1030).map(r => r.id), addRules: rules });
  await chrome.storage.local.set({ destinationPolicy: policy, destinationsSyncedAt: new Date().toISOString() });
}
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'easp-destinations') syncDestinations().catch(() => {}); });

async function configureWebsite(key, enabled) {
  const { easpSession: session } = await chrome.storage.session.get('easpSession');
  if (!session?.token || !['demo', 'chatgpt', 'claude', 'gemini'].includes(key)) throw Error('Sign in and select a supported website');
  const origin = key === 'demo' ? session.origin : ({ chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', gemini: 'https://gemini.google.com' })[key];
  if (key === 'demo' && !['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) throw Error('The demo uses a local gateway');
  const u = new URL(origin), match = u.protocol + '//' + u.hostname + (key === 'demo' ? '/website-dlp-demo.html' : '/*');
  if (enabled && !await chrome.permissions.contains({ origins: [u.protocol + '//' + u.hostname + '/*'] })) throw Error('Website access was not granted');
  const id = 'easp-site-' + key;
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
  const { protectedSites = {} } = await chrome.storage.local.get('protectedSites');
  if (enabled) {
    await chrome.scripting.registerContentScripts([{ id, matches: [match], js: ['website-adapters.js', 'website-protection.js'], runAt: 'document_start', persistAcrossSessions: true }]);
    protectedSites[key] = origin;
  } else delete protectedSites[key];
  await chrome.storage.local.set({ protectedSites });
  return { key, enabled, origin };
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.type === 'EASP_CONFIGURE_WEBSITE') {
    if (sender.tab || !sender.url?.startsWith('chrome-extension://' + chrome.runtime.id + '/')) { respond({ ok: false }); return; }
    configureWebsite(message.key, message.enabled === true).then(data => respond({ ok: true, data })).catch(() => respond({ ok: false, error: 'Website setup failed. Sign in and grant the selected site permission.' }));
    return true;
  }
  if (message?.type !== 'EASP_INSPECT_WEBSITE') return;
  (async () => {
    if (!sender.tab || sender.frameId !== 0 || typeof message.message !== 'string' || !message.message.trim() || message.message.length > 20000) throw Error('Invalid website inspection');
    const key = easpSite(sender.url), { protectedSites = {} } = await chrome.storage.local.get('protectedSites');
    if (!key || new URL(sender.url).origin !== protectedSites[key]) throw Error('Website protection not enabled');
    const { easpSession: session } = await chrome.storage.session.get('easpSession');
    if (!session?.token) throw Error('Sign in to EASP');
    const response = await fetch(session.origin + '/api/v1/gateway/browser/inspect', { method: 'POST', headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message.message }), redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw Error('Inspection unavailable');
    const { data } = await response.json();
    respond({ ok: true, data: { action: data.action, protectedPrompt: data.protectedPrompt, reason: data.reason, requestId: data.requestId } });
  })().catch(() => respond({ ok: false }));
  return true;
});
