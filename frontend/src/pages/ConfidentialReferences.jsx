import React, { useEffect, useState, useRef } from 'react';
import { confidentialApi } from '../services/apiClient';
import SimilarityLab from '../components/SimilarityLab';

export default function ConfidentialReferences() {
  const fileInput = useRef(null);
  const [rules, setRules] = useState([]), [name, setName] = useState(''), [kind, setKind] = useState('PHRASE'), [text, setText] = useState(''), [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  useEffect(() => { let stopped = false; confidentialApi.list().then(r => { if (!stopped) setRules(r.data); }).catch(e => { if (!stopped) setError(e.message); }); return () => { stopped = true; }; }, []);
  async function perform(fn) { setBusy(true); setError(''); try { await fn(); setRules((await confidentialApi.list()).data); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  function register(event) { event.preventDefault(); perform(async () => {
    if (file && kind === 'DOCUMENT') await confidentialApi.document(name, file); else await confidentialApi.create({ name, kind, text });
    setText(''); setName(''); setFile(null); if (fileInput.current) fileInput.current.value = ''; setNotice('Reference registered and active. Original reference text is not saved. Matching content is blocked across the gateway and website inspection.');
  }); }
  return <section className="glass-card document-card"><h2>Confidential content references</h2><p>Register internal phrases or a confidential document. Use a non-sensitive label. Nuvora stores keyed fingerprints, not the original reference text.</p>
    {error && <p className="gateway-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <form onSubmit={register} className="governance-form"><label>Reference label<input required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
      <label>Reference type<select value={kind} onChange={e => { setKind(e.target.value); setFile(null); }}><option value="PHRASE">Internal phrase</option><option value="DOCUMENT">Confidential document</option></select></label>
      <label>Reference text<textarea rows={4} maxLength={20000} required={!file} value={text} onChange={e => setText(e.target.value)} disabled={!!file} dir="auto" /></label>
      {kind === 'DOCUMENT' && <label>Or upload a reference document<input ref={fileInput} type="file" accept=".txt,.csv,.pdf,.docx,.png,.jpg,.jpeg" disabled={busy} onChange={e => setFile(e.target.files[0] || null)} /></label>}
      <p className="gateway-footnote">Up to 20 active references. Phrases: 1–20 words, at least 4 characters. Documents: 8–1,031 words. Document detection matches an exact sequence of 8 words after case/spacing/punctuation normalization. Paraphrases, translations and shorter excerpts may not match. Changing the application encryption key requires registering references again.</p>
      <button className="btn-primary" disabled={busy || !name.trim() || (!text.trim() && !file)}>Register confidential reference</button>
    </form><div className="table-scroll"><table className="cyber-table"><thead><tr><th>Label</th><th>Type</th><th>Fingerprints</th><th>Status</th><th>Action</th></tr></thead><tbody>{rules.map(r => <tr key={r._id}><td>{r.name}</td><td>{r.kind}</td><td>{r.fingerprintCount}</td><td>{r.isActive ? 'Active' : 'Disabled'}</td><td><button className="btn-secondary" disabled={busy} onClick={() => perform(() => confidentialApi.setActive(r._id, !r.isActive))}>{r.isActive ? 'Disable' : 'Enable'}</button></td></tr>)}</tbody></table></div>
    <SimilarityLab rules={rules} onChange={async () => setRules((await confidentialApi.list()).data)} />
  </section>;
}
