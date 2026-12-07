import React, { useEffect, useState } from 'react';
import { downloadBlob, sharingApi } from '../services/apiClient';
import { useLocale } from '../components/Locale';

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const fields = { name: 'Name', major: 'Major', studentCode: 'Student code', course: 'Course', grade: 'Grade', notes: 'Notes' };
const reasons = {
  recipient_allowlist: 'Fields allowed for this recipient and purpose',
  new_values_only_file: 'Only literal values are written to a new workbook',
  scan_recipient_bytes: 'The generated workbook is reopened and inspected',
  recipient_scan_clear: 'No sensitive content detected in the generated workbook',
  sensitive_content_found: 'Sensitive content detected in the generated workbook',
  approved_exception: 'Independent review approved these exact bytes',
  hidden_sheet: 'Hidden sheet', other_sheet: 'Sheet outside the selected source',
  hidden_column: 'Hidden column', hidden_row: 'Hidden row', outside_policy: 'Field outside the sharing policy',
  allowed_field: 'Allowed field', formula: 'Formula omitted', invalid_value: 'Excel error omitted',
  cell_comment: 'Cell comment omitted'
};
const short = digest => digest?.slice(0, 12) + '…';
const columnName = index => index > 26 ? columnName(Math.floor((index - 1) / 26)) + columnName((index - 1) % 26 + 1) : String.fromCharCode(64 + index);
const sourceAddress = finding => columnName(finding.sourceColumn) + finding.sourceRow;

function Findings({ findings, recipient = false }) {
  const { t } = useLocale();
  if (!findings.length) return <p>{t('No sensitive content detected.')}</p>;
  return <ul>{findings.map(finding => <li key={JSON.stringify(finding)}>
    <bdi>{finding.sheet}!{finding.address}</bdi> · {t(finding.type)}
    {finding.hidden.length > 0 && <> · {finding.hidden.map(item => t('hidden ' + item)).join(', ')}</>}
    {finding.part !== 'value' && <> · {t(finding.part)}</>}
    {recipient && <> · {t('Source cell')} <bdi>{finding.sourceSheet}!{sourceAddress(finding)}</bdi></>}
  </li>)}</ul>;
}

function Decision({ decision }) {
  const { t } = useLocale();
  return <>
    <p><strong>{t(decision.policy.name)}</strong> · {t('Version')} {decision.policy.version} · {t(decision.policy.recipient)} · {t(decision.policy.purpose)}</p>
    <ul>{decision.reasons.map(reason => <li key={reason}>{t(reasons[reason])}</li>)}</ul>
    <details>
      <summary>{t('Affected sheets, rows, columns and cells')} ({decision.affectedFields.length})</summary>
      <ul>{decision.affectedFields.map((field, index) => <li key={index}>
        <bdi>{field.sheet}{field.address ? '!' + field.address : ''}</bdi>
        {field.column && <> · {t('Column')} <bdi>{columnName(field.column)}</bdi></>}
        {field.row && <> · {t('Row')} {field.row}</>}
        {field.field && <> · {t(fields[field.field])}</>}
        {' · '}{t(reasons[field.reason] || field.reason)}
      </li>)}</ul>
    </details>
  </>;
}

function Verification() {
  const { t, locale } = useLocale();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function verify(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.workbook.files[0], receipt = form.elements.receipt.files[0];
    setBusy(true); setMessage('');
    try {
      if (file.size > 2 * 1024 * 1024 || receipt.size > 16384) throw new Error();
      const { requestId } = JSON.parse(await receipt.text());
      const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
      const { data } = await sharingApi.verify(requestId, hash);
      setMessage({ match: 'This file matches your recorded Excel export.',
        different: 'This file differs from your recorded Excel export.',
        unavailable: 'No matching export record is available in your account.' }[data.status]);
    } catch { setMessage('Verification could not be completed.'); }
    finally { setBusy(false); }
  }
  async function downloadKey() {
    try {
      const { data } = await sharingApi.publicKey();
      downloadBlob(new Blob([data.publicKey], { type: 'text/plain' }), 'nuvora-university-public.pem');
    } catch { setMessage('University signing key unavailable.'); }
  }
  return <section className="glass-card document-card">
    <h2>{t('Verify an Excel export')}</h2>
    <form onSubmit={verify} onChange={() => setMessage('')}>
      <label className="feature-field">{t('Excel file to verify')}<input type="file" name="workbook" accept=".xlsx" required disabled={busy} /></label>
      <label className="feature-field">{t('Export receipt (JSON)')}<input type="file" name="receipt" accept=".json" required disabled={busy} /></label>
      <button className="btn-secondary" disabled={busy}>{t('Verify in my account')}</button>
    </form>
    {message && <p role="status">{t(message)}</p>}
    <div className="document-actions">
      <a href={'/verify-export.html?lang=' + locale} target="_blank" rel="noreferrer">{t('Open external receipt verifier')}</a>
      <button className="btn-secondary" onClick={downloadKey}>{t('Download configured public key')}</button>
    </div>
  </section>;
}

