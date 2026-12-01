import React, { useEffect, useRef, useState } from 'react';
import { gatewayApi, approvalApi, conversationApi, getCurrentUser } from '../services/apiClient';
import { useLocale } from '../components/Locale';
import Icon from '../components/Icon';
import ProtectionSummary from '../components/ProtectionSummary';
import DecisionDetails from '../components/DecisionDetails';
import VoiceComposer from '../components/VoiceComposer';
import ReplySpeech from '../components/ReplySpeech';
import FormattedReply from '../components/FormattedReply';
import { LoadingState, EmptyState } from '../components/PageFeedback';

export default function SecureChatPage({ onActivity, onOpenDocuments }) {
  const { t } = useLocale();
  const reviewOriginals = useRef(new Map());
  const [reviewBusy, setReviewBusy] = useState(false);
  const [connection, setConnection] = useState(null);
  const [message, setMessage] = useState('');
  const [entries, setEntries] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [copied, setCopied] = useState(null);
  const [answerStyle, setAnswerStyle] = useState('balanced');
  const [conversations, setConversations] = useState([]);
  const selectionKey = 'nuvora:selected-conversation:' + (getCurrentUser()?.id || getCurrentUser()?._id || getCurrentUser()?.email || 'anonymous');
  const [activeId, setActiveId] = useState(() => {
    try { const id = sessionStorage.getItem(selectionKey); return /^[a-f0-9]{24}$/i.test(id || '') ? id : null; } catch { return null; }
  });
  const [search, setSearch] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [historyRetry, setHistoryRetry] = useState(0);
  const [renaming, setRenaming] = useState(null);
  const [chatTitle, setChatTitle] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [retentionDays, setRetentionDays] = useState(30);
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const messageInput = useRef(null);
  const pendingRequest = useRef(null);
  useEffect(() => {
    const input = messageInput.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }, [message]);
  useEffect(() => { onActivity?.(busy || reviewBusy || voiceActive); }, [busy, reviewBusy, voiceActive, onActivity]);
  async function refreshChats(q = search) { const res = await conversationApi.list(q); if (mounted.current) setConversations(res.data); }
  useEffect(() => {
    const controller = new AbortController();
    setHistoryLoading(true); setHistoryError('');
    const timer = setTimeout(() => {
      conversationApi.list(search, controller.signal)
        .then(res => { if (!controller.signal.aborted) setConversations(res.data); })
        .catch(err => { if (!controller.signal.aborted) setHistoryError(err.message); })
        .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, historyRetry]);
  async function renameChat(event) {
    event.preventDefault();
    if (!chatTitle.trim() || renameBusy) return;
    setRenameBusy(true); setHistoryError('');
    try { await conversationApi.rename(renaming, chatTitle.trim()); setRenaming(null); await refreshChats(); }
    catch (err) { setHistoryError(err.message); }
    finally { setRenameBusy(false); }
  }
  function newChat() { setHistoryOpen(false); setRenaming(null); setActiveId(null); setEntries([]); setPreview(null); setMessage(''); setError(''); reviewOriginals.current.clear(); }
  async function openChat(id) {
    setBusy(true); setError('');
    try { const res = await conversationApi.get(id); if (mounted.current) { setHistoryOpen(false); setActiveId(id); setEntries(res.data.entries); setPreview(null); setMessage(''); reviewOriginals.current.clear(); } }
    catch (err) { if (mounted.current) setError(err.message); } finally { if (mounted.current) setBusy(false); }
  }
  async function deleteChat() {
    if (!activeId || !window.confirm(t('Delete this saved conversation permanently?'))) return;
    setBusy(true);
    try { await conversationApi.remove(activeId); newChat(); await refreshChats(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const conversationEnd = useRef(null);
  const mounted = useRef(false);
  useEffect(() => {
    try { if (activeId) sessionStorage.setItem(selectionKey, activeId); else sessionStorage.removeItem(selectionKey); } catch { /* Optional tab-local selection only. */ }
  }, [activeId, selectionKey]);
  useEffect(() => {
    mounted.current = true;
    if (activeId) openChat(activeId);
    let stopped = false;
    const controller = new AbortController();
    async function check() {
      try { const res = await gatewayApi.status(controller.signal); if (!stopped) setConnection(res.data); }
      catch (err) { if (!stopped) setConnection({ ready: false, message: err.message }); }
    }
    check();
    const timer = setInterval(check, 15000);
    return () => { mounted.current = false; stopped = true; controller.abort(); clearInterval(timer); };
  }, []);
  useEffect(() => { conversationEnd.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }, [entries, busy]);

  function edit(value) { setMessage(value); setPreview(null); setError(''); }
  async function checkDraft() {
    if (busy || voiceActive || !message.trim()) return;
    setBusy(true); setError(''); setPreview(null);
    try { const response = await gatewayApi.preview(message); if (mounted.current) setPreview(response.data); }
    catch (err) { if (mounted.current) setError(err.message); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function copyReply(entry) {
    try { await navigator.clipboard.writeText(entry.reply); setCopied(entry.requestId); }
    catch { setError(t('Copy unavailable. Select the reply text to copy it.')); }
  }

  async function send(event) {
    event.preventDefault();
    if (busy || voiceActive || !message.trim()) return;
    setBusy(true); setError('');
    try {
      const id = activeId || (await conversationApi.create(retentionDays)).data._id;
      if (mounted.current) setActiveId(id);
      const signature = JSON.stringify([id, message, answerStyle]);
      if (pendingRequest.current?.signature !== signature) pendingRequest.current = { signature, key: crypto.randomUUID() };
      const res = await conversationApi.send(id, message, answerStyle, pendingRequest.current.key);
      pendingRequest.current = null;
      if (!mounted.current) return;
      if (res.data.reviewEligible) reviewOriginals.current.set(res.data.requestId, message);
      // Keep only protected content in the conversation view; never persist it in localStorage.
      setEntries(previous => [...previous, res.data]);
      setMessage('');
      setPreview(null);
      await refreshChats();
    } catch (err) { if (mounted.current) setError(err.message); }
    finally { if (mounted.current) setBusy(false); }
  }

  async function requestReview(entry) {
    setReviewBusy(true); setError('');
    try {
      await approvalApi.create(reviewOriginals.current.get(entry.requestId));
      if (mounted.current) {
        reviewOriginals.current.delete(entry.requestId);
        setEntries(previous => previous.map(row => row.requestId === entry.requestId ? { ...row, reviewRequested: true } : row));
      }
    } catch (err) { if (mounted.current) setError(err.message); }
    finally { if (mounted.current) setReviewBusy(false); }
  }
  return <div className={`page-pane gateway-workspace conversational-workspace ${entries.length ? 'has-conversation' : 'is-welcome'} ${historyOpen ? 'history-open' : ''}`}>
    <div className="chat-workspace-toolbar">
      <button type="button" className="btn-secondary" aria-expanded={historyOpen} aria-controls="chat-history" onClick={() => setHistoryOpen(!historyOpen)}><Icon name="menu" />{t('Conversations')}</button>
      <div className={`chat-connection ${connection?.ready ? 'connected' : ''}`} role="status"><Icon name="shield" /><span>{connection === null ? t('Checking connection') : connection.ready ? t('Model connected') : t('Model unavailable')}</span></div>
      <button className="btn-secondary chat-new" disabled={busy || reviewBusy || voiceActive} onClick={newChat}><Icon name="chat" />{t('New conversation')}</button>
    </div>
    {connection && !connection.ready && <div className="gateway-notice" role="status">{connection.message}</div>}
    <aside id="chat-history" className="chat-history-panel" hidden={!historyOpen} aria-label={t('Conversations')}>
      <div className="card-title-row"><h2>{t('Conversations')}</h2><button className="btn-secondary" onClick={() => setHistoryOpen(false)}>{t('Close')}</button></div>
      <label className="feature-field">{t('Search protected conversations')}<input type="search" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} placeholder={t('Search messages or names')} /></label>
      {historyLoading && <LoadingState />}
      {historyError && <div className="gateway-error" role="alert"><p>{t(historyError)}</p><button className="btn-secondary" onClick={() => setHistoryRetry(value => value + 1)}>{t('Try again')}</button></div>}
      {!historyLoading && !historyError && !conversations.length && <EmptyState title={search ? 'No matching conversations' : 'Your conversations will appear here'} description={search ? 'Try a different word or clear the search.' : 'Send your first message to start a saved conversation.'} />}
      <div className="chat-history-list" aria-busy={historyLoading}>{!historyLoading && !historyError && conversations.map(chat => <div className="chat-history-item" key={chat._id}>
        <button className="btn-secondary" aria-pressed={activeId === chat._id} disabled={busy || reviewBusy || voiceActive || renameBusy} onClick={() => openChat(chat._id)}><strong dir="auto">{t(chat.title)}</strong><small>{chat.exchanges} {t('exchanges')} · {new Date(chat.updatedAt).toLocaleDateString()}</small></button>
        <button className="chat-rename-button" disabled={busy || renameBusy} aria-label={`${t('Rename')}: ${t(chat.title)}`} onClick={() => { setRenaming(chat._id); setChatTitle(chat.title); }}>{t('Rename')}</button>
        {renaming === chat._id && <form className="chat-rename-form" onSubmit={renameChat}><label>{t('Conversation name')}<input autoFocus value={chatTitle} maxLength={80} disabled={renameBusy} onChange={e => setChatTitle(e.target.value)} /></label><small>{t('Use a short name without sensitive information.')}</small><div className="feature-actions"><button className="btn-primary" disabled={renameBusy || !chatTitle.trim()}>{t(renameBusy ? 'Saving…' : 'Save')}</button><button type="button" className="btn-secondary" disabled={renameBusy} onClick={() => setRenaming(null)}>{t('Cancel')}</button></div></form>}
      </div>)}</div>
      <details className="ai-history"><summary>{t('Privacy settings')}</summary><label className="feature-field">{t('Keep new conversations for')}<select value={retentionDays} onChange={e => setRetentionDays(Number(e.target.value))}>{[1, 7, 30, 90].map(days => <option key={days} value={days}>{days} {t('days')}</option>)}</select></label><p className="gateway-footnote">{t('Protected messages are encrypted on the server and visible only to you. Expiry is fixed when the conversation starts. Recent context is checked again before every reply.')}</p></details>
    </aside>
    <div className="gateway-layout">
      <section className="gateway-chat" aria-label={t("Protected AI chat")}>
        {activeId && <div className="chat-conversation-actions"><h2 className="card-title">{t('Nuvora AI')}</h2><button className="btn-secondary" disabled={busy || reviewBusy || voiceActive} onClick={deleteChat}>{t('Delete conversation')}</button></div>}
          {!entries.length && <div className="gateway-empty"><div className="chat-welcome-heading"><div className="chat-welcome-icon" aria-hidden="true"><span>N<span className="chat-brand-dot" /></span></div><h3>{t("What can I help you with?")}</h3><p>{t("Ask for a summary, draft or explanation. Personal data is replaced with placeholders. Credentials stop delivery.")}</p></div><div className="task-starters chat-welcome-starters">{[
            ['Summarize notes', 'Summarize the following notes into clear bullet points:\n\n'],
            ['Draft an email', 'Draft a professional email using these details:\n\n'],
            ['Explain a topic', 'Explain this topic clearly with a practical example:\n\n']
          ].map(([label, prompt]) => <button className="btn-secondary" key={label} disabled={busy || voiceActive} onClick={() => { edit(t(prompt)); document.getElementById('secure-message')?.focus(); }}>{t(label)}</button>)}</div>
          <details className="ai-security-tasks"><summary>{t('Cybersecurity tasks')}</summary><div className="task-starters">{[
            ['Check a suspicious message', 'Review this message for phishing or social engineering. Separate evidence from uncertainty and suggest safe verification steps. Do not open links:\n\n'],
            ['Review code security', 'Review this code for security issues. Explain the evidence, possible impact, a safer fix and how to verify it. Do not invent test results:\n\n'],
            ['Plan incident response', 'Help me triage this security incident. Prioritize containment, evidence preservation, recovery and follow-up. Ask for missing context:\n\n'],
            ['Protect sensitive data', 'Help me identify sensitive data categories and propose a safe sharing plan. Do not reconstruct redacted values:\n\n']
          ].map(([label, prompt]) => <button className="btn-secondary" key={label} disabled={busy || voiceActive} onClick={() => { edit(t(prompt)); document.getElementById('secure-message')?.focus(); }}>{t(label)}</button>)}</div></details></div>}
        <div className="gateway-messages" aria-live="polite" aria-relevant="additions">
          {entries.map(entry => <article className="gateway-exchange" key={entry.requestId}>
            {entry.protectedPrompt && <div className="gateway-message user-message"><span className="metric-label">{t('You')}</span><p dir="auto">{entry.protectedPrompt}</p></div>}
            <div className="chat-assistant-heading"><span className="chat-avatar"><Icon name="chat" /></span><strong>{t('Nuvora AI')}</strong><span className={`gateway-action action-${entry.action.toLowerCase()}`}>{t(entry.action)}</span></div>
            <div className="gateway-message assistant-message"><span className="metric-label">{entry.reply ? t("AI reply") : t("Delivery stopped")}</span><FormattedReply text={entry.reply || entry.reason} /></div>
            <details className="chat-protection-details" open={!entry.reply}><summary><Icon name="shield" />{t('Request protection details')}</summary><p>{t(entry.reason)}</p><ProtectionSummary result={entry} /><DecisionDetails result={entry} /></details>
            {entry.reply && <button className="btn-secondary" onClick={() => copyReply(entry)}>{t(copied === entry.requestId ? 'Copied' : 'Copy reply')}</button>}
            {entry.reply && <ReplySpeech text={entry.reply} disabled={busy || voiceActive} />}
            <small>Request {entry.requestId.slice(0, 8)}{entry.durationMs ? ` · ${(entry.durationMs / 1000).toFixed(1)}s` : ''}</small>
            {entry.outputProtection && <p className="gateway-footnote">{t('Reply inspected')} · {t(entry.outputProtection.action)} · {entry.outputProtection.entityCount} {t('sensitive fields replaced')}</p>}
            {entry.injection?.blocked && <p className="gateway-footnote">{t('Prompt injection signals')}: <bdi>{entry.injection.findings.join(', ')}</bdi></p>}
            {entry.reviewEligible && <div className="feature-actions"><button className="btn-secondary" disabled={reviewBusy || entry.reviewRequested} onClick={() => requestReview(entry)}>{t(entry.reviewRequested ? t("Review requested — see Submission reviews") : t("Request analyst review"))}</button><small>{t('Requesting review stores this submission encrypted for up to 24 hours. Reviewers see a redacted preview.')}</small></div>}
          </article>)}
          {busy && <div className="chat-thinking" role="status"><Icon name="chat" /><span className="chat-thinking-dots" aria-hidden="true"><i /><i /><i /></span><span>{t("Inspecting your request and waiting for the protected reply…")}</span></div>}
          <div ref={conversationEnd} />
        </div>
        <form onSubmit={send} className="gateway-composer">
          <div className="chat-input-row">
            <label className="visually-hidden" htmlFor="secure-message">{t("Message to AI")}</label>
            <textarea ref={messageInput} id="secure-message" rows={1} maxLength={8000} value={message} onChange={event => edit(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) send(event); }} disabled={busy || voiceActive} placeholder={t("Message Nuvora AI…")} dir="auto" aria-describedby="chat-input-hint" />
          </div>
          <div className="chat-composer-controls">
            <div className="chat-input-tools">
              <button type="button" className="btn-secondary chat-icon-button" aria-label={t('Work with a document')} title={t('Work with a document')} disabled={busy || reviewBusy || voiceActive} onClick={onOpenDocuments}><Icon name="attachment" /></button>
              <button type="button" className="btn-secondary chat-icon-button" aria-label={t('Use voice input')} title={t('Use voice input')} aria-expanded={voiceOpen} aria-controls="chat-voice-panel" disabled={busy || voiceActive} onClick={() => setVoiceOpen(!voiceOpen)}><Icon name="microphone" /></button>
              <div className="response-style"><label className="visually-hidden" htmlFor="answer-style">{t('Response style')}</label><select id="answer-style" disabled={busy} value={answerStyle} onChange={event => setAnswerStyle(event.target.value)}>{['balanced', 'brief', 'detailed'].map(style => <option value={style} key={style}>{t(style)}</option>)}</select></div>
            </div>
            <div className="chat-send-tools">
              <button type="button" className="btn-secondary chat-check" aria-label={t('Check before sending')} disabled={busy || voiceActive || !message.trim()} onClick={checkDraft} title={t('Check before sending')}><Icon name="shield" /><span>{t('Check before sending')}</span></button>
              <button className="btn-primary chat-send" disabled={busy || voiceActive || !message.trim()}><Icon name="arrow" /><span>{busy ? t("Protecting request…") : t("Send securely")}</span></button>
            </div>
          </div>
          <div id="chat-voice-panel" hidden={!voiceOpen}><VoiceComposer key={activeId || 'new'} disabled={busy || !!message.trim()} onActivity={setVoiceActive} onTranscript={text => { edit(text); messageInput.current?.focus(); }} /></div>
          <div className="chat-input-hint" id="chat-input-hint"><small>{message.length.toLocaleString()} / 8,000 · {t('Ctrl + Enter to send')}</small></div>
          {preview && <section className="draft-preview" aria-live="polite"><div className="card-title-row"><strong>{t('Draft inspection')}</strong><span className={`gateway-action action-${preview.action.toLowerCase()}`}>{preview.action}</span></div><p>{preview.reason}</p><ProtectionSummary result={preview} />{preview.protectedPrompt && <pre className="document-preview" dir="auto">{preview.protectedPrompt}</pre>}<small>{t('Preview only. Sending runs a fresh inspection under the current policies.')}</small></section>}
          {error && <p className="gateway-error" role="alert">{t(error)}</p>}
        </form>
        <div className="chat-privacy-note"><span><Icon name="lock" />{t('Protected AI workspace')}</span><small>{t('AI replies may be inaccurate.')}</small></div>
      </section>
      <aside className="gateway-explainer"><span className="eyebrow">{t("EVERY REQUEST")}</span><details><summary>{t("Protection along the way")}</summary>
        <ol><li><strong>{t("Inspect")}</strong><p>{t("Detect sensitive data and threat signals.")}</p></li><li><strong>{t("Decide")}</strong><p>{t("Block credentials or unsafe requests. Replace personal data.")}</p></li><li><strong>{t("Deliver")}</strong><p>{t("Send the protected request to the configured model.")}</p></li><li><strong>{t("Check the reply")}</strong><p>{t("Withhold unsafe output or replace sensitive data before display.")}</p></li></ol>
        <p className="gateway-footnote">{t("Security analysts see event metadata, never your message or the original matched values. Automated detection has limits.")}</p>
        </details>
      </aside>
    </div>
  </div>;
}
