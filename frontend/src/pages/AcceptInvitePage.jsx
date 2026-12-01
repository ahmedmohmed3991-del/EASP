import React, { useState } from 'react';
import { governanceApi } from '../services/apiClient';
export default function AcceptInvitePage({ token, onDone }) {
  const [username, setUsername] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  async function accept(event) {
    event.preventDefault(); setBusy(true); setError('');
    try { await governanceApi.acceptInvite({ token, username, password }); setDone(true); setPassword(''); window.history.replaceState(null, '', window.location.pathname); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <main className="document-card glass-card invite-entry"><h1>Join your Nuvora team</h1><p>Your invitation sets your email and role. Choose a username and a new password.</p>{error && <p className="gateway-error" role="alert">{error}</p>}{done ? <><p role="status">Account created. Sign in with your invited email.</p><button className="btn-primary" onClick={onDone}>Go to sign in</button></> : <form onSubmit={accept}><label>Username<input value={username} minLength={3} maxLength={50} required onChange={e => setUsername(e.target.value)} autoComplete="username" /></label><label>Password<input type="password" value={password} minLength={12} maxLength={72} required onChange={e => setPassword(e.target.value)} autoComplete="new-password" /></label><button className="btn-primary" disabled={busy}>{busy ? 'Creating account…' : 'Accept invitation'}</button></form>}</main>;
}
