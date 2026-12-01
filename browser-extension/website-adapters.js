// Explicit, narrow integrations. Website layouts can change; never claim universal interception.
const EASP_WEBSITE_ADAPTERS = {
  demo: { editor: '#easp-demo-prompt', send: '#easp-demo-send' },
  chatgpt: { editor: '#prompt-textarea', send: '[data-testid="send-button"]' },
  claude: { editor: '.ProseMirror[contenteditable="true"]', send: 'button[aria-label="Send message" i], button[aria-label="Send Message" i]' },
  gemini: { editor: 'rich-textarea [contenteditable="true"]', send: 'button[aria-label="Send message" i]' }
};
function easpSite(url) {
  const u = new URL(url);
  if (['localhost', '127.0.0.1'].includes(u.hostname) && u.pathname === '/website-dlp-demo.html') return 'demo';
  if (u.protocol !== 'https:') return null;
  return ({ 'chatgpt.com': 'chatgpt', 'claude.ai': 'claude', 'gemini.google.com': 'gemini' })[u.hostname] || null;
}
if (typeof module !== 'undefined') module.exports = { easpSite, adapters: EASP_WEBSITE_ADAPTERS };
