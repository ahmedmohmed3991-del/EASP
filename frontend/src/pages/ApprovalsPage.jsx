import React, { useEffect, useState } from 'react';
import { approvalApi } from '../services/apiClient';
import { EmptyState, LoadingState } from '../components/PageFeedback';
import FormattedReply from '../components/FormattedReply';
import { useLocale } from '../components/Locale';
export default function ApprovalsPage({ currentUser }) {
  const { t } = useLocale();
  const [rows, setRows] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [reply, setReply] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [minutes, setMinutes] = useState(15);
  const reviewer = ['Analyst', 'Administrator'].includes(currentUser.role);
  async function refresh(signal) { const result = await approvalApi.list(signal); if (!signal?.aborted) { setRows(result.data); setLoaded(true); setError(''); } }
  useEffect(() => {
    const controller = new AbortController(); let timer;
    async function poll() {
      try { await refresh(controller.signal); } catch (err) { if (!controller.signal.aborted) setError(err.message); }
      if (!controller.signal.aborted) timer = setTimeout(poll, 5000);
    }
    poll(); return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  async function act(row, decision) {
    setBusy(true); setError('');
    try {
      if (decision) await approvalApi.review(row.id, decision, Number(minutes));
      else setReply((await approvalApi.use(row.id)).data);
      await refresh();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <div className="page-pane feature-stack">
    <section className="glass-card feature-card"><h2>{t('Submission reviews')}</h2><p>{t('Exceptions apply to one exact submission, one model and the current policy set. Every delivery is inspected again. Credentials, confidential references and injection signals cannot be approved.')}</p>
      {reviewer && <label className="feature-field">{t('Approval validity (minutes)')}<input type="number" min="1" max="60" value={minutes} onChange={e => setMinutes(e.target.value)} /></label>}
      <button className="btn-secondary" disabled={busy} onClick={() => refresh().catch(err => setError(err.message))}>{t('Refresh')}</button>
      {error && <p className="gateway-error" role="alert">{error}</p>}
    </section>
    {!loaded && !error && <LoadingState />}
    {loaded && !error && !rows.length && <EmptyState title="No review requests" description="No review requests yet. Request review from a policy-blocked chat submission." />}
    {rows.map(row => <article className="glass-card feature-card" key={row.id}>
      <div className="card-title-row"><h3>{row.policyName}</h3><span className="pill-badge">{t(row.status)}</span></div>
      <p>{row.username} · <bdi>{row.model}</bdi> · {t(row.destination)}</p>
      {row.protectedPreview && <details><summary>{t('Protected submission preview')}</summary><pre className="protected-preview" dir="auto">{row.protectedPreview}</pre></details>}
      <p>{t('Expires')}: {new Date(row.validUntil || row.expiresAt).toLocaleString()}</p>
      {row.reviewer && <p>{t('Reviewed by')}: {row.reviewer}</p>}
      <div className="feature-actions">
        {reviewer && row.status === 'PENDING' && <><button className="btn-primary" disabled={busy} onClick={() => act(row, 'APPROVED')}>{t('Approve once')}</button><button className="btn-secondary" disabled={busy} onClick={() => act(row, 'REJECTED')}>{t('Reject')}</button></>}
        {String(currentUser._id || currentUser.id) === String(row.userId) && row.status === 'APPROVED' && <button className="btn-primary" disabled={busy || new Date(row.validUntil) <= new Date()} onClick={() => act(row)}>{t('Use approved submission')}</button>}
      </div>
    </article>)}
    {reply && <section className="glass-card feature-card" aria-live="polite"><h2>{t('Protected result')}</h2><FormattedReply text={reply.reply || reply.reason} /></section>}
  </div>;
}