function PolicyEditor({ policy, onSave, busy }) {
  const { t } = useLocale();
  return <details className="glass-card document-card">
    <summary>{t('Edit this sharing policy')}</summary>
    <form onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      onSave({ version: policy.version, name: data.get('name'), recipient: data.get('recipient'),
        purpose: data.get('purpose'), fields: data.getAll('fields') });
    }}>
      <label className="feature-field">{t('Policy name')}<input name="name" defaultValue={policy.name} maxLength={100} required /></label>
      <label className="feature-field">{t('Recipient')}<input name="recipient" defaultValue={policy.recipient} maxLength={100} required /></label>
      <label className="feature-field">{t('Purpose')}<input name="purpose" defaultValue={policy.purpose} maxLength={100} required /></label>
      <fieldset><legend>{t('Allowed fields')}</legend>{Object.entries(fields).map(([key, label]) =>
        <label key={key} className="sharing-checkbox"><input name="fields" type="checkbox" value={key} defaultChecked={policy.fields.includes(key)} />{t(label)}</label>)}
      </fieldset>
      <button className="btn-secondary" disabled={busy}>{t('Save new policy version')}</button>
    </form>
  </details>;
}

function History({ data, busy, onRefresh, onReview, user }) {
  const { t, locale } = useLocale();
  const date = value => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(value));
  const entries = [
    ...data.records.map(record => ({ date: record.timestamp, record })),
    ...data.exceptions.map(exception => ({ date: exception.updatedAt, exception }))
  ].sort((a, b) => new Date(b.date) - new Date(a.date));
  return <section className="glass-card document-card">
    <h2>{t('Document movement log')}</h2>
    <button className="btn-secondary" disabled={busy} onClick={onRefresh}>{t('Refresh movement log')}</button>
    {!entries.length && <p>{t('No document movements recorded yet.')}</p>}
    {entries.map(({ record, exception }) => {
      const decision = record?.details.decision || exception.decision;
      const reference = record?.details.requestId || exception.reference;
      const state = record ? (record.actionTaken === 'ALLOW' ? 'Exported' : 'Export blocked') : exception.state;
      return <article className="sharing-history" key={reference}>
        <h3>{t(state)} · {t(decision.policy.recipient)}</h3>
        <p>{record?.username || exception.requester} · {t(decision.policy.purpose)} · {date(record?.details.recordedAt || record?.timestamp || exception.updatedAt)}</p>
        <p>{t('Workbook fingerprint')} <bdi>{short(record?.details.exportSha256 || exception.exportSha256)}</bdi> · <bdi>{reference}</bdi></p>
        {exception && <><p>{t('Requested at')} {date(exception.createdAt)} · {t('Justification')} <bdi>{exception.justification}</bdi></p>
          {exception.reviewedAt && <p>{t('Reviewed by')} {exception.reviewer} · {date(exception.reviewedAt)} · <bdi>{exception.reviewReason}</bdi></p>}</>}
        {record?.details.exceptionRef && <p>{t('Approved exception')} <bdi>{record.details.exceptionRef}</bdi></p>}
        <details><summary>{t('Decision details')}</summary><Decision decision={decision} /></details>
        {exception?.state === 'pending' && user.role !== 'Employee' && String(exception.owner) !== String(user.id || user._id) &&
          <form onSubmit={event => {
            event.preventDefault();
            onReview(exception.reference, event.nativeEvent.submitter.value, new FormData(event.currentTarget).get('reason'));
          }}>
            <label className="feature-field">{t('Review reason')}<textarea name="reason" required maxLength={1000} /></label>
            <div className="document-actions">
              <button className="btn-primary" value="approved" disabled={busy}>{t('Approve exception')}</button>
              <button className="btn-secondary" value="denied" disabled={busy}>{t('Deny exception')}</button>
            </div>
          </form>}
      </article>;
    })}
  </section>;
}

