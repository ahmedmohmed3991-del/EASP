import React, { useState, useEffect, useCallback } from 'react';
import { metricsApi } from '../services/apiClient';
import deliveryEvidence from '../../../docs/evaluation/delivery-latest.json';

export default function PlatformMetricsPage({ currentUser }) {
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await metricsApi.getMetrics();
      setMetrics(res.data);
    } catch (err) {
      setError(err.message || 'Failed to load platform metrics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics]);

  return (
    <div className="page-pane">
      <div className="glass-card">
        <div className="card-title-row">
          <h2 className="card-title">
            <span className="badge-platform">TELEMETRY</span>
            Security telemetry &amp; model evaluations
          </h2>
          <button className="btn-secondary" onClick={fetchMetrics} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh Metrics'}
          </button>
        </div>

        <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
          Live incident counts appear above the saved diagnostic results. Evaluation scope and remaining detection gaps are shown with each result.
        </p>

        {error && (
          <div className="alert-error" role="alert">
            {error}
          </div>
        )}

        {/* Top SOC KPIs */}
        <div className="metrics-grid telemetry-kpis">
          <div className="glass-card" style={{ padding: '1rem', textAlign: 'center', background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Total Incidents</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--accent-primary)', marginTop: '0.25rem' }}>
              {metrics?.totalIncidents ?? (loading ? '...' : 'Unavailable')}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>Recorded in Database</div>
          </div>

          <div className="glass-card" style={{ padding: '1rem', textAlign: 'center', background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Blocked Attacks</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--danger-color)', marginTop: '0.25rem' }}>
              {metrics?.actionBreakdown?.BLOCK ?? (loading ? '...' : 'Unavailable')}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>Enforced by Policy</div>
          </div>

          <div className="glass-card" style={{ padding: '1rem', textAlign: 'center', background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Redacted Events</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--warning-color)', marginTop: '0.25rem' }}>
              {metrics?.actionBreakdown?.REDACT ?? (loading ? '...' : 0)}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>AES-256 Protected</div>
          </div>

          <div className="glass-card" style={{ padding: '1rem', textAlign: 'center', background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Mean Threat Score</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '0.25rem' }}>
              {metrics?.averageRiskScore !== undefined ? `${(metrics.averageRiskScore * 100).toFixed(1)}%` : '0.0%'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>Across All Incidents</div>
          </div>
        </div>

        {/* Operational Distributions */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '1.5rem', marginBottom: '1.5rem' }}>
          <div className="glass-card">
            <h3 style={{ fontSize: '1rem', marginBottom: '0.75rem' }}>Incidents by Severity</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
              {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((sev) => {
                const count = metrics?.severityBreakdown?.[sev] || 0;
                const total = metrics?.totalIncidents || 1;
                const pct = ((count / total) * 100).toFixed(0);
                return (
                  <div key={sev}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.2rem' }}>
                      <span className={`pill-badge pill-${sev.toLowerCase()}`}>{sev}</span>
                      <span>{count} ({pct}%)</span>
                    </div>
                    <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{
                        width: `${pct}%`,
                        height: '100%',
                        background: sev === 'CRITICAL' ? 'var(--danger-color)' : sev === 'HIGH' ? '#f87171' : sev === 'MEDIUM' ? 'var(--warning-color)' : 'var(--success-color)'
                      }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="glass-card">
            <h3 style={{ fontSize: '1rem', marginBottom: '0.75rem' }}>Incidents by Threat Category</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
              {metrics?.categoryBreakdown && Object.keys(metrics.categoryBreakdown).length > 0 ? (
                Object.entries(metrics.categoryBreakdown).map(([cat, cnt]) => (
                  <div key={cat} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.4rem 0.6rem', background: 'rgba(0,0,0,0.2)', borderRadius: '4px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>{cat}</span>
                    <span style={{ fontWeight: 600, color: 'var(--accent-primary)' }}>{cnt}</span>
                  </div>
                ))
              ) : (
                <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '1rem' }}>
                  No category telemetry available.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Academic Model Verification Matrix (Phase 13 / Proposal Compliance) */}
        <div className="glass-card" style={{ borderLeft: '4px solid var(--accent-primary)' }}>
          <h3 style={{ fontSize: '1.05rem', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            Saved delivery evaluation — 13 October 2026
          </h3>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            These are saved, scoped evaluation results. They are separate from live activity and do not establish real-world accuracy.
          </p>

          <div className="table-scroll" role="region" aria-label="PlatformMetrics data table" tabIndex={0}>
            <table className="cyber-table">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
                  <th scope="col" style={{ padding: '0.5rem' }}>Subsystem</th>
                  <th scope="col" style={{ padding: '0.5rem' }}>Evaluation scope</th>
                  <th scope="col" style={{ padding: '0.5rem' }}>Empirical Result</th>
                  <th scope="col" style={{ padding: '0.5rem' }}>Latency</th>
                  <th scope="col" style={{ padding: '0.5rem' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '0.65rem 0.5rem', fontWeight: 600 }}>DLP patterns and Arabic NER</td>
                  <td style={{ padding: '0.65rem 0.5rem', color: 'var(--text-secondary)' }}>120 publisher-labeled synthetic texts</td>
                  <td style={{ padding: '0.65rem 0.5rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                    {deliveryEvidence.pii.fully_covered}/{deliveryEvidence.pii.expected_spans} annotated spans fully covered
                  </td>
                  <td style={{ padding: '0.65rem 0.5rem', fontFamily: 'monospace' }}>{(deliveryEvidence.pii.latency.p95_ms / 1000).toFixed(3)} s (p95)</td>
                  <td style={{ padding: '0.65rem 0.5rem' }}>
                    <span className="pill-badge pill-escalate">GAPS FOUND</span>
                  </td>
                </tr>

                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '0.65rem 0.5rem', fontWeight: 600 }}>RawNet2 voice baseline</td>
                  <td style={{ padding: '0.65rem 0.5rem', color: 'var(--text-secondary)' }}>60 official curated audio samples</td>
                  <td style={{ padding: '0.65rem 0.5rem', color: 'var(--warning-color)' }}>
                    {deliveryEvidence.voice.confusion.fp}/20 genuine falsely flagged; {deliveryEvidence.voice.confusion.fn}/40 spoof missed
                  </td>
                  <td style={{ padding: '0.65rem 0.5rem', fontFamily: 'monospace' }}>{(deliveryEvidence.voice.latency.p95_ms / 1000).toFixed(3)} s (p95)</td>
                  <td style={{ padding: '0.65rem 0.5rem' }}>
                    <span className="pill-badge pill-escalate">EXPERIMENTAL</span>
                  </td>
                </tr>

                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '0.65rem 0.5rem', fontWeight: 600 }}>English social keyword rules</td>
                  <td style={{ padding: '0.65rem 0.5rem', color: 'var(--text-secondary)' }}>80 synthetic variants of 20 situations</td>
                  <td style={{ padding: '0.65rem 0.5rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                    Micro F1: {deliveryEvidence.social.micro.f1.toFixed(3)}; not human-reviewed
                  </td>
                  <td style={{ padding: '0.65rem 0.5rem', fontFamily: 'monospace' }}>{deliveryEvidence.social.latency.p95_ms.toFixed(2)} ms (p95)</td>
                  <td style={{ padding: '0.65rem 0.5rem' }}>
                    <span className="pill-badge pill-escalate">HEURISTIC</span>
                  </td>
                </tr>

                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                  <td style={{ padding: '0.65rem 0.5rem', fontWeight: 600 }}>Phase 2 XGBoost + SHAP Explainability</td>
                  <td style={{ padding: '0.65rem 0.5rem', color: 'var(--text-secondary)' }}>Independent validation pending</td>
                  <td style={{ padding: '0.65rem 0.5rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                    No validated benchmark
                  </td>
                  <td style={{ padding: '0.65rem 0.5rem', fontFamily: 'monospace' }}>Not measured</td>
                  <td style={{ padding: '0.65rem 0.5rem' }}>
                    <span className="pill-badge pill-escalate">UNVERIFIED</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div style={{ marginTop: '0.75rem', padding: '0.5rem 0.75rem', background: 'rgba(0,0,0,0.2)', borderRadius: '4px', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            <strong>Evidence limits:</strong> Policy decisions do not certify model correctness. RawNet2 checkpoint mapping is verified; calibration and real-world reliability remain unestablished. The unverified CNN is inactive.
          </div>
        </div>
      </div>
    </div>
  );
}
