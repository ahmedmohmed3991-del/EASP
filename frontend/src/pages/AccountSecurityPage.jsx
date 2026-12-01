import React, { useEffect, useState } from 'react';
import { mfaApi, setAuthToken, setCurrentUser, downloadBlob } from '../services/apiClient';
import { useLocale } from '../components/Locale';
export default function AccountSecurityPage({ onUserChanged }) {
  const { t } = useLocale();
  const [status, setStatus] = useState(null), [password, setPassword] = useState(''), [otp, setOtp] = useState('');
  const [setup, setSetup] = useState(null), [codes, setCodes] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  useEffect(() => { let live = true; mfaApi.status().then(res => { if (live) setStatus(res.data); }).catch(err => { if (live) setError(err.message); }); return () => { live = false; }; }, []);
  async function act(action) {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await mfaApi.action(action, password, otp);
      if (action === 'setup') setSetup(res.data);
      else {
        setAuthToken(res.token); setCurrentUser(res.user); onUserChanged(res.user);
        setStatus({ enabled: res.data.enabled, fresh: res.data.enabled }); setSetup(null); setPassword(''); setOtp('');
        setCodes(res.data.recoveryCodes || null); setNotice(t('Account security updated.'));
      }
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <div className="page-pane feature-stack"><section className="glass-card feature-card">
    <h2>{t('Authenticator protection')}</h2><p>{t('Add Nuvora to an authenticator app. Once enabled, sign-in requires your password and a one-time code. Privileged changes require verification within the last five minutes.')}</p>
    <p role="status">{status ? t(status.enabled ? 'MFA enabled' : 'MFA not enabled') : t('Loading…')}</p>
    <label className="feature-field">{t('Current password')}<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
    {setup && <div className="gateway-notice"><p>{t('In your authenticator, choose Enter setup key. Use this key and time-based codes:')}</p><code className="protected-preview" dir="ltr">{setup.secret}</code><p>{t('Setup expires in ten minutes. Keep the key private.')}</p></div>}
    {(setup || status?.enabled) && <label className="feature-field">{t('Authenticator or recovery code')}<input autoComplete="one-time-code" dir="ltr" value={otp} maxLength={40} onChange={e => setOtp(e.target.value)} /></label>}
    <div className="feature-actions">
      {status && !status.enabled && <button className="btn-primary" disabled={busy || !password || (setup && !otp)} onClick={() => act(setup ? 'enable' : 'setup')}>{t(setup ? 'Confirm and enable MFA' : 'Set up authenticator')}</button>}
      {status?.enabled && <><button className="btn-primary" disabled={busy || !password || !otp} onClick={() => act('verify')}>{t('Verify sensitive actions')}</button><button className="btn-secondary" disabled={busy || !password || !otp} onClick={() => act('disable')}>{t('Disable MFA')}</button></>}
    </div>
    {error && <p className="gateway-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
  </section>
  {codes && <section className="glass-card feature-card"><h2>{t('Save your recovery codes')}</h2><p>{t('Each recovery code works once. These codes are shown only now; store them privately before leaving this page.')}</p><pre className="protected-preview" dir="ltr">{codes.join('\n')}</pre><button className="btn-secondary" onClick={() => downloadBlob(new Blob([codes.join('\n')], { type: 'text/plain' }), 'Nuvora-private-recovery-codes.txt')}>{t('Download recovery codes')}</button></section>}
  </div>;
}
