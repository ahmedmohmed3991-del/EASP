import React, { useState } from 'react';
import { downloadBlob, pdfApi } from '../services/apiClient';
import { useLocale } from './Locale';
export default function PdfRedaction({ file, onBusy, onExport }) {
  const { t } = useLocale();
  const [receipt, setReceipt] = useState(null);
  const [preview, setPreview] = useState(null), [extra, setExtra] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [box, setBox] = useState({ page: 1, left: 10, top: 10, width: 30, height: 5 });
  async function inspect() { setBusy(true); onBusy?.(true); setError(''); try { setPreview((await pdfApi.preview(file)).data); setExtra([]); } catch (err) { setError(err.message); } finally { setBusy(false); onBusy?.(false); } }
  async function download() {
    setBusy(true); onBusy?.(true); setError(''); setReceipt(null);
    try { setReceipt(await pdfApi.export(file, extra)); onExport?.(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); onBusy?.(false); }
  }
  function add(event) {
    event.preventDefault();
    if (box.left + box.width > 100 || box.top + box.height > 100 || extra.length >= 100) { setError(t('Keep the rectangle within the page (maximum 100 additional areas).')); return; }
    setExtra(rows => [...rows, { page: box.page, left: box.left / 100, top: box.top / 100, width: box.width / 100, height: box.height / 100 }]); setError('');
  }
  return <section className="glass-card document-card"><h2>{t('Redacted PDF export')}</h2>
    <p>{t('Review detected areas, cover anything else sensitive, then download a new flattened PDF. The original stays unchanged. Export removes source text layers, metadata and interactive content; the result is image-only. Detection may miss information, so review every page.')}</p>
    <button className="btn-secondary" disabled={busy} onClick={inspect}>{t('Preview PDF redactions')}</button>
    {busy && <p role="status">{t('Inspecting and rendering pages…')}</p>}{error && <p role="alert" className="gateway-error">{error}</p>}
    {preview && <><p>{preview.detectedFields} {t('sensitive fields detected')} · {t('Automatic areas cannot be removed. Additional areas are shown in blue.')}</p>
      <div className="pdf-preview-grid">{preview.pages.map(page => <figure key={page.page}><figcaption>{t('Page')} {page.page}</figcaption>
        <svg viewBox={`0 0 ${page.width} ${page.height}`} role="img" aria-label={`${t('Redaction preview page')} ${page.page}`}>
          <image href={`data:image/png;base64,${page.preview}`} width={page.width} height={page.height} />
          {[...preview.regions.map(r => ({ ...r, automatic: true })), ...extra].filter(r => r.page === page.page).map((r, i) => <rect key={i} x={r.left * page.width} y={r.top * page.height} width={r.width * page.width} height={r.height * page.height} fill={r.automatic ? '#111' : '#2563eb'} opacity="0.8" />)}
        </svg></figure>)}</div>
      <form onSubmit={add} className="pdf-region-form"><h3>{t('Add a redaction area')}</h3>
        {Object.keys(box).map(field => <label className="feature-field" key={field}>{t({ page: 'Page', left: 'Left (%)', top: 'Top (%)', width: 'Width (%)', height: 'Height (%)' }[field])}<input type="number" required min={field === 'page' ? 1 : ['width', 'height'].includes(field) ? 0.1 : 0} max={field === 'page' ? preview.pages.length : 100} step={field === 'page' ? 1 : 0.1} value={box[field]} disabled={busy} onChange={e => setBox(b => ({ ...b, [field]: Number(e.target.value) }))} /></label>)}
        <button className="btn-secondary" disabled={busy}>{t('Add area')}</button>
      </form>
      {extra.map((r, i) => <p key={i}>{t('Additional area')} {i + 1} · {t('Page')} {r.page} <button className="btn-secondary" disabled={busy} onClick={() => setExtra(rows => rows.filter((_, index) => index !== i))}>{t('Remove area')}</button></p>)}
      <button className="btn-primary" disabled={busy} onClick={download}>{t('Download redacted PDF')}</button>
      {receipt && <button className="btn-secondary" onClick={() => downloadBlob(
        new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }),
        `pdf-receipt-${receipt.requestId}.json`
      )}>{t('Download receipt for last export')}</button>}
      <p className="gateway-footnote">{t('Export repeats detection on the original upload and always includes its automatic redactions. PDF limits: 2 MB, six pages, readable Arabic/English text.')}</p>
    </>}
  </section>;
}
