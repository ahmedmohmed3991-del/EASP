import React, { useState } from 'react';
import { evaluationApi } from '../services/apiClient';
import { useLocale } from './Locale';
export default function VoiceBatchEvaluation({ onComplete }) {
  const { t } = useLocale();
  const [files, setFiles] = useState([]), [labels, setLabels] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function run(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const body = new FormData(); files.forEach(f => body.append('files', f)); body.append('labels', JSON.stringify(labels)); await evaluationApi.voiceBatch(body); await onComplete(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <form className="glass-card feature-card" onSubmit={run}><h2>{t('Evaluate a labeled voice batch')}</h2><p>{t('Choose up to ten WAV recordings, 5 MB each and 25 MB total. Supply the known label for every file. Reports retain measurements only; labels are not independently verified.')}</p>
    <input aria-label={t('Voice batch recordings')} disabled={busy} type="file" multiple accept=".wav" onChange={e => { const next = Array.from(e.target.files || []); setFiles([]); setLabels([]); if (next.length > 10 || next.some(f => f.size > 5 * 1024 * 1024) || next.reduce((s, f) => s + f.size, 0) > 25 * 1024 * 1024) { setError(t('Recording limits exceeded')); return; } setError(''); setFiles(next); setLabels(next.map(() => '')); }} />
    {files.map((f, i) => <label key={i} className="feature-field"><bdi>{f.name}</bdi><select required disabled={busy} value={labels[i]} onChange={e => setLabels(rows => rows.map((v, index) => index === i ? e.target.value : v))}><option value="">{t('Choose known label')}</option><option value="genuine">{t('Genuine voice')}</option><option value="spoof">{t('Synthetic or spoofed voice')}</option></select></label>)}
    <button className="btn-primary" disabled={busy || !files.length || labels.some(l => !l)}>{t(busy ? 'Evaluating…' : 'Evaluate batch')}</button>{busy && <p role="status">{t('Recordings are evaluated one at a time. Keep this page open.')}</p>}{error && <p className="gateway-error" role="alert">{error}</p>}
  </form>;
}
