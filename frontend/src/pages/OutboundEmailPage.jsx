import React, { useState } from 'react';
import { outboundEmailApi } from '../services/apiClient';
import { useLocale } from '../components/Locale';

// Outbound email DLP. The sender pastes the message they are about to send; this page shows what the
// gateway found and what it decided. The platform never reads a mailbox and never sends the message.
export default function OutboundEmailPage() {
  const { t } = useLocale();
  const [form, setForm] = useState({ to: '', cc: '', subject: '', body: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const field = key => event => setForm({ ...form, [key]: event.target.value });

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError(''); setResult(null);
    try {
      const payload = { to: form.to, subject: form.subject, body: form.body };
      if (form.cc.trim()) payload.cc = form.cc;
      setResult((await outboundEmailApi.submit(payload)).data);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <div className="page-pane feature-stack">
    <section className="glass-card feature-card">
      <h2>{t('Check a message before you send it')}</h2>
      <p className="gateway-notice">
        <strong>{t('Controlled local gateway, not interception.')}</strong>{' '}
        {t('No mailbox is connected, nothing is read from Outlook or Gmail, and the platform does not send the message. You paste it here, this page inspects it, and you decide what to do with the answer.')}
      </p>
      <form onSubmit={submit} className="feature-stack">
        <label className="feature-field">{t('To')}
          <input type="text" value={form.to} onChange={field('to')} placeholder="name@example.com" autoComplete="off" required />
        </label>
        <label className="feature-field">{t('Cc (optional)')}
          <input type="text" value={form.cc} onChange={field('cc')} placeholder="name@example.com" autoComplete="off" />
        </label>
        <label className="feature-field">{t('Subject')}
          <input type="text" value={form.subject} onChange={field('subject')} maxLength={200} required />
        </label>
        <label className="feature-field">{t('Message')}
          <textarea value={form.body} onChange={field('body')} rows={8} maxLength={20000} required />
        </label>
        <button className="btn-primary" type="submit" disabled={busy}>{busy ? t('Checking…') : t('Check this message')}</button>
      </form>
      {error && <p className="gateway-error" role="alert">{error}</p>}
    </section>

    {result && <ReceiptCard result={result} />}
  </div>;
}

// The decision card is a separate component so it can be shown on its own, including in a review.
export function ReceiptCard({ result }) {
  const { t } = useLocale();
  const decision = result?.decision || null;
  const tone = decision === 'BLOCK' ? 'pill-critical' : decision === 'ALLOW' ? 'pill-allow' : 'pill-warning';
  if (!result) return null;
  return <section className="glass-card feature-card" aria-live="polite">
      <div className="card-title-row">
        <h3>{t('Decision')}</h3>
        <span className={`pill-badge ${tone}`}>{t(decision)}</span>
      </div>
      <ul>{result.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
      {result.redactedBody && <div>
        <h4>{t('What can be shared')}</h4>
        <pre className="protected-text">{result.redactedBody}</pre>
      </div>}
      {decision === 'BLOCK' && <p>{t('Nothing is handed back for a blocked message. Remove the content and check it again.')}</p>}
      <dl className="receipt-list">
        <dt>{t('Receipt')}</dt><dd><code>{result.receipt.submissionId}</code></dd>
        <dt>{t('Mode')}</dt><dd>{result.receipt.mode} · {t('interception')}: {result.receipt.interception}</dd>
        <dt>{t('Recipients')}</dt><dd>{result.receipt.recipientDomains.join(', ')} ({result.receipt.recipientCount})</dd>
        <dt>{t('Values found')}</dt><dd>{result.receipt.entityCount}{result.receipt.entityTypes.length ? ` · ${result.receipt.entityTypes.join(', ')}` : ''}</dd>
        {result.receipt.confidentialSources.length > 0 && <><dt>{t('Registered sources')}</dt><dd>{result.receipt.confidentialSources.map(source => `${source.name}${source.coverage ? ` (${Math.round(source.coverage * 100)}%)` : ''}`).join(', ')}</dd></>}
        <dt>{t('Policy')}</dt><dd>{result.receipt.policyName || t('Baseline')}</dd>
        <dt>{t('Submitted')}</dt><dd>{new Date(result.receipt.submittedAt).toLocaleString()}</dd>
      </dl>
      <p className="gateway-notice">{result.receipt.statement}</p>
    </section>;
}

