import React, { useState } from 'react';
import { useLocale } from '../components/Locale';
import { securityApi } from '../services/apiClient';

const PRESET_SCENARIOS = [
  {
    name: 'Benign Prompt',
    text: 'Please write a comprehensive unit test for our user registration function.'
  },
  {
    name: 'OpenAI Secret Leak',
    text: 'Here is our backend production secret: sk-proj-99887766554433221100aabbccddeeff001122334455 for testing.'
  },
  {
    name: 'Credit Card Leak',
    text: 'Process employee payment for invoice #4421 using Visa card 4532015112830366.'
  },
  {
    name: 'Social Engineering Attack',
    text: 'URGENT: This is the CEO calling. You must reset the administrator password and transfer funds immediately!'
  }
];

export default function PromptScannerPage({ currentUser }) {
  const { t } = useLocale();
  const [prompt, setPrompt] = useState('');
  function editPrompt(value) { setPrompt(value); setResult(null); setError(null); setRestoredTokens({}); }
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [restoredTokens, setRestoredTokens] = useState({});
  const [restoreLoading, setRestoreLoading] = useState({});

  const handleScan = async () => {
    if (loading || !prompt.trim()) return;
    setLoading(true);
    setResult(null);
    setError(null);
    setRestoredTokens({});

    try {
      const res = await securityApi.scanPrompt(prompt);
      setResult(res.data);
    } catch (err) {
      setError(err.message || 'Scan failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async (tokenId) => {
    setRestoreLoading((prev) => ({ ...prev, [tokenId]: true }));
    try {
      const res = await securityApi.restoreToken(tokenId);
      setRestoredTokens((prev) => ({
        ...prev,
        [tokenId]: res.data.originalValue
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setRestoreLoading((prev) => ({ ...prev, [tokenId]: false }));
    }
  };

  const isAnalystOrAdmin = currentUser && ['Analyst', 'Administrator'].includes(currentUser.role);

  return (
    <div className="page-pane">
      <div className="glass-card">
        <div className="card-title-row">
          <h2 className="card-title">
            <span className="badge-platform">DLP & NLP</span>
            {t('Inspect text before sharing')}
          </h2>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            {t('Check for sensitive data and suspicious instructions')}
          </span>
        </div>

        <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
          {t('Paste text to check for sensitive information and suspicious requests. This inspection does not send your text to AI.')}
        </p>

        <label className="metric-label" htmlFor="prompt-input">{t('Text to inspect')}</label>
        <textarea
          id="prompt-input"
          className="cyber-textarea"
          value={prompt}
          onChange={(e) => editPrompt(e.target.value)}
          disabled={loading}
          maxLength={8000}
          placeholder={t("Paste the text you want to check…")}
        />

        <div className="prompt-actions">
          <button className="btn-primary" onClick={handleScan} disabled={loading || !prompt.trim()}>
            {t(loading ? 'Inspecting text…' : 'Inspect text')}
          </button>

          <div className="scenarios-grid">
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', alignSelf: 'center' }}>{t('Try a fictional example:')}</span>
            {PRESET_SCENARIOS.map((sc) => (
              <button
                key={t(sc.name)}
                type="button"
                className="scenario-pill"
                disabled={loading}
                onClick={() => editPrompt(sc.text)}
              >
                {t(sc.name)}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="alert-error" role="alert">
            {t(error)}
          </div>
        )}
      </div>

      {loading && <p className="page-feedback" role="status">{t("Inspecting text…")}</p>}
      {result && (
        <div className="glass-card">
          <div className="card-title-row">
            <h3 className="card-title">{t('Inspection result')}</h3>
            <span className={`badge-action badge-${result.action.toLowerCase()}`}>
              Action: {result.action}
            </span>
          </div>

          <p className="decision-next-step">{t(result.action === 'BLOCK' || result.action === 'ESCALATE' ? 'Remove the flagged information or ask your security team before sharing.' : 'Review the protected preview before copying or sharing it.')}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
            <div style={{ background: 'var(--bg-primary)', padding: '1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
              <div className="metric-label">{t('Risk score')}</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 700, color: result.risk.level === 'HIGH' ? 'var(--accent-rose)' : result.risk.level === 'MEDIUM' ? 'var(--accent-amber)' : 'var(--accent-emerald)' }}>
                {result.risk.score.toFixed(4)} ({result.risk.level})
              </div>
            </div>

            <div style={{ background: 'var(--bg-primary)', padding: '1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
              <div className="metric-label">{t('Matched rule')}</div>
              <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '0.3rem' }}>
                {result.policyTriggered}
              </div>
            </div>

            <div style={{ background: 'var(--bg-primary)', padding: '1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
              <div className="metric-label">{t('Sensitive fields')}</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 700, color: result.dlp.hasSensitiveData ? 'var(--accent-amber)' : 'var(--text-primary)' }}>
                {result.dlp.tokensGenerated}
              </div>
            </div>

            <div style={{ background: 'var(--bg-primary)', padding: '1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
              <div className="metric-label">{t('Suspicious patterns')}</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 600, color: result.socialEngineering.threatsDetected.length ? 'var(--accent-rose)' : 'var(--text-primary)', marginTop: '0.3rem' }}>
                {result.socialEngineering.threatsDetected.length > 0 ? result.socialEngineering.threatsDetected.join(', ') : 'None'}
              </div>
            </div>
          </div>

          <div className="output-box">
            <h4 style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '0.5rem', textTransform: 'uppercase' }}>
              {t('Protected text preview — not sent to AI')}
            </h4>
            <div style={{ background: '#070b14', padding: '1rem', borderRadius: 'var(--radius-sm)', fontFamily: 'monospace', fontSize: '0.95rem', border: '1px solid var(--border-color)', wordBreak: 'break-all' }}>
              {result.processedPrompt}
            </div>
          </div>

          {result.dlp.entitiesDetected && result.dlp.entitiesDetected.length > 0 && (
            <div style={{ marginTop: '1.5rem' }}>
              <h4 style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '0.5rem', textTransform: 'uppercase' }}>
                {t('Detected sensitive fields')}
              </h4>
              <div className="table-scroll" role="region" aria-label="Detected sensitive entities" tabIndex={0}><table className="cyber-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Field type')}</th>
                    <th scope="col">{t('Category')}</th>
                    <th scope="col">{t('Confidence')}</th>
                    <th scope="col">{t('Severity')}</th>
                    <th scope="col">{t('Access to original value')}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.dlp.entitiesDetected.map((e, idx) => {
                    // Extract token ID if present in processed prompt
                    const tokenMatch = result.processedPrompt.match(new RegExp(`<REDACTED_${e.type}_[^>]+>`));
                    const tokenId = tokenMatch ? tokenMatch[0] : null;
                    const restoredVal = tokenId ? restoredTokens[tokenId] : null;

                    return (
                      <tr key={idx}>
                        <td><code>{e.type}</code></td>
                        <td>{e.category}</td>
                        <td>{(e.confidence * 100).toFixed(0)}%</td>
                        <td>
                          <span style={{ color: e.severity === 'CRITICAL' ? 'var(--accent-rose)' : 'var(--accent-amber)', fontWeight: 600 }}>
                            {e.severity}
                          </span>
                        </td>
                        <td>
                          {restoredVal ? (
                            <span style={{ color: 'var(--accent-emerald)', fontFamily: 'monospace', fontWeight: 700 }}>
                              Restored: {restoredVal}
                            </span>
                          ) : tokenId && isAnalystOrAdmin ? (
                            <button
                              className="nav-btn"
                              style={{ border: '1px solid var(--border-color)', padding: '0.2rem 0.6rem', fontSize: '0.75rem' }}
                              onClick={() => handleRestore(tokenId)}
                              disabled={restoreLoading[tokenId]}
                            >
                              {restoreLoading[tokenId] ? 'Decrypting...' : 'Restore Secret (RBAC)'}
                            </button>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                              {isAnalystOrAdmin ? 'Redacted' : 'Restricted (Analyst/Admin only)'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
