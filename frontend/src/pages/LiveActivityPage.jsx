import React, { useEffect, useState } from 'react';
import { gatewayApi, governanceApi } from '../services/apiClient';
import Icon from '../components/Icon';

export default function LiveActivityPage() {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [paused, setPaused] = useState(false);
  const [alerts, setAlerts] = useState([]);
  useEffect(() => {
    if (paused) return;
    let stopped = false, timer;
    const controller = new AbortController();
    async function refresh() {
      try {
        const [response, repeated] = await Promise.all([gatewayApi.events(controller.signal), governanceApi.alerts(controller.signal)]);
        if (!stopped) { setEvents(response.data.events); setAlerts(repeated.data.alerts); setError(''); setUpdatedAt(new Date()); }
      } catch (err) { if (!stopped) setError(err.message); }
      finally { if (!stopped) timer = setTimeout(refresh, 3000); }
    }
    refresh();
    return () => { stopped = true; clearTimeout(timer); controller.abort(); };
  }, [paused]);
  const requests = new Map();
  for (const event of events) if (!requests.has(event.requestId)) requests.set(event.requestId, event);
  const latest = [...requests.values()];
  const protectedCount = new Set(events.filter(e => ['INPUT_REDACTED', 'OUTPUT_REDACTED'].includes(e.stage)).map(e => e.requestId)).size;
  return <div className="page-pane">
    <div className="glass-card gateway-banner"><div><span className="eyebrow">LIVE SECURITY OPERATIONS</span><h2>Watch protection happen</h2><p>Chat, document, browser extension and endpoint scan activity, refreshed every three seconds.</p></div><button className="btn-secondary" onClick={() => setPaused(value => !value)}>{paused ? 'Resume updates' : 'Pause updates'}</button></div>
    <div className="gateway-stats">
      {[[latest.length, 'Requests in recent activity'], [protectedCount, 'Requests with data replaced'], [latest.filter(e => ['INPUT_BLOCKED', 'OUTPUT_BLOCKED'].includes(e.stage)).length, 'Blocked sharing decisions'], [latest.filter(e => e.stage === 'ERROR').length, 'Failed requests']].map(([value, label]) => <div className="glass-card" key={label}><strong>{value}</strong><span>{label}</span></div>)}
    </div>
    {error && <div className="gateway-error" role="alert">Updates interrupted: {error}. Previously loaded activity may be stale.</div>}
    {!!alerts.length && <section className="glass-card document-card"><h2>Repeated blocked attempts</h2>{alerts.map(alert => <article key={alert.userId} className="gateway-notice"><strong>{alert.username} · {alert.count} blocked requests in {alert.windowMinutes} minutes</strong><p>{alert.description}</p><p>Related cases: {alert.incidentIds.join(', ')}</p><p>Detectors: {alert.entityTypes.join(', ')}</p></article>)}</section>}
    <section className="glass-card">
      <div className="card-title-row"><h2 className="card-title"><Icon name="pulse" /> Activity stream</h2><span className="gateway-feed-status">{paused ? 'Paused' : error ? 'Disconnected' : updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Connecting…'}</span></div>
      <p className="gateway-footnote">Latest 100 events. Counts describe this window. Prompts, replies and secret values are excluded.</p>
      {!events.length && <div className="gateway-empty"><Icon name="pulse" /><h3>{updatedAt ? 'Waiting for the first request' : 'Loading activity'}</h3><p>Have a teammate open Secure AI chat on another device. Their request will appear here automatically.</p></div>}
      <div className="gateway-event-list">{events.map(event => <article className="gateway-event" key={event._id}>
        <div className="gateway-event-time"><time dateTime={event.timestamp}>{new Date(event.timestamp).toLocaleTimeString()}</time><small>{event.requestId.slice(0, 8)}</small></div>
        <div><div className="gateway-message-header"><strong>{event.username}</strong><span className={`gateway-action action-${event.action.toLowerCase()}`}>{event.action}</span></div><p>{event.reason}</p><small>{(event.source || 'CHAT').replaceAll('_', ' ')} · {event.stage.replaceAll('_', ' ')} · {event.source === 'ENDPOINT_AGENT' ? 'Local inspection' : event.destination === 'local' ? 'Local model' : 'External provider'} · {event.model}</small>
          {!!event.entityTypes.length && <div className="gateway-entities">{event.entityTypes.map(type => <span key={type}>{type.replaceAll('_', ' ')}</span>)}</div>}</div>
        <span className="gateway-event-duration">{(event.durationMs / 1000).toFixed(1)}s</span>
      </article>)}</div>
    </section>
  </div>;
}
