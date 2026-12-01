(() => {
  if (window.__easpComposerGuard) return;
  window.__easpComposerGuard = true;
  const site = easpSite(location.href), adapter = EASP_WEBSITE_ADAPTERS[site];
  if (!adapter) return;
  let busy = false, allowed = null, host = null, generation = 0;
  const editor = () => document.querySelector(adapter.editor);
  const read = element => typeof element.value === 'string' ? element.value : element.innerText;
  function stop(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  function dismiss() { host?.remove(); host = null; }
  function show(title, detail, preview, confirm) {
    dismiss(); host = document.createElement('div'); host.id = 'easp-protection-dialog';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style'); style.textContent = ':host{position:fixed;inset:0;z-index:2147483647;background:#07101bd9;display:grid;place-items:center;font:16px/1.6 system-ui;color:#e7fff8}section{background:#122331;border:1px solid #6de0c5;border-radius:14px;padding:24px;max-width:640px;width:80%;max-height:80vh;overflow:auto}h2{margin-top:0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#08151f;padding:12px;max-height:220px;overflow:auto}button{font:inherit;padding:10px 16px;margin:10px 12px 0 0;border-radius:8px;border:0;background:#79e5ce;color:#10262a}button:last-child{background:#334753;color:white}';
    const box = document.createElement('section'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Nuvora submission protection');
    const heading = document.createElement('h2'); heading.textContent = title;
    const paragraph = document.createElement('p'); paragraph.textContent = detail;
    box.append(heading, paragraph);
    if (preview) { const pre = document.createElement('pre'); pre.textContent = preview; box.append(pre); }
    if (confirm) { const button = document.createElement('button'); button.textContent = confirm.label; button.addEventListener('click', confirm.run); box.append(button); }
    const cancel = document.createElement('button'); cancel.textContent = 'Cancel'; cancel.addEventListener('click', () => { generation++; busy = false; dismiss(); }); box.append(cancel);
    shadow.append(style, box); document.documentElement.append(host); cancel.focus();
  }
  async function inspect(element) {
    if (busy) return;
    busy = true; const original = read(element), ticket = ++generation;
    if (!original?.trim() || original.length > 20000) { show('Submission stopped', 'Enter between 1 and 20,000 characters. Nothing was submitted.'); busy = false; return; }
    show('Inspecting before submission', 'Nuvora is checking this text. The website submission remains stopped.');
    try {
      const response = await chrome.runtime.sendMessage({ type: 'EASP_INSPECT_WEBSITE', message: original });
      if (ticket !== generation) return;
      if (!response?.ok) throw Error('Inspection unavailable. Sign in to Nuvora and enable protection for this website.');
      const result = response.data;
      if (!['ALLOW', 'REDACT'].includes(result.action) || typeof result.protectedPrompt !== 'string') {
        show('Submission blocked', result.reason || 'Security protection stopped this content.'); busy = false; return;
      }
      show(result.action === 'REDACT' ? 'Sensitive data found' : 'Text inspected', result.reason, result.protectedPrompt, {
        label: result.action === 'REDACT' ? 'Replace and send' : 'Send inspected text',
        run: () => {
          if (ticket !== generation) return;
          const current = editor(), button = document.querySelector(adapter.send);
          if (current !== element || !current?.isConnected || read(current) !== original || !button || button.disabled) {
            show('Content changed or composer unavailable', 'Inspect the current text again. Nothing was submitted.'); busy = false; return;
          }
          if (typeof current.value === 'string') {
            const setter = Object.getOwnPropertyDescriptor(current.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set;
            setter.call(current, result.protectedPrompt);
          } else current.innerText = result.protectedPrompt;
          current.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: result.protectedPrompt }));
          dismiss();
          requestAnimationFrame(() => {
            if (ticket !== generation) return;
            if (editor() !== current || read(current) !== result.protectedPrompt || button.disabled || !button.isConnected) {
              show('Submission stopped', 'The website composer changed. Inspect again before sending.'); busy = false; return;
            }
            allowed = { element: current, text: result.protectedPrompt };
            try { button.click(); } finally { allowed = null; busy = false; }
          });
        }
      });
    } catch { if (ticket !== generation) return; show('Submission stopped', 'Nuvora inspection is unavailable. Nothing was submitted. Sign in or check your gateway connection.'); busy = false; }
  }
  function permitted() { return allowed && editor() === allowed.element && read(allowed.element) === allowed.text; }
  function guard(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || host?.contains(target)) return;
    const current = editor();
    const sending = event.type === 'click' ? !!target.closest(adapter.send) :
      event.type === 'submit' ? !!current && event.target.contains(current) :
      event.type === 'keydown' && event.key === 'Enter' && !event.shiftKey && !event.isComposing && !!current && (current === target || current.contains(target));
    if (!sending || permitted()) return;
    stop(event);
    if (!current) { show('Unsupported composer layout', 'Nuvora could not identify this composer. This submission was stopped. Use the protected side panel.'); return; }
    inspect(current);
  }
  for (const type of ['click', 'submit', 'keydown']) document.addEventListener(type, guard, true);
  // Attachment adapters are not implemented: stop these actions instead of releasing an uninspected file.
  function attachment(event) {
    const input = event.target instanceof HTMLInputElement && event.target.type === 'file' && event.target.files?.length;
    const transfer = event.dataTransfer?.files?.length || event.clipboardData?.files?.length;
    if (!input && !transfer) return;
    generation++; busy = false;
    stop(event); if (input) event.target.value = '';
    show('Attachment stopped', 'Inspect this file through Nuvora Document protection. Direct website attachments are not supported by this integration.');
  }
  for (const type of ['input', 'change', 'drop', 'paste']) document.addEventListener(type, attachment, true);
})();
