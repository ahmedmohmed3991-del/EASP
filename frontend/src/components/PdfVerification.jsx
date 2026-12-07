import React, { useState } from 'react';
import { pdfApi } from '../services/apiClient';
import { useLocale } from './Locale';

const messages = {
  match: 'This file matches your recorded PDF export.',
  different: 'This file differs from your recorded PDF export.',
  unavailable: 'No verifiable export was found for this receipt in your account.',
};

export default function PdfVerification() {
  const { t, locale } = useLocale();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function verify(event) {
    event.preventDefault();
    const { pdf, receipt } = event.currentTarget.elements;
    const file = pdf.files[0];
    const reference = receipt.files[0];
    setMessage('');
    if (reference.size > 16384) { setMessage('Choose a Nuvora PDF export receipt.'); return; }
    setBusy(true);
    try {
      let requestId;
      try { requestId = JSON.parse(await reference.text())?.requestId; } catch { /* Invalid receipt */ }
      if (typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId)) {
        setMessage('Choose a Nuvora PDF export receipt.');
        return;
      }
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const { data } = await pdfApi.verify(requestId, hash);
      setMessage(messages[data.status] || 'Verification unavailable');
    } catch { setMessage('Verification unavailable'); }
    finally { setBusy(false); }
  }
  return <section className="glass-card document-card"><h2>{t('Verify an exported PDF')}</h2>
    <form onSubmit={verify} onChange={() => setMessage('')}>
      <label className="feature-field">{t('PDF to verify')}<input type="file" name="pdf" accept=".pdf" required disabled={busy} /></label>
      <label className="feature-field">{t('Export receipt (JSON)')}<input type="file" name="receipt" accept=".json" required disabled={busy} /></label>
      <button className="btn-secondary" disabled={busy}>{t('Verify an exported PDF')}</button>
    </form><p role="status">{message && t(message)}</p>
    <a href={'/verify-export.html?lang=' + locale} target="_blank" rel="noreferrer">{t('Open external receipt verifier')}</a>
  </section>;
}
