import React, { useEffect, useState } from 'react';
import { incidentApi } from '../services/apiClient';
import { useLocale } from './Locale';
export default function IncidentOperations({ currentUser }) {
  const { t } = useLocale();
  const [data, setData] = useState(null), [groups, setGroups] = useState([]), [error, setError] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  useEffect(() => { let stopped = false; Promise.all([incidentApi.operations(), incidentApi.groups()]).then(([o, g]) => { if (!stopped) { setData(o.data); setGroups(g.data); } }).catch(e => { if (!stopped) setError(e.message); }); return () => { stopped = true; }; }, []);
  async function save(e) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { const { criticalMinutes, highMinutes, mediumMinutes, lowMinutes, webhookEnabled } = data.settings; await incidentApi.saveOperations({ criticalMinutes, highMinutes, mediumMinutes, lowMinutes, webhookEnabled }); setNotice('Settings saved. Deadlines apply when a case is first scheduled.'); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <details className="glass-card document-card"><summary>{t('Response deadlines, notifications and related cases')}</summary>
    {error && <p role="alert" className="gateway-error">{error}</p>}{notice && <p role="status">{t(notice)}</p>}
    {data && <><p>{t('Overdue open cases are escalated automatically. Notifications contain identifiers, severity and status only. Webhook delivery is disabled until configured and enabled.')}</p>
      <form onSubmit={save} className="governance-form">{['criticalMinutes', 'highMinutes', 'mediumMinutes', 'lowMinutes'].map(key => <label key={key}>{t(key)}<input type="number" min="5" max="43200" value={data.settings[key]} disabled={busy || currentUser.role !== 'Administrator'} onChange={e => setData(d => ({ ...d, settings: { ...d.settings, [key]: Number(e.target.value) } }))} /></label>)}
        <label><input type="checkbox" checked={data.settings.webhookEnabled} disabled={busy || !data.webhookConfigured || currentUser.role !== 'Administrator'} onChange={e => setData(d => ({ ...d, settings: { ...d.settings, webhookEnabled: e.target.checked } }))} />{t('Enable webhook notifications')}</label>
        {!data.webhookConfigured && <p>{t('No webhook destination is configured on this server.')}</p>}
        {currentUser.role === 'Administrator' && <button className="btn-secondary" disabled={busy}>{t('Save response settings')}</button>}
      </form><p>{t('Recent notification deliveries')}: {data.notifications.map(n => `${n.kind}: ${n.status} (${n.attempts})`).join(' · ') || t('None')}</p></>}
    <h3>{t('Related case groups in the last 24 hours')}</h3><p>{t('Cases are grouped by account, device, category and source. Individual evidence remains separate.')}</p>
    <ul>{groups.map((g, i) => <li key={i}>{g._id.category} · {g._id.source} · {g.count} {t('cases')} · {g.open} {t('open')} · <code>{String(g._id.deviceId || g._id.userId || '').slice(-8)}</code></li>)}</ul>
  </details>;
}