export default function DocumentSharingPage({ currentUser, onContextChange, handoff, onHandoff }) {
  const { t } = useLocale();
  const [policies, setPolicies] = useState([]);
  const [policyId, setPolicyId] = useState('');
  const [file, setFile] = useState(null);
  const [sheet, setSheet] = useState('');
  const [scan, setScan] = useState(null);
  const [preview, setPreview] = useState(null);
  const [exported, setExported] = useState(null);
  const [history, setHistory] = useState({ records: [], exceptions: [] });
  const [exceptionRef, setExceptionRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const policy = policies.find(item => item.id === policyId);
  const eligible = !preview?.findings.length || Boolean(exceptionRef);
  const choices = history.exceptions.filter(item => item.state === 'approved' &&
    String(item.owner) === String(currentUser.id || currentUser._id) && item.sourceSha256 === preview?.sourceSha256 &&
    item.exportSha256 === preview?.exportSha256 && item.decision.sheet === sheet &&
    item.decision.policy.id === policy?.id && item.decision.policy.version === policy?.version);

  async function loadHistory() { setHistory((await sharingApi.history()).data); }
  async function loadPolicies() {
    const { data } = await sharingApi.policies();
    setPolicies(data);
    setPolicyId(value => value || data[0]?.id);
  }
  useEffect(() => {
    Promise.all([loadHistory(), loadPolicies()]).catch(error => setError(error.message));
  }, []);
  useEffect(() => {
    onContextChange?.({ file, sheet, policy, scan, preview });
  }, [onContextChange, file, sheet, policy, scan, preview]);
  useEffect(() => {
    if (!handoff) return;
    setFile(handoff.file);
    setScan(handoff.scan);
    setSheet(handoff.sheet);
    setPolicyId(handoff.policy.id);
    setPreview(handoff.preview);
    setExported(null);
    setExceptionRef('');
    setMessage('');
    setError('');
    onHandoff?.();
  }, [handoff, onHandoff]);
  function resetPreview() { setPreview(null); setExported(null); setExceptionRef(''); setMessage(''); setError(''); }
  async function run(action) {
    setBusy(true); setMessage(''); setError('');
    try { await action(); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  const options = () => ({ policyId, policyVersion: policy.version, sheet, candidateHash: preview?.candidateHash });
  async function scanFile() {
    resetPreview(); setScan(null); setSheet('');
    const { data } = await sharingApi.workbook('scan', file);
    setScan(data); setSheet(data.sheets.find(item => item.state === 'visible')?.name || '');
  }
  async function makePreview() {
    resetPreview();
    const { data } = await sharingApi.workbook('preview', file, options());
    setPreview(data);
    if (data.status === 'blocked') await loadHistory();
  }
  async function exportFile() {
    const { data } = await sharingApi.workbook('export', file, { ...options(), exceptionRef });
    setExported(data);
    setMessage('Export recorded. Download the Excel file and its receipt.');
    await loadHistory();
  }
  return <div className="page-pane gateway-workspace">
    <section className="glass-card document-card">
      <h2>{t('Inspect the source workbook')}</h2>
      {import.meta.env.DEV && <div className="document-actions">
        <a download href="/demo/university-students.xlsx">{t('Download synthetic workbook with a hidden ID')}</a>
        <a download href="/demo/university-students-corrected.xlsx">{t('Download corrected synthetic workbook')}</a>
      </div>}
      <label className="feature-field">{t('Source Excel workbook')}<input type="file" accept=".xlsx" disabled={busy} onChange={event => {
        setFile(event.target.files[0] || null); setScan(null); setSheet(''); resetPreview();
      }} /></label>
      <button className="btn-primary" disabled={!file || busy} onClick={() => run(scanFile)}>{t('Scan Excel')}</button>
      {scan && <>
        <h3>{t('Source inspection')}</h3>
        <ul>{scan.sheets.map(item => <li key={item.name}>
          <bdi>{item.name}</bdi> · {t(item.state)}
          {item.hiddenRows.length > 0 && <> · {t('Hidden rows')} {item.hiddenRows.join(', ')}</>}
          {item.hiddenColumns.length > 0 && <> · {t('Hidden columns')} {item.hiddenColumns.map(([start, end]) =>
            start === end ? columnName(start) : columnName(start) + '–' + columnName(end)).join(', ')}</>}
        </li>)}</ul>
        <Findings findings={scan.findings} />
      </>}
    </section>
    <section className="glass-card document-card">
      <h2>{t('What can the recipient see?')}</h2>
      <label className="feature-field">{t('Recipient and purpose')}<select value={policyId} disabled={busy || !policies.length} onChange={event => {
        setPolicyId(event.target.value); resetPreview();
      }}>{policies.map(item => <option value={item.id} key={item.id}>{t(item.recipient)} · {t(item.purpose)}</option>)}</select></label>
      {policy && <p>{t(policy.name)} · {t('Version')} {policy.version} · {policy.fields.map(field => t(fields[field])).join(', ')}</p>}
      <label className="feature-field">{t('Source sheet')}<select value={sheet} disabled={busy || !scan} onChange={event => { setSheet(event.target.value); resetPreview(); }}>
        {!sheet && <option value="">{t('Scan a workbook first')}</option>}
        {scan?.sheets.filter(item => item.state === 'visible').map(item => <option key={item.name}>{item.name}</option>)}</select></label>
      <button className="btn-secondary" disabled={busy || !scan || !sheet || !policy} onClick={() => run(makePreview)}>{t('Preview recipient workbook')}</button>
      {busy && <p role="status">{t('Processing document sharing…')}</p>}
      {error && <p className="gateway-error" role="alert">{t(error)}</p>}
      {message && <p role="status">{t(message)}</p>}
      {preview && <>
        <h3>{t(preview.status === 'blocked' ? 'Export blocked' : 'Recipient workbook passed inspection')}</h3>
        <Decision decision={preview.decision} />
        <h3>{t('Recipient file inspection')}</h3>
        <Findings findings={preview.findings} recipient />
        <div className="sharing-table"><table>
          <caption>{t('Recipient preview')} · {preview.previewRows.length} / {preview.dataRowCount} {t('rows')}</caption>
          <thead><tr>{preview.headers.map(value => <th key={value} scope="col">{t(value)}</th>)}</tr></thead>
          <tbody>{preview.previewRows.map((row, index) => <tr key={index}>{row.map((value, column) =>
            <td key={column}><bdi>{value === null ? '—' : String(value)}</bdi></td>)}</tr>)}</tbody>
        </table></div>
        {!!preview.findings.length && <>
          {choices.length > 0 && <label className="feature-field">{t('Approved exception')}<select value={exceptionRef} disabled={busy}
            onChange={event => { setExceptionRef(event.target.value); setExported(null); }}>
            <option value="">{t('Select an approval')}</option>
            {choices.map(item => <option key={item.reference}>{item.reference}</option>)}
          </select></label>}
          <form onSubmit={event => {
            event.preventDefault();
            const justification = new FormData(event.currentTarget).get('justification');
            run(async () => {
              await sharingApi.workbook('exceptions', file, { ...options(), justification });
              setMessage('Exception request submitted.'); await loadHistory();
            });
          }}>
            <label className="feature-field">{t('Justification')}<textarea name="justification" maxLength={1000} required /></label>
            <button className="btn-secondary" disabled={busy}>{t('Request exception')}</button>
          </form>
        </>}
        <div className="document-actions">
          <button className="btn-primary" disabled={busy || !eligible} onClick={() => run(exportFile)}>{t('Export recipient workbook')}</button>
          {exported && <>
            <button className="btn-secondary" onClick={() => downloadBlob(new Blob([Uint8Array.from(atob(exported.content), letter => letter.charCodeAt(0))], { type: MIME }), exported.filename)}>{t('Download Excel')}</button>
            <button className="btn-secondary" onClick={() => downloadBlob(new Blob([JSON.stringify(exported.receipt, null, 2)], { type: 'application/json' }),
              exported.filename.replace('.xlsx', '-receipt.json'))}>{t('Download signed receipt')}</button>
          </>}
        </div>
        {exported && <p>{t('Workbook fingerprint')} <bdi className="sharing-digest">{exported.receipt.exportSha256}</bdi></p>}
      </>}
    </section>
    {currentUser.role === 'Administrator' && policy && <PolicyEditor key={policy.id + policy.version} policy={policy} busy={busy} onSave={body => run(async () => {
      await sharingApi.updatePolicy(policy.id, body); resetPreview(); await loadPolicies();
    })} />}
    <History data={history} busy={busy} user={currentUser} onRefresh={() => run(async () => { await loadHistory(); await loadPolicies(); })}
      onReview={(reference, state, reason) => run(async () => { await sharingApi.review(reference, { state, reason }); await loadHistory(); })} />
    <Verification />
  </div>;
}

