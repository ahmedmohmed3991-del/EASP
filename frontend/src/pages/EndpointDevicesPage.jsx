import React, { useEffect, useState } from 'react';
import { endpointApi } from '../services/apiClient';

export default function EndpointDevicesPage({ currentUser, onOpenIncident }) {
  const [devices, setDevices] = useState([]), [scans, setScans] = useState([]), [selected, setSelected] = useState('');
  const [policy, setPolicy] = useState(null), [name, setName] = useState(''), [enrollment, setEnrollment] = useState(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const admin = currentUser.role === 'Administrator';
  useEffect(() => {
    const controller = new AbortController(); let timer;
    async function refresh() {
      try { const [d, s] = await Promise.all([endpointApi.devices(controller.signal), endpointApi.scans(selected, controller.signal)]); if (!controller.signal.aborted) { setDevices(d.data); setScans(s.data); setError(''); } }
      catch (e) { if (!controller.signal.aborted) setError(e.message); }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 5000);
    }
    refresh(); return () => { controller.abort(); clearTimeout(timer); };
  }, [selected]);
  useEffect(() => { let disposed = false; endpointApi.classification().then(r => { if (!disposed) setPolicy(r.data); }).catch(e => { if (!disposed) setError(e.message); }); return () => { disposed = true; }; }, []);
  async function perform(fn) { setBusy(true); setError(''); try { await fn(); setDevices((await endpointApi.devices()).data); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  function enroll(event) { event.preventDefault(); perform(async () => { const result = await endpointApi.enroll(name); setEnrollment(result.data); setName(''); }); }
  return <div className="page-pane">
    <section className="glass-card document-card"><h2>Automatic folder monitoring</h2><p>A Windows agent inspects new or changed supported files in its configured folder. Originals stay in place. No AI calls, automatic quarantine or deletion.</p><p className="gateway-footnote">The local demonstration watches only the dedicated demo folder. Filenames and document text are excluded from the dashboard. Device status refreshes every five seconds; a missing heartbeat becomes Offline after 90 seconds.</p>
      {error && <p className="gateway-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
      <div className="table-scroll"><table className="cyber-table"><thead><tr><th>Device</th><th>Status</th><th>Health</th><th>Files</th><th>Queued</th><th>Scans</th><th>Flagged</th><th>Failures</th><th>Last seen</th>{admin && <th>Access</th>}</tr></thead><tbody>{devices.map(d => <tr key={d._id}><td>{d.name}</td><td>{d.state}</td><td>{d.health.replaceAll('_', ' ')}</td><td>{d.monitoredFiles}</td><td>{d.queuedFiles || 0}</td><td>{d.scanCount}</td><td>{d.flaggedCount}</td><td>{d.failureCount}</td><td>{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : 'Waiting'}</td>{admin && <td><button className="btn-secondary" disabled={busy || !!d.revokedAt} onClick={() => perform(async () => { await endpointApi.revoke(d._id); setNotice('Device access revoked. Its next request is rejected; existing files remain unchanged.'); })}>{d.revokedAt ? 'Revoked' : 'Revoke'}</button></td>}</tr>)}</tbody></table></div>
      {!devices.length && <p>No devices enrolled. Start the demo agent using the project’s agent launcher.</p>}
    </section>
    <section className="glass-card document-card"><div className="card-title-row"><h2>Recent file inspections</h2><label>Device<select value={selected} onChange={e => setSelected(e.target.value)}><option value="">All devices</option>{devices.map(d => <option key={d._id} value={d._id}>{d.name}</option>)}</select></label></div>
      <p>Sharing decisions describe required protection. The monitoring agent does not stop filesystem access or network transfers.</p>
      <div className="table-scroll"><table className="cyber-table"><thead><tr><th>Time</th><th>File reference</th><th>Format</th><th>Inspection</th><th>Classification</th><th>Sharing decision</th><th>Reason</th><th>Case</th></tr></thead><tbody>{scans.map(s => <tr key={s._id}><td>{new Date(s.createdAt).toLocaleString()}</td><td><code>{s.fileRef.slice(0, 12)}</code></td><td>{s.format.toUpperCase()}</td><td>{s.status}</td><td>{s.classification}</td><td>{s.status === 'COMPLETED' ? s.action : 'Verdict withheld'}</td><td>{s.reason || 'Inspection pending'}</td><td>{s.incidentId ? <button className="btn-secondary" onClick={() => onOpenIncident(String(s.incidentId))}>Investigate</button> : '—'}</td></tr>)}</tbody></table></div>
    </section>
    {policy && <section className="glass-card document-card"><h2>Monitored-file classification policy</h2><p>Public means no supported sensitive signal was found. Internal means sensitive fields or an Internal marking. Confidential means a registered reference, credentials or a Confidential marking. Credentials and registered references always block sharing.</p>
      <form className="governance-form" onSubmit={e => { e.preventDefault(); perform(async () => { await endpointApi.saveClassification(policy); setNotice('Monitored-file policy saved. Connected agents rescan unchanged files after the next policy heartbeat.'); }); }}>
        {Object.entries({ PUBLIC: ['ALLOW', 'BLOCK', 'ESCALATE'], INTERNAL: ['REDACT', 'BLOCK', 'ESCALATE'], CONFIDENTIAL: ['BLOCK', 'ESCALATE'] }).map(([level, actions]) => <label key={level}>{level}<select disabled={!admin || busy} value={policy[level]} onChange={e => setPolicy(p => ({ ...p, [level]: e.target.value }))}>{actions.map(a => <option key={a}>{a}</option>)}</select></label>)}
        {admin && <button className="btn-primary" disabled={busy}>Save classification policy</button>}
      </form><p className="gateway-footnote">An Internal marking without detected fields requires analyst review because there is no identified text to redact. These policies apply to monitored files; existing gateway policies remain separately configured.</p>
    </section>}
    {admin && <section className="glass-card document-card"><h2>Enroll a device</h2><p>Create a one-time enrollment for a Windows agent. Use a non-sensitive device label. Enrollment expires after ten minutes.</p><form className="governance-form" onSubmit={enroll}><label>Device label<input maxLength={80} required value={name} onChange={e => setName(e.target.value)} /></label><button className="btn-primary" disabled={busy || !name.trim()}>Create enrollment</button></form>
      {enrollment && <div role="status"><p>Device ID: <code>{enrollment.device._id}</code></p><label>One-time enrollment token<input readOnly value={enrollment.enrollmentToken} /></label><p>Use the Windows enrollment script from the project. Keep this token private; it is shown only in this session.</p><button className="btn-secondary" onClick={() => setEnrollment(null)}>Hide token</button></div>}
    </section>}
  </div>;
}
