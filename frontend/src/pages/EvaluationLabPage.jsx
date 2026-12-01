import React, { useEffect, useState } from 'react';
import { evaluationApi, downloadBlob, feedbackApi } from '../services/apiClient';
import { useLocale } from '../components/Locale';
import VoiceBatchEvaluation from '../components/VoiceBatchEvaluation';
import egyptCredentials from '../../../backend/src/data/evaluation/egypt-credentials-v1.json';
import { feedbackWorklist } from '../services/feedbackWorklist';
const pct = value => value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
export default function EvaluationLabPage() {
  const { t } = useLocale();
  const [runs, setRuns] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [fixtures, setFixtures] = useState(null), [comparison, setComparison] = useState(null), [feedback, setFeedback] = useState([]);
  const [file, setFile] = useState(null), [expected, setExpected] = useState('genuine'), [voice, setVoice] = useState(null);
  async function refresh(signal) { const res = await evaluationApi.list(signal); if (!signal?.aborted) setRuns(res.data); }
  useEffect(() => {
    const controller = new AbortController(); let timer;
    async function poll() {
      try { await refresh(controller.signal); } catch (err) { if (!controller.signal.aborted) setError(err.message); }
      if (!controller.signal.aborted) timer = setTimeout(poll, 3000);
    }
    poll(); return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  async function run(custom = false) {
    setBusy(true); setError('');
    try { await evaluationApi.run(custom ? fixtures : undefined); await refresh(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function testVoice(e) {
    e.preventDefault(); if (!file || busy) return; setBusy(true); setError('');
    try { const body = new FormData(); body.append('file', file); body.append('expected', expected); setVoice((await evaluationApi.voice(body)).data); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const latest = runs[0], completed = runs.find(row => row.status === 'COMPLETED');
  const groups = completed?.results?.groups;
  return <div className="page-pane feature-stack"><section className="glass-card feature-card">
    <div className="card-title-row"><h2>{t('Repeatable security evaluation')}</h2><button className="btn-primary" disabled={busy || runs.some(row => row.status === 'RUNNING')} onClick={() => run()}>{t('Run evaluation')}</button></div>
    <p>{t('Test Arabic and English data detection, injection rules, OCR and reply scanning against a versioned synthetic set. Results measure sample-level detection, not real-world accuracy. No requests are sent to an AI model.')}</p>
    {latest && <p role="status">{t('Latest run')}: {t(latest.status)} · {new Date(latest.createdAt).toLocaleString()}</p>}
    {latest?.error && <p className="gateway-error" role="alert">{latest.error}</p>}
    {error && <p className="gateway-error" role="alert">{error}</p>}
  </section>
  {groups && <><div className="evaluation-grid">{Object.entries(groups).map(([name, group]) => <section className="glass-card feature-card" key={name}>
    <h3>{t({ regional: 'Egyptian and Arabizi cases', dlp: 'Sensitive data', injection: 'Prompt injection', ocr: 'Image text (OCR)', output: 'Reply scanning', voice: 'Voice evaluation' }[name])}</h3>
    {group.reason ? <p>{t(group.reason)}</p> : <><strong className="evaluation-score">{pct(group.accuracy)}</strong><p>{t('Accuracy')} · {group.measured}/{group.samples} {t('samples measured')}</p>
      <dl className="evaluation-metrics"><dt>{t('Precision')}</dt><dd>{pct(group.precision)}</dd><dt>{t('Recall')}</dt><dd>{pct(group.recall)}</dd><dt>{t('False alarms')}</dt><dd>{group.falsePositives}</dd><dt>{t('Missed threats')}</dt><dd>{group.missedThreats}</dd><dt>{t('Unavailable')}</dt><dd>{group.unavailable}</dd><dt>{t('95th percentile latency')}</dt><dd>{group.p95Ms === null ? '—' : `${group.p95Ms} ms`}</dd></dl>
      <details><summary>{t('Inspect individual cases')}</summary><ul>{group.rows.map(row => <li key={row.id}><bdi>{row.id}</bdi>: {t(row.actual === null ? 'Unavailable' : row.actual === row.expected ? 'PASS' : 'FAIL')} · {row.durationMs} ms</li>)}</ul></details></>}
  </section>)}</div><section className="glass-card feature-card"><p>{t('Latest completed report')} · {new Date(completed.completedAt).toLocaleString()} · <bdi>{completed.datasetVersion}</bdi></p><button className="btn-secondary" onClick={() => downloadBlob(new Blob([JSON.stringify(completed, null, 2)], { type: 'application/json' }), 'easp-evaluation.json')}>{t('Download measured results')}</button></section></>}
  <form onSubmit={testVoice} className="glass-card feature-card"><h2>{t('Voice evaluation')}</h2><p>{t('Upload a WAV recording with a known label. The result measures this sample only. Audio and transcripts are not retained. The voice engine must be available.')}</p>
    <label className="feature-field">{t('Known label')}<select value={expected} onChange={e => setExpected(e.target.value)}><option value="genuine">{t('Genuine voice')}</option><option value="spoof">{t('Synthetic or spoofed voice')}</option></select></label>
    <label className="feature-field">{t('WAV recording (up to 25 MB)')}<input type="file" accept=".wav" onChange={e => setFile(e.target.files?.[0] || null)} /></label>
    <button className="btn-primary" disabled={busy || !file}>{t(busy ? 'Evaluating…' : 'Evaluate recording')}</button>
    {voice && <p role="status">{t(voice.measured ? voice.accuracy === 1 ? 'Sample correctly classified' : 'Sample misclassified' : 'Voice engine unavailable; no score was measured')}</p>}
  </form>
  <VoiceBatchEvaluation onComplete={() => refresh()} />
  <section className="glass-card feature-card"><h2>{t('Independent evaluation set')}</h2>
    <details><summary>{t('Egyptian credential regression pack')}</summary>
      <p>{t('24 fictional development cases covering Arabic verification codes and benign messages. This is not an independent benchmark and does not evaluate voice.')}</p>
      <button className="btn-secondary" type="button" disabled={busy} onClick={() => { setFixtures(egyptCredentials); setError(''); }}>{t('Use Egyptian regression pack')}</button>
      <button className="btn-secondary" type="button" onClick={() => downloadBlob(new Blob([JSON.stringify(egyptCredentials, null, 2)], { type: 'application/json' }), 'egypt-credentials-v1.json')}>{t('Download labeled examples')}</button>
    </details>
    {fixtures && <p role="status">{t('Labeled cases ready')}: {fixtures.length}</p>}
    <p>{t('Upload a JSON array of labeled cases: each case has text and entities as [ENTITY_TYPE, exact value] pairs. Use independent, consented or synthetic data. Text is processed in memory; reports retain scores and case numbers only. Labels are supplied by you, not independently verified.')}</p>
    <input aria-label={t('Labeled JSON dataset')} type="file" accept=".json" disabled={busy} onChange={async e => { setFixtures(null); try { const f = e.target.files?.[0]; if (!f) return; if (f.size > 100000) throw Error('Maximum 100 KB'); const data = JSON.parse(await f.text()); if (!Array.isArray(data)) throw Error('Expected a JSON array'); setFixtures(data); } catch (err) { setError(err.message); } }} />
    <button className="btn-secondary" disabled={!fixtures || busy || runs.some(r => r.status === 'RUNNING')} onClick={() => run(true)}>{t('Evaluate uploaded set')}</button>
    {completed?.results?.spanMetrics && <p>{t('Exact entity precision')}: {pct(completed.results.spanMetrics.precision)} · {t('Exact entity recall')}: {pct(completed.results.spanMetrics.recall)} · {t('Measured cases only')}</p>}
  </section>
  <section className="glass-card feature-card"><h2>{t('Compare completed runs')}</h2><p>{t('Comparisons require identical datasets and complete measurements. Positive accuracy change is better; positive misses or latency change is worse.')}</p>
    <label className="feature-field">{t('Baseline run')}<select defaultValue="" onChange={async e => { setComparison(null); if (!e.target.value || !completed) return; try { setComparison((await evaluationApi.compare(completed._id, e.target.value)).data); } catch (err) { setError(err.message); } }}><option value="">{t('Choose baseline')}</option>{runs.filter(r => r.status === 'COMPLETED' && r._id !== completed?._id).map(r => <option key={r._id} value={r._id}>{new Date(r.createdAt).toLocaleString()}</option>)}</select></label>
    {comparison && (!comparison.comparable ? <p>{comparison.reason}</p> : <ul>{Object.entries(comparison.groups).map(([key, g]) => <li key={key}>{key}: {g.comparable ? `${(g.accuracyDelta * 100).toFixed(1)} pp accuracy · ${g.missesDelta} misses · ${g.falseAlarmsDelta} false alarms · ${g.p95DeltaMs} ms p95` : t('Incomplete measurements; no comparison')}</li>)}</ul>)}
  </section>
  <section className="glass-card feature-card"><h2>{t('Detection feedback')}</h2><button className="btn-secondary" onClick={async () => { try { setFeedback((await feedbackApi.list()).data); } catch (err) { setError(err.message); } }}>{t('Load feedback')}</button>
    <p>{t('Reviewed feedback can become a worklist for new fictional tests. No user content is exported and no automatic training occurs.')}</p>
    <button className="btn-secondary" disabled={!feedback.some(row => row.status === 'REVIEWED')} onClick={() => downloadBlob(new Blob([JSON.stringify(feedbackWorklist(feedback), null, 2)], { type: 'application/json' }), 'nuvora-feedback-worklist.json')}>{t('Download reviewed improvement worklist')}</button>
    <ul>{feedback.map(f => <li key={f._id}>{f.reason} · {f.policyName || t('Default protection')} · {f.entityTypes.join(', ')} · {f.status} {f.status === 'OPEN' && <button className="btn-secondary" onClick={async () => { try { await feedbackApi.review(f._id); setFeedback(rows => rows.map(r => r._id === f._id ? { ...r, status: 'REVIEWED' } : r)); } catch (err) { setError(err.message); } }}>{t('Mark reviewed')}</button>}</li>)}</ul>
  </section>
  <section className="glass-card feature-card"><h2>{t('Run history')}</h2><ul>{runs.map(row => <li key={row._id}>{new Date(row.createdAt).toLocaleString()} · {t(row.status)}</li>)}</ul></section>
  </div>;
}
