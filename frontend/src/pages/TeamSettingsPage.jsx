import React, { useEffect, useState } from 'react';
import { governanceApi } from '../services/apiClient';
import ConfidentialReferences from './ConfidentialReferences';

export default function TeamSettingsPage() {
  const [settings, setSettings] = useState(null), [invites, setInvites] = useState([]), [error, setError] = useState('');
  const [email, setEmail] = useState(''), [role, setRole] = useState('Employee'), [link, setLink] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { let stopped = false; Promise.all([governanceApi.settings(), governanceApi.invites()]).then(([s, i]) => { if (!stopped) { setSettings(s.data); setInvites(i.data); } }).catch(e => { if (!stopped) setError(e.message); }); return () => { stopped = true; }; }, []);
  async function perform(fn) { setBusy(true); setError(''); setNotice(''); try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function save(event) { event.preventDefault(); perform(async () => {
    const { browserEnabled, approvedDomains, blockedDomains, activityRetentionDays, tokenRetentionHours } = settings;
    setSettings((await governanceApi.saveSettings({ browserEnabled, approvedDomains: approvedDomains.filter(Boolean), blockedDomains: blockedDomains.filter(Boolean), activityRetentionDays, tokenRetentionHours })).data);
    setNotice('Settings saved. Retention applies to new records; existing expiry times stay unchanged. Extension users must sync and opt into destination blocking.');
  }); }
  async function invite(event) { event.preventDefault(); perform(async () => {
    const created = (await governanceApi.createInvite({ email, role })).data;
    setLink(`${window.location.origin}/#invite=${created.token}`); setEmail('');
    setInvites((await governanceApi.invites()).data); setNotice('Invitation created for 72 hours. Share the link with the intended teammate; it is shown only now.');
  }); }
  return <div className="page-pane">
    <ConfidentialReferences />
    {error && <p className="gateway-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <section className="glass-card document-card"><h2>Approved browser destinations</h2><p>List approved AI services and explicitly blocked domains. The extension can block the listed domains and their subdomains after the user enables destination blocking. It does not scan unrelated website traffic.</p>
      {settings && <form onSubmit={save} className="governance-form">
        <label className="checkbox-label"><input type="checkbox" checked={settings.browserEnabled} onChange={e => setSettings(s => ({ ...s, browserEnabled: e.target.checked }))} />Publish destination blocking policy</label>
        {['approvedDomains', 'blockedDomains'].map(key => <label key={key}>{key === 'approvedDomains' ? 'Approved domains' : 'Blocked domains'} (comma-separated)<input value={settings[key].join(', ')} onChange={e => setSettings(s => ({ ...s, [key]: e.target.value.toLowerCase().split(',').map(d => d.trim()) }))} placeholder="example-ai.com" /></label>)}
        <label>Activity retention (days, 1–365)<input type="number" min="1" max="365" value={settings.activityRetentionDays} onChange={e => setSettings(s => ({ ...s, activityRetentionDays: Number(e.target.value) }))} /></label>
        <label>Encrypted token retention (hours, 1–168)<input type="number" min="1" max="168" value={settings.tokenRetentionHours} onChange={e => setSettings(s => ({ ...s, tokenRetentionHours: Number(e.target.value) }))} /></label>
        <p className="gateway-footnote">Retention covers activity events and reversible token mappings. Incident records and the append-only audit chain are retained. No retroactive purge runs when you save these settings.</p>
        <button className="btn-primary" disabled={busy}>Save settings</button>
      </form>}
    </section>
    <section className="glass-card document-card"><h2>Invite a teammate</h2><form onSubmit={invite} className="governance-form"><label>Email<input type="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label><label>Role<select value={role} onChange={e => setRole(e.target.value)}><option>Employee</option><option>Analyst</option></select></label><button className="btn-primary" disabled={busy}>Create invitation</button></form>
      {link && <label>Invitation link (share privately)<input readOnly value={link} onFocus={e => e.target.select()} /></label>}
      <div className="table-scroll"><table className="cyber-table"><thead><tr><th>Email</th><th>Role</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead><tbody>{invites.map(i => <tr key={i._id}><td>{i.email}</td><td>{i.role}</td><td>{new Date(i.expiresAt).toLocaleString()}</td><td>{i.revokedAt ? 'Revoked' : i.usedAt ? 'Used' : i.claimedAt ? 'Consumed' : new Date(i.expiresAt) < new Date() ? 'Expired' : 'Pending'}</td><td><button className="btn-secondary" disabled={busy || i.usedAt || i.revokedAt} onClick={() => perform(async () => { await governanceApi.revokeInvite(i._id); setInvites((await governanceApi.invites()).data); setLink(''); })}>Revoke</button></td></tr>)}</tbody></table></div>
    </section>
    <section className="glass-card document-card"><h2>Shared HTTPS deployment</h2><p>The deployment package includes a TLS reverse proxy, private service networking, invitation-only registration and encrypted backup tooling. Hosting and domain setup are pending; this workspace remains local.</p></section>
  </div>;
}
