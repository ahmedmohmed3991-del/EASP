import React, { useState } from 'react';
import { similarityApi } from '../services/apiClient';
import { useLocale } from './Locale';
export default function SimilarityLab({ rules, onChange }) {
  const { t } = useLocale();
  const [selected, setSelected] = useState(''), [text, setText] = useState(''), [result, setResult] = useState(null), [alerts, setAlerts] = useState([]), [error, setError] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  async function perform(fn) { setBusy(true); setError(''); setNotice(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  return <details className="decision-details"><summary>{t('Experimental confidential similarity')}</summary>
    <p>{t('Local multilingual similarity can flag paraphrases or translations for review. It never changes an allow/block decision. Scores are similarity values, not probabilities. Reference vectors are encrypted; original text is not stored.')}</p>
    <label className="feature-field">{t('Reference')}<select value={selected} onChange={e => setSelected(e.target.value)}><option value="">{t('Choose reference')}</option>{rules.map(r => <option key={r._id} value={r._id}>{r.name}{r.similarityRevision ? ' · similarity ready' : ''}</option>)}</select></label>
    <label className="feature-field">{t('Reference text or candidate to compare')}<textarea rows={4} maxLength={8000} value={text} onChange={e => { setText(e.target.value); setResult(null); }} disabled={busy} /></label>
    <div className="feature-actions"><button className="btn-secondary" disabled={busy || !selected || !text.trim()} onClick={() => perform(async () => { await similarityApi.register(selected, text); setText(''); await onChange(); setNotice('Similarity reference registered.'); })}>{t('Register matching reference text')}</button>
    <button className="btn-secondary" disabled={busy || !text.trim()} onClick={() => perform(async () => setResult((await similarityApi.check(text)).data))}>{t('Compare candidate')}</button>
    <button className="btn-secondary" disabled={busy || !selected} onClick={() => perform(async () => { await similarityApi.remove(selected); await onChange(); setNotice('Similarity removed; exact matching remains unchanged.'); })}>{t('Remove similarity vectors')}</button></div>
    {result && <p role="status">{t(result.available ? 'Advisory comparison complete' : 'Similarity unavailable or references need re-registration')} · {result.matches.map(m => `${rules.find(r => r._id === m.referenceId)?.name || m.referenceId}: ${m.score}`).join(', ') || t('No matches above the experimental threshold')}</p>}
    {notice && <p role="status">{t(notice)}</p>}{error && <p className="gateway-error" role="alert">{error}</p>}
    <h3>{t('Similarity review alerts')}</h3><button className="btn-secondary" disabled={busy} onClick={() => perform(async () => setAlerts((await similarityApi.alerts()).data))}>{t('Load alerts')}</button>
    <ul>{alerts.map(a => <li key={a._id}>{new Date(a.createdAt).toLocaleString()} · {a.status} · {a.matches.map(m => `${rules.find(r => r._id === m.referenceId)?.name || m.referenceId}: ${m.score}`).join(', ')} {a.status === 'OPEN' && <button className="btn-secondary" disabled={busy} onClick={() => perform(async () => { await similarityApi.review(a._id); setAlerts((await similarityApi.alerts()).data); })}>{t('Mark reviewed')}</button>}</li>)}</ul>
  </details>;
}
