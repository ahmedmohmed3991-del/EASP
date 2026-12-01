import React, { useState } from 'react';
import { useLocale } from '../components/Locale';
import { gatewayApi } from '../services/apiClient';
import PdfRedaction from '../components/PdfRedaction';
import VoiceComposer from '../components/VoiceComposer';
import ReplySpeech from '../components/ReplySpeech';
import ProtectionSummary from '../components/ProtectionSummary';

const secret = 'Graduation demo only. Summarize these notes: password=Nuvora_SYNTHETIC_Only_2026!';
const steps = ['Block a secret', 'Redact a PDF', 'Talk to Nuvora', 'Resolve an incident'];
export default function DemoPage() {
  const { t } = useLocale();
  const [generation, setGeneration] = useState(0);
  return <div className="page-pane"><DemoSession key={generation} onReset={() => setGeneration(n => n + 1)} t={t} /></div>;
}
function DemoSession({ onReset, t }) {
  const [step, setStep] = useState(0), [completed, setCompleted] = useState([]);
  const [busy, setBusy] = useState(false), [voiceActive, setVoiceActive] = useState(false), [error, setError] = useState('');
  const [result, setResult] = useState(null), [file, setFile] = useState(null), [draft, setDraft] = useState(''), [reply, setReply] = useState(null);
  const [caseState, setCaseState] = useState('Open'), [notes, setNotes] = useState('');
  const locked = busy || voiceActive;
  const done = n => setCompleted(previous => previous.includes(n) ? previous : [...previous, n]);
  async function run(task) { setBusy(true); setError(''); try { await task(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  return <>
    <section className="glass-card demo-intro">
      <span className="eyebrow">{t('GUIDED PRESENTATION · SYNTHETIC EXAMPLES')}</span>
      <div className="card-title-row"><h2>{t('Show how Nuvora protects a conversation')}</h2><button className="btn-secondary" disabled={locked} onClick={() => { if (window.confirm(t('Reset demo progress and drafts? Security audit records and downloaded files will remain.'))) onReset(); }}>{t('Reset demo')}</button></div>
      <p>{t('Four guided scenarios, about five minutes. Use only fictional information while presenting.')}</p>
      <p className="gateway-footnote">{t('Secret, PDF and voice checks use the live services and current policies. Live checks may create normal security events. Incident resolution below is a local rehearsal. Reset clears only this walkthrough.')}</p>
      <label htmlFor="demo-progress">{completed.length} / 4 {t('scenarios demonstrated')}</label><progress id="demo-progress" max="4" value={completed.length} />
      <div className="demo-steps" aria-label={t('Demo scenarios')}>{steps.map((name, i) => <button className="btn-secondary" key={name} disabled={locked} aria-current={step === i ? 'step' : undefined} onClick={() => { setStep(i); setError(''); }}><span>{i + 1}. {t(name)}</span><small>{t(completed.includes(i) ? 'Demonstrated' : 'Ready to try')}</small></button>)}</div>
    </section>
    <section className="glass-card demo-stage" aria-labelledby="demo-heading">
      <span className="eyebrow">{t(step === 3 ? 'LOCAL REHEARSAL' : 'LIVE CHECK')}</span><h2 id="demo-heading">{step + 1}. {t(steps[step])}</h2>
      {step === 0 && <>
        <p>{t('Presenter note: credentials must stop delivery even when the surrounding request sounds harmless.')}</p>
        <pre className="document-preview" dir="ltr">{secret}</pre>
        <button className="btn-primary" disabled={locked} onClick={() => run(async () => { const response = await gatewayApi.preview(secret); setResult(response.data); if (response.data.action === 'BLOCK' && response.data.forwarded === false) done(0); })}>{t('Inspect synthetic secret')}</button>
        {result && <div className="demo-result" role="status"><strong>{result.action}</strong><p>{result.reason}</p><ProtectionSummary result={result} /><p>{t(result.action === 'BLOCK' && result.forwarded === false ? 'Verified: the synthetic credential was blocked and was not sent to AI.' : 'The expected block was not verified. Review the actual result before presenting.')}</p></div>}
      </>}
      {step === 1 && <>
        <p>{t('Presenter note: show the synthetic email, preview its detected mask, then export and open the redacted PDF.')}</p>
        <a className="btn-secondary" href="/demo/synthetic-contact.pdf" download>{t('Download synthetic source PDF')}</a>
        {!file && <button className="btn-primary" disabled={locked} onClick={() => run(async () => { const response = await fetch('/demo/synthetic-contact.pdf'); if (!response.ok) throw Error('Demo PDF unavailable'); setFile(new File([await response.blob()], 'synthetic-contact.pdf', { type: 'application/pdf' })); })}>{t('Load demo PDF')}</button>}
        {file && <PdfRedaction file={file} onBusy={setBusy} onExport={() => done(1)} />}
      </>}
      {step === 2 && <>
        <p>{t('Presenter note: say “Explain how solar panels work in one sentence.” Review the transcript, then send it through protection checks.')}</p>
        <VoiceComposer disabled={busy || !!draft.trim()} onActivity={setVoiceActive} onTranscript={setDraft} />
        <label className="feature-field">{t('Review demo transcript')}<textarea value={draft} maxLength={8000} rows={3} disabled={locked} dir="auto" onChange={e => setDraft(e.target.value)} /></label>
        <div className="feature-actions"><button className="btn-secondary" disabled={locked} onClick={() => setDraft('Explain how solar panels work in one sentence.')}>{t('Use typed fallback')}</button><button className="btn-primary" disabled={locked || !draft.trim()} onClick={() => run(async () => { const response = await gatewayApi.chat(draft, 'brief'); setReply(response.data); if (response.data.reply) done(2); })}>{t('Send demo securely')}</button></div>
        {reply && <div className="demo-result"><strong>{reply.action}</strong><p dir="auto">{reply.reply || reply.reason}</p><ProtectionSummary result={reply} />{reply.reply && <ReplySpeech text={reply.reply} disabled={locked} />}</div>}
      </>}
      {step === 3 && <>
        <p>{t('Presenter note: explain how an analyst reviews evidence before resolving a case. This practice case does not change real incidents.')}</p>
        <div className="demo-case"><strong>DEMO-001 · {t('Synthetic credential exposure')}</strong><p>{t('Evidence: a fictional password was included in a draft. Expected control: block before AI delivery.')}</p><p role="status">{t('Practice status')}: <strong>{t(caseState)}</strong></p>
          {caseState === 'Open' && <button className="btn-primary" onClick={() => setCaseState('Investigating')}>{t('Start practice investigation')}</button>}
          {caseState === 'Investigating' && <><label className="feature-field">{t('Practice resolution note')}<textarea rows={3} maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('Explain what you checked and why the case can close.')} /></label><button className="btn-secondary" onClick={() => setNotes(t('Reviewed the fictional credential and the block decision. No real secret was used. Training scenario complete.'))}>{t('Use sample note')}</button><button className="btn-primary" disabled={notes.trim().length < 10} onClick={() => { setCaseState('Resolved'); done(3); }}>{t('Resolve practice case')}</button></>}
          {caseState === 'Resolved' && <p dir="auto">{notes}</p>}
        </div>
      </>}
      {busy && <p role="status">{t('Running live protection checks…')}</p>}{error && <p role="alert" className="gateway-error">{error}</p>}
      <div className="demo-navigation"><button className="btn-secondary" disabled={locked || step === 0} onClick={() => { setStep(n => n - 1); setError(''); }}>{t('Previous scenario')}</button><button className="btn-secondary" disabled={locked || step === 3} onClick={() => { setStep(n => n + 1); setError(''); }}>{t('Next scenario')}</button></div>
    </section>
    {completed.length === 4 && <section className="glass-card demo-result" role="status"><h2>{t('Walkthrough complete')}</h2><p>{t('You demonstrated prevention, document protection, a protected AI conversation and an incident response rehearsal. These examples demonstrate workflows, not overall detection accuracy.')}</p></section>}
  </>;
}
