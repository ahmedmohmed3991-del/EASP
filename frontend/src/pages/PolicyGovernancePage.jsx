import React, { useEffect, useState } from 'react';
import { policyApi } from '../services/apiClient';

const defaults = { name: '', description: '', applicationId: '', targetRole: 'All', source: 'All', destination: 'All', entityTypes: [], minOccurrences: 1, minRiskScore: 0, maxRiskScore: 1, action: 'BLOCK', requireDlpRedaction: true, priority: 5, isActive: false };
const roles = ['Employee', 'Analyst', 'Administrator'];
const sources = ['CHAT', 'SUPPORT_DESK', 'DOCUMENT', 'BROWSER_EXTENSION', 'PROMPT_SCAN', 'CALL_ANALYSIS'];
function ruleFields(rule) { return Object.fromEntries(Object.keys(defaults).map(key => [key, rule[key] ?? defaults[key]])); }
function Select({ label, value, values, onChange }) { return <label>{label}<select value={value} onChange={e => onChange(e.target.value)}>{values.map(v => <option key={v}>{v}</option>)}</select></label>; }

export default function PolicyGovernancePage({ currentUser }) {
  const admin = currentUser.role === 'Administrator';
  const [policies, setPolicies] = useState([]), [draft, setDraft] = useState(defaults), [editing, setEditing] = useState(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [text, setText] = useState('Contact customer@example.com'), [role, setRole] = useState('Employee'), [source, setSource] = useState('CHAT');
  const [destination, setDestination] = useState('local'), [simulation, setSimulation] = useState(null);
  useEffect(() => { let stopped = false; policyApi.getPolicies().then(r => { if (!stopped) setPolicies(r.data.policies); }).catch(e => { if (!stopped) setError(e.message); }); return () => { stopped = true; }; }, []);
  const change = (key, value) => { setDraft(p => ({ ...p, [key]: value })); setSimulation(null); setNotice(''); };
  async function perform(fn) { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  function simulate(includeDraft) { perform(async () => {
    const r = await policyApi.simulate({ text, role, source, destination, applicationId: draft.applicationId, ...(includeDraft ? { draft: { ...draft, isActive: true, entityTypes: draft.entityTypes.filter(Boolean) }, ...(editing ? { replacingId: editing } : {}) } : {}) });
    setSimulation(r.data);
  }); }
  async function save(event) { event.preventDefault(); perform(async () => {
    const savedDraft = { ...draft, entityTypes: draft.entityTypes.filter(Boolean) };
    if (editing) await policyApi.updatePolicy(editing, savedDraft); else await policyApi.createPolicy(savedDraft);
    setPolicies((await policyApi.getPolicies()).data.policies); setNotice(draft.isActive ? 'Rule saved and active.' : 'Draft rule saved, disabled.');
    setDraft(defaults); setEditing(null);
  }); }
  return <div className="page-pane governance-workspace">
    {admin && <a href="/approved-applications.html">Approved applications</a>}
    {error && <p className="gateway-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <section className="glass-card document-card"><h2>Enforced policy rules</h2><p>Lower priority numbers run first. Rules match role, channel, destination, detected entity types and fused risk. Credentials always block; personal data always receives protection.</p>
      <div className="table-scroll"><table className="cyber-table"><thead><tr><th>Priority</th><th>Rule</th><th>Scope</th><th>Action</th><th>Risk range</th><th>Status</th>{admin && <th>Manage</th>}</tr></thead><tbody>{policies.map(p => <tr key={p._id}><td>{p.priority}</td><td>{p.name}<small className="block-text">{p.entityTypes?.join(', ') || 'Any entity type'}{p.minOccurrences > 1 && ` (at least ${p.minOccurrences} of one type)`}</small></td><td>{p.targetRole || 'All'} · {p.source || 'All'} · {p.destination || 'All'} {p.applicationId}</td><td>{p.action}</td><td>{p.minRiskScore}–{p.maxRiskScore}</td><td>{p.isActive ? 'Active' : 'Disabled'}</td>{admin && <td><button className="btn-secondary" disabled={busy} onClick={() => { setEditing(p._id); setDraft(ruleFields(p)); setSimulation(null); }}>Edit</button></td>}</tr>)}</tbody></table></div>
    </section>
    {admin && <section className="glass-card document-card"><h2>{editing ? 'Edit rule' : 'Build a rule'}</h2><form onSubmit={save} className="governance-form">
      <label>Rule name<input value={draft.name} maxLength={100} required onChange={e => change('name', e.target.value)} /></label>
      <label>Description<input value={draft.description} maxLength={1000} onChange={e => change('description', e.target.value)} /></label>
      <Select label="Applies to role" value={draft.targetRole} values={['All', ...roles]} onChange={v => change('targetRole', v)} />
      <Select label="Channel" value={draft.source} values={['All', ...sources]} onChange={v => change('source', v)} />
      <Select label="AI destination" value={draft.destination} values={['All', 'local', 'external']} onChange={v => change('destination', v)} />
      <Select label="Action" value={draft.action} values={['ALLOW', 'REDACT', 'BLOCK', 'ESCALATE']} onChange={v => change('action', v)} />
      <label>Application ID (empty for all)<input value={draft.applicationId} onChange={e => change('applicationId', e.target.value)} /></label>
      <label>Minimum occurrences of one selected type<input type="number" min="1" max="10000" value={draft.minOccurrences} onChange={e => change('minOccurrences', Number(e.target.value))} /></label>
      <label>Entity types (comma-separated; empty matches any)<input value={draft.entityTypes.join(', ')} onChange={e => change('entityTypes', e.target.value.split(',').map(v => v.trim().toUpperCase()))} placeholder="EGYPT_NATIONAL_ID, EMAIL_ADDRESS" /></label>
      {['minRiskScore', 'maxRiskScore', 'priority'].map(key => <label key={key}>{({ minRiskScore: 'Minimum risk (0–1)', maxRiskScore: 'Maximum risk (0–1)', priority: 'Priority' })[key]}<input type="number" step={key === 'priority' ? 1 : .01} min="0" max={key === 'priority' ? 10000 : 1} value={draft[key]} onChange={e => change(key, Number(e.target.value))} /></label>)}
      <label className="checkbox-label"><input type="checkbox" checked={draft.requireDlpRedaction} onChange={e => change('requireDlpRedaction', e.target.checked)} />Require redaction</label>
      <label className="checkbox-label"><input type="checkbox" checked={draft.isActive} onChange={e => change('isActive', e.target.checked)} />Activate rule when saved</label>
      <p className="gateway-footnote">Draft simulation tests this rule as active without saving or activating it.</p>
      <div className="document-actions"><button className="btn-primary" disabled={busy}>Save rule</button><button type="button" className="btn-secondary" disabled={busy || !draft.name.trim()} onClick={() => simulate(true)}>Simulate with this draft</button><button type="button" className="btn-secondary" onClick={() => { setDraft(defaults); setEditing(null); }}>New rule</button></div>
    </form></section>}
    <section className="glass-card document-card"><h2>Policy simulator</h2><p>Uses the same detection, risk calculation and decision function as live requests. It does not send to AI, save token originals or create incidents.</p>
      <div className="governance-form"><Select label="Simulated role" value={role} values={roles} onChange={setRole} /><Select label="Simulated channel" value={source} values={sources} onChange={setSource} /><Select label="Simulated destination" value={destination} values={['local', 'external']} onChange={setDestination} /></div>
      <label>Sample content<textarea rows={4} maxLength={20000} value={text} dir="auto" onChange={e => { setText(e.target.value); setSimulation(null); }} /></label>
      <button className="btn-primary" disabled={busy || !text.trim()} onClick={() => simulate(false)}>Test saved rules</button>
      {simulation && <div className="gateway-notice" role="status"><strong>{simulation.action} · {simulation.policyName}</strong><p>{simulation.reason}</p><p>Risk: {simulation.riskScore} · Detectors: {simulation.entityTypes.join(', ') || 'None'}</p>{simulation.protectedText && <pre className="document-preview" dir="auto">{simulation.protectedText}</pre>}</div>}
    </section>
  </div>;
}
