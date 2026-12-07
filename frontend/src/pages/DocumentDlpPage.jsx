import React, { useEffect, useRef, useState } from 'react';
import { gatewayApi } from '../services/apiClient';
import { useLocale } from '../components/Locale';
import ProtectionSummary from '../components/ProtectionSummary';
import DecisionDetails from '../components/DecisionDetails';
import PdfRedaction from '../components/PdfRedaction';
import PdfVerification from '../components/PdfVerification';
import { downloadBlob } from '../services/apiClient';
import FormattedReply from '../components/FormattedReply';
import { scanReceipt } from '../services/scanReceipt';

export default function DocumentDlpPage({ onActivity, onContextChange }) {
  const { t } = useLocale();
  const [file, setFile] = useState(null);
  const [instruction, setInstruction] = useState('Summarize this document.');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => { onActivity?.(busy); }, [busy, onActivity]);
  useEffect(() => { onContextChange?.({ file }); }, [file, onContextChange]);
  function selectFile(selected) {
    if (busy) return;
    generation.current++; setResult(null); setError(''); setCopied(false);
    if (selected && selected.size > 2 * 1024 * 1024) { setFile(null); setError(t('Choose a file up to 2 MB.')); return; }
    if (selected && !/\.(txt|csv|pdf|docx|pptx|png|jpe?g)$/i.test(selected.name)) { setFile(null); setError(t('Choose TXT, CSV, PDF, DOCX, PPTX, PNG or JPEG.')); return; }
    setFile(selected || null);
  }
  function choose(event) {
    selectFile(event.target.files[0]);
  }
  async function inspect(deliver) {
    if (!file || busy) return;
    const current = ++generation.current;
    setBusy(true); setError(''); setResult(null);
    try { const response = await gatewayApi.document(file, instruction, deliver); if (current === generation.current) setResult(response.data); }
    catch (err) { if (current === generation.current) setError(err.message); }
    finally { setBusy(false); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([result.protectedPrompt], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'nuvora-protected-text.txt'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="page-pane gateway-workspace">
    <section className="glass-card document-card">
      <span className="eyebrow">{t('Nuvora AI')}</span><h2>{t('Work safely with a document')}</h2>
      <p>{t('Scan extracted text, review the protected preview, then choose whether to send it to AI. The original attachment stays out of the model.')}</p>
      <ol className="workflow-steps" aria-label={t('Document workflow')}>{['Choose a file', 'Inspect and review', 'Send protected text'].map((step, index) => <li key={step} aria-current={(result?.protectedPrompt && !['BLOCK', 'ESCALATE'].includes(result.action) ? 2 : file ? 1 : 0) === index ? 'step' : undefined}><span>{index + 1}</span>{t(step)}</li>)}</ol>
      <div className={`document-dropzone ${dragging ? 'is-dragging' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); if (event.dataTransfer.files.length !== 1) { setError(t('Choose one document at a time.')); return; } selectFile(event.dataTransfer.files[0]); }}>
        <label htmlFor="protected-file">{t('Drop a document here or choose a file')}</label>
        <input id="protected-file" type="file" accept=".txt,.csv,.pdf,.docx,.pptx,.png,.jpg,.jpeg" onChange={choose} disabled={busy} />
        {file && <p className="selected-file"><bdi>{file.name}</bdi><span>{(file.size / 1024).toFixed(1)} KB</span><button className="btn-secondary" disabled={busy} onClick={() => { selectFile(null); document.getElementById('protected-file').value = ''; }}>{t('Remove file')}</button></p>}
      </div>
      <details className="document-limits"><summary>{t('File limits and supported formats')}</summary><p className="gateway-footnote">{t('Up to 2 MB and 18,000 extracted characters. UTF-8 TXT/CSV, PDF, DOCX, PPTX, PNG or JPEG. OCR covers Arabic and English. The scan also reports Office review content, QR codes and EXIF location. Document media can limit inspection to the findings shown.')}</p></details>
      <label htmlFor="document-task">{t('What should AI do with the document?')}</label>
      <div className="task-starters">{['Summarize this document.', 'Extract action items from this document.', 'Explain this document in plain language.'].map(task => <button className="btn-secondary" key={task} disabled={busy} onClick={() => setInstruction(t(task))}>{t(task)}</button>)}</div>
      <textarea id="document-task" rows={3} maxLength={1500} value={instruction} onChange={event => setInstruction(event.target.value)} disabled={busy} />
      <div className="document-actions"><button className="btn-secondary" disabled={!file || busy} onClick={() => inspect(false)}>{t('Scan only')}</button>
        <button className="btn-primary" disabled={!file || busy || !instruction.trim() || !result?.protectedPrompt || result.partialInspection || result.action === 'BLOCK' || result.action === 'ESCALATE'} onClick={() => inspect(true)}>{t('Send document text securely')}</button></div>
      {!file && <p className="gateway-footnote">{t('Choose a file to enable inspection.')}</p>}
      {file && !result && !busy && <p className="gateway-footnote">{t('Inspect the file first to enable protected delivery.')}</p>}
      {busy && <p role="status">{t('Inspecting the document…')}</p>}{error && <p className="gateway-error" role="alert">{error}</p>}
    </section>
    {file && /\.pdf$/i.test(file.name) && <PdfRedaction key={generation.current} file={file} />}
    <PdfVerification />
    {result && <section className="glass-card document-card" aria-live="polite">
      <div className="card-title-row"><h2>{t(result.forwarded ? 'Protected AI result' : 'Inspection result')}</h2><span className={`gateway-action action-${result.action.toLowerCase()}`}>{result.action}</span></div>
      <p>{t(result.reason)}</p><small>Request {result.requestId} · {result.textCharacters} characters</small>
      <ProtectionSummary result={result} /><DecisionDetails result={result} />
      <p className="gateway-footnote">{t('Extraction')}: <bdi>{result.documentFormat?.toUpperCase()} · {result.extractionMethod === 'ocr' ? 'Arabic / English OCR' : t('Document text')}</bdi></p>
      {result.partialInspection && <p role="status">{t('Partial inspection. Review findings before sharing. AI delivery is disabled.')}</p>}
      {!!result.documentFindings?.length && <><h3>{t('Office and image findings')}</h3><ul>{result.documentFindings.map((finding, index) =>
        <li key={index}>{t(finding.type)} · <bdi>{finding.location}</bdi> · {finding.count}</li>)}</ul></>}
      <button className="btn-secondary" onClick={() => downloadBlob(new Blob([JSON.stringify(scanReceipt(result), null, 2)], { type: 'application/json' }), 'nuvora-scan-receipt.json')}>{t('Download scan receipt')}</button>
      {result.policyName && <p>{t('Matched rule')}: {result.policyName}</p>}
      {result.extractionMethod === 'ocr' && <><h3>{t('Detected areas in scanned pages')}</h3><p>{t('Highlighted boxes show detected fields. This map contains no original image pixels or recognized values.')}</p>{result.pages.map(page => <div key={page.page}><p>Page {page.page} · OCR confidence {page.confidence}%</p><svg className="ocr-map" viewBox={`0 0 ${page.width} ${page.height}`} role="img" aria-label={`Sensitive areas on page ${page.page}`}><rect width={page.width} height={page.height} fill="#e8edf5" />{result.regions.filter(r => r.page === page.page).map((r, i) => <rect key={i} x={r.left * page.width} y={r.top * page.height} width={r.width * page.width} height={r.height * page.height} fill="#ef444488" stroke="#ef4444"><title>{r.entityTypes.join(', ')}</title></rect>)}</svg></div>)}</>}
      {result.protectedPrompt && <><h3>{t('Protected text')}</h3><pre className="document-preview" dir="auto">{result.protectedPrompt}</pre><div className="feature-actions"><button className="btn-secondary" onClick={download}>{t('Download protected text')}</button><button className="btn-secondary" onClick={async () => { try { await navigator.clipboard.writeText(result.protectedPrompt); setCopied(true); } catch { setError(t('Copy unavailable. Select the reply text to copy it.')); } }}>{t(copied ? 'Copied' : 'Copy protected text')}</button></div></>}
      {result.reply && <><h3>{t("AI reply")}</h3><FormattedReply text={result.reply} /><p className="gateway-footnote">{t('Document results stay in this workspace session and are not saved in chat history.')}</p></>}
      <p className="gateway-footnote">{t('Export creates a new text file. It does not sanitize the original PDF or Word file. Blocked requests automatically appear in the incident desk.')}</p>
    </section>}
    <section className="glass-card document-card"><h2>{t('Use protection from your browser')}</h2><p>{t('Install the Nuvora extension for protected chat, document inspection and importing selected text from the page you are viewing.')}</p>
      <a className="btn-secondary" href="/easp-browser-extension.zip" download>{t('Download browser extension')}</a> <a href="/extension-setup.html" target="_blank" rel="noreferrer">{t('Installation instructions')}</a> · <a href="/dlp-demo.html" target="_blank" rel="noreferrer">{t('Selection demo')}</a> · <a href="/website-dlp-demo.html" target="_blank" rel="noreferrer">{t('Website submission demo')}</a> · <a href="/demo-confidential-reference.txt" download>{t('Confidential reference demo')}</a>
    </section>
  </div>;
}
