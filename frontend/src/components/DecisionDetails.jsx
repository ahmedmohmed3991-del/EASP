import React, { useState } from 'react';
import { feedbackApi } from '../services/apiClient';
import { useLocale } from './Locale';
export default function DecisionDetails({ result }) {
  const { t } = useLocale();
  const [status, setStatus] = useState(''), [busy, setBusy] = useState(false);
  const blocked = ['BLOCK', 'ESCALATE'].includes(result.action);
  const advice = result.injection?.blocked ? 'Remove instructions that override security rules. Ask directly for the task you need.'
    : blocked ? 'Remove sensitive details and use placeholders such as [CUSTOMER] or [REFERENCE]. Check the revised draft before sending.'
    : 'Use placeholders for personal details. Keep only information needed for the task.';
  async function report(reason) {
    setBusy(true);
    try { await feedbackApi.create(result.requestId, reason); setStatus('Report submitted. An analyst can review the detection metadata.'); }
    catch (err) { setStatus(err.message); } finally { setBusy(false); }
  }
  return <details className="decision-details"><summary>{t('Why this decision?')}</summary>
    <p><strong>{t('Matched rule')}: </strong>{result.policyName || t(blocked ? 'Mandatory safety checks' : 'Default protection')}</p>
    <p>{t(result.reason)}</p><p>{t(advice)}</p>
    {result.similarity?.matches?.length > 0 && <p>{t('Experimental similarity flagged this request for administrator review. It did not change the security decision.')}</p>}
    {result.similarity?.available === false && <p>{t('Experimental similarity was unavailable. Mandatory detection checks still apply.')}</p>}
    <p className="gateway-footnote">{t('Feedback contains request metadata only. It does not change the decision or weaken protection.')}</p>
    <div className="feature-actions"><button className="btn-secondary" disabled={busy || status.startsWith('Report submitted')} onClick={() => report('FALSE_ALARM')}>{t('Report false alarm')}</button>
    <button className="btn-secondary" disabled={busy || status.startsWith('Report submitted')} onClick={() => report('MISSED_DATA')}>{t('Report missed data')}</button></div>
    {status && <p role="status">{t(status)}</p>}
  </details>;
}
