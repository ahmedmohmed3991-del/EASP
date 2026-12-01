import Icon from '../components/Icon';
import SignalArtwork from '../components/SignalArtwork';
import React, { useRef, useState } from 'react';
import { authApi, setAuthToken, setCurrentUser } from '../services/apiClient';
import { LanguageSwitch, useLocale } from '../components/Locale';

export default function LoginPage({ onLoginSuccess }) {
  const { t } = useLocale();
  const [otp, setOtp] = useState('');
  const demoEnabled = import.meta.env.DEV === true || import.meta.env.VITE_ENABLE_DEMO_ACCOUNTS === 'true';
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const errorRef = useRef(null);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleLogin = async (e) => {
    if (e) e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await authApi.login(email.trim(), password, otp);
      setAuthToken(res.token);
      setCurrentUser(res.user);
      onLoginSuccess(res.user);
    } catch (err) {
      setError(err.message || 'Authentication failed');
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setLoading(false);
    }
  };

  const selectRole = (userEmail) => {
    setEmail(userEmail);
    setPassword('');
    setError(null);
  };

  return (
    <main className="auth-layout">
      <section className="auth-story" aria-label="About Nuvora">
        <div className="brand-title"><span className="brand-mark"><img src="/nuvora.svg" alt="" /></span><div>Nuvora<span className="brand-caption">{t("AI SECURITY PLATFORM")}</span></div></div>
        <div className="auth-story-copy"><span className="eyebrow">{t("YOUR DATA. YOUR AI. YOUR CONTROL.")}</span><h1>{t("Create with AI.")}<br /><em>{t("Keep control.")}</em></h1><p>{t("Protect messages, documents, and AI responses in one connected workspace.")}</p></div>
        <SignalArtwork />
        <div className="auth-capabilities"><span><Icon name="voice" />{t("Voice analysis")}</span><span><Icon name="shield" />{t("Data protection")}</span><span><Icon name="audit" />{t("Audit visibility")}</span></div>
        <div className="auth-story-footer">Nuvora · AI Data Protection <span>{t("Built for security operations")}</span></div>
      </section>
      <section className="auth-panel"><div className="auth-wrapper">
      <LanguageSwitch />
      <div className="auth-header"><span className="eyebrow">{t("ACCESS YOUR WORKSPACE")}</span><h2>{t("Welcome back.")}</h2><p>{t("Sign in to your Nuvora account to continue.")}</p></div>

      {error && (
        <div id="login-error" ref={errorRef} tabIndex={-1} role="alert" className="gateway-error">
          {t(error)}
        </div>
      )}

      <form onSubmit={handleLogin} aria-busy={loading}>
        <div className="input-group">
          <label htmlFor="login-email">{t("Enterprise email")}</label>
          <input
            id="login-email"
            name="email"
            spellCheck={false}
            disabled={loading}
            aria-describedby={error ? 'login-error' : undefined}
            autoComplete="username"
            type="email"
            className="cyber-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="input-group">
          <label htmlFor="login-password">{t("Password")}</label>
          <input
            id="login-password"
            autoComplete="current-password"
            type={showPassword ? 'text' : 'password'}
            name="password"
            disabled={loading}
            className="cyber-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button type="button" className="btn-secondary password-visibility" aria-controls="login-password" aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{t(showPassword ? 'Hide password' : 'Show password')}</button>
        </div>

        <details className="login-mfa"><summary>{t('Use an authenticator or recovery code')}</summary><div className="input-group"><label htmlFor="login-otp">{t('Authenticator or recovery code (if enabled)')}</label><input id="login-otp" name="otp" className="cyber-input" autoComplete="one-time-code" spellCheck={false} disabled={loading} dir="ltr" value={otp} maxLength={40} onChange={e => setOtp(e.target.value)} /></div></details>
        <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: '0.5rem' }} disabled={loading}>
          {loading ? t("Authenticating...") : t("Sign In to Nuvora")}<Icon name="arrow" />
        </button>
      </form>

      {demoEnabled ? <div style={{ marginTop: '2rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.25rem' }}>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', marginBottom: '0.75rem' }}>{t("Demo workspace · Choose an account and enter its password")}</p>
        <div className="role-switcher-grid">
          <button
            type="button"
            className="role-switch-btn"
            onClick={() => selectRole('employee@easp.local')}
          >{t("Employee")}</button>
          <button
            type="button"
            className="role-switch-btn"
            onClick={() => selectRole('analyst@easp.local')}
          >{t("Analyst (SOC)")}</button>
          <button
            type="button"
            className="role-switch-btn"
            onClick={() => selectRole('admin@easp.local')}
          >{t("Administrator")}</button>
        </div>
      </div> : <p className="auth-footnote">{t('New to Nuvora? Ask your administrator for an invitation. Your account email is in the invitation.')}</p>}
      <p className="auth-footnote"><Icon name="lock" />{t("Authorized access to your security workspace")}</p>
      </div></section>
    </main>
  );
}
