import React, { useEffect, useState } from 'react';
import { incidentApi } from '../services/apiClient';
export default function IncidentTimeline({ id }) {
  const [timeline, setTimeline] = useState(null), [error, setError] = useState('');
  useEffect(() => { const controller = new AbortController(); let timer; setTimeline(null); setError('');
    async function refresh() { try { const r = await incidentApi.timeline(id, controller.signal); if (!controller.signal.aborted) { setTimeline(r.data); setError(''); } } catch (e) { if (!controller.signal.aborted) setError(e.message); } if (!controller.signal.aborted) timer = setTimeout(refresh, 5000); }
    refresh(); return () => { controller.abort(); clearTimeout(timer); };
  }, [id]);
  return <section className="incident-timeline"><h4>Investigation timeline</h4>{error && <p role="alert">{error}</p>}{timeline ? <><ol>{timeline.events.map((e, i) => <li key={i}><time>{new Date(e.at).toLocaleString()}</time> <strong>{e.action}</strong> · {e.detail} {e.source && <small>({e.source})</small>}</li>)}</ol><h4>Related activity</h4><p>{timeline.correlation}. These are correlations, not proof of malicious intent. The view shows a bounded set of retained events.</p>{timeline.related.length ? <ul>{timeline.related.map((e, i) => <li key={i}>{new Date(e.at).toLocaleString()} · {e.source} · {e.action} · {e.entityTypes.join(', ') || 'No detected fields'} · request {e.requestId.slice(0, 12)}</li>)}</ul> : <p>No related activity in this window.</p>}</> : !error && <p>Loading timeline…</p>}</section>;
}
