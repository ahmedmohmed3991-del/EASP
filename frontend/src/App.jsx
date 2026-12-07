import Icon from './components/Icon';
import PageGuide from './components/PageGuide';
import { PageBoundary } from './components/PageFeedback';
import React, { useState, useEffect, useRef } from 'react';
import { authApi, getCurrentUser, setCurrentUser, setAuthToken, getAuthToken } from './services/apiClient';
import LoginPage from './pages/LoginPage.jsx';
import PromptScannerPage from './pages/PromptScannerPage.jsx';
import VoiceDeepfakePage from './pages/VoiceDeepfakePage.jsx';
import IncidentDeskPage from './pages/IncidentDeskPage.jsx';
import AuditLogPage from './pages/AuditLogPage.jsx';
import PolicyGovernancePage from './pages/PolicyGovernancePage.jsx';
import PlatformMetricsPage from './pages/PlatformMetricsPage.jsx';
import SystemStatusPage from './pages/SystemStatusPage.jsx';
import NuvoraAiPage from './pages/NuvoraAiPage.jsx';
import LiveActivityPage from './pages/LiveActivityPage.jsx';
import TeamSettingsPage from './pages/TeamSettingsPage.jsx';
import AcceptInvitePage from './pages/AcceptInvitePage.jsx';
import EndpointDevicesPage from './pages/EndpointDevicesPage.jsx';
import DetectionQualityPage from './pages/DetectionQualityPage.jsx';
import ApprovalsPage from './pages/ApprovalsPage.jsx';
import EvaluationLabPage from './pages/EvaluationLabPage.jsx';
import AccountSecurityPage from './pages/AccountSecurityPage.jsx';
import DemoPage from './pages/DemoPage.jsx';
import DocumentSharingPage from './pages/DocumentSharingPage.jsx';
import AssistantDrawer from './components/AssistantDrawer.jsx';
import ProtectionScopePage from './pages/ProtectionScopePage.jsx';
import useWorkspaceNavigation from './components/useWorkspaceNavigation';
import { LocaleProvider, LanguageSwitch, useLocale } from './components/Locale';

export default function App() {
  return <LocaleProvider>{import.meta.env.DEV && import.meta.env.VITE_TEAM_DEVELOPMENT === 'true' && <div role="status" style={{ padding: '8px 16px', background: '#5a3b00', color: '#fff' }}>TEAM DEVELOPMENT — ردود المحادثة تجريبية، فحص DLP بالقواعد فقط، موديلات الصوت غير محمّلة.</div>}<Workspace /></LocaleProvider>;
}
function Workspace() {
  const { t, locale } = useLocale();
  const [assistantOpen, setAssistantOpen] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('assistant') === '1');
  const [sharingContext, setSharingContext] = useState(null);
  const [documentsContext, setDocumentsContext] = useState(null);
  const [handoff, setHandoff] = useState(null);
  const [inviteToken, setInviteToken] = useState(() => typeof window === 'undefined' ? null : new URLSearchParams(window.location.hash.slice(1)).get('invite'));
  const [currentUser, setLocalCurrentUser] = useState(getCurrentUser());
  const demoEnabled = import.meta.env.DEV === true || import.meta.env.VITE_ENABLE_DEMO_ACCOUNTS === 'true';
  const [route, setActiveTab] = useWorkspaceNavigation(currentUser?.role, demoEnabled);
  const activeTab = route.tab;
  const initialIncidentId = route.incidentId;
  const [menuOpen, setMenuOpen] = useState(false);
  const [navSearch, setNavSearch] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const pageHeading = useRef(null);
  const assistantLauncher = useRef(null);
  const previousTab = useRef(activeTab);
  useEffect(() => {
    if (!currentUser) return;
    const shortcut = event => {
      if (!event.repeat && event.altKey && event.shiftKey && event.code === 'KeyN') {
        event.preventDefault(); setAssistantOpen(value => !value);
      }
    };
    window.addEventListener('keydown',shortcut);
    return () => window.removeEventListener('keydown',shortcut);
  }, [currentUser]);

  useEffect(() => {
    if (previousTab.current === activeTab) return;
    previousTab.current = activeTab;
    pageHeading.current?.focus();
  }, [activeTab]);

  useEffect(() => {
    // Restore the authenticated workspace session.
    const token = getAuthToken();
    const user = getCurrentUser();
    if (token && user) {
      setLocalCurrentUser(user);
    }

    const onAuthLogout = () => {
      setSharingContext(null); setDocumentsContext(null); setHandoff(null); setAssistantOpen(false);
      setLocalCurrentUser(null);
    };
    window.addEventListener('auth:logout', onAuthLogout);
    return () => window.removeEventListener('auth:logout', onAuthLogout);
  }, []);

  const handleLoginSuccess = (user) => {
    setLocalCurrentUser(user);
    setActiveTab('secure-chat');
  };

  const handleLogout = async () => {
    if (logoutBusy) return;
    setLogoutBusy(true); setLogoutError('');
    try {
      await authApi.logout();
      setSharingContext(null); setDocumentsContext(null); setHandoff(null); setAssistantOpen(false);
      setAuthToken(null); setCurrentUser(null); setLocalCurrentUser(null);
    } catch (err) { setLogoutError(err.message); }
    finally { setLogoutBusy(false); }
  };

  if (inviteToken) return <AcceptInvitePage token={inviteToken} onDone={() => setInviteToken(null)} />;
  if (!currentUser) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  const role = currentUser.role || 'Employee';
  const isAnalystOrAdmin = ['Analyst', 'Administrator'].includes(role);
  const isAdmin = role === 'Administrator';

  const pages = {
    'protection-scope': ['Protection coverage', 'Understand what each channel protects and where review is still needed.', 'shield'],
    'demo': ['Graduation demo', 'Present four guided security scenarios using fictional data.', 'shield'],
    'document-sharing': ['Document sharing', 'Choose a recipient, inspect the release and verify the exported version.', 'shield'],
    'approvals': ['Submission reviews', 'Review policy exceptions and use approved submissions.', 'policy'],
    'evaluation-lab': ['Evaluation lab', 'Measure detection quality with repeatable security tests.', 'chart'],
    'account-security': ['Account security', 'Protect sign-in and sensitive actions with an authenticator.', 'lock'],
    'endpoint-devices': ['Devices and files', 'Follow automatic file inspections and device health.', 'shield'],
    'detection-quality': ['Detection quality', 'Review measured results and missed cases from labeled samples.', 'chart'],
    'team-settings': ['Team and settings', 'Manage invitations, browser destinations and retention.', 'policy'],
    'secure-chat': ['Nuvora AI', 'Chat, work with documents and get cybersecurity guidance in one protected workspace.', 'chat'],
    'live-activity': ['Live activity', 'Follow real gateway requests and security decisions across your team.', 'pulse'],
    'prompt-scanner': ['Prompt security', 'Inspect sensitive data and social engineering signals before sharing a prompt.', 'prompt'],
    'voice-deepfake': ['Voice intelligence', 'Analyze voice authenticity, acoustic signals, and social engineering risk.', 'voice'],
    'incident-desk': ['Incident desk', 'Investigate security events and coordinate your response.', 'incident'],
    'audit-chain': ['Audit trail', 'Trace security decisions and verify the integrity of the ledger.', 'audit'],
    'policy-engine': ['Policy governance', 'Review the rules that guide security decisions across the platform.', 'policy'],
    'platform-metrics': ['Security overview', 'A consolidated view of incident telemetry and model evaluations.', 'chart'],
    'system-status': ['System health', 'Monitor connectivity across your security infrastructure.', 'pulse']
  };
  const page = pages[activeTab];
  const matchesNav = tab => `${t(pages[tab][0])} ${t(pages[tab][1])} ${pages[tab][0]}`.toLocaleLowerCase().includes(navSearch.trim().toLocaleLowerCase());
  const navItem = (tab, label) => matchesNav(tab) ? (
    <button className={`nav-btn ${activeTab === tab ? 'active' : ''}`}
      aria-current={activeTab === tab ? 'page' : undefined}
      title={t(pages[tab][1])}
      onClick={() => { setActiveTab(tab); setMenuOpen(false); setNavSearch(''); }}>
      <Icon name={pages[tab][2]} /><span>{t(label)}</span>
    </button>
  ) : null;

  return (
    <div className="app-container">
      <a className="skip-link" href="#workspace" onClick={event => { event.preventDefault(); document.getElementById('workspace')?.focus(); }}>{t("Skip to workspace")}</a>
      <aside className="sidebar">
        <div className="brand-title"><span className="brand-mark"><img src="/nuvora.svg" alt="" /></span><div>Nuvora<span className="brand-caption">{t("AI SECURITY PLATFORM")}</span></div></div>
        <button className="mobile-menu-btn" aria-expanded={menuOpen} aria-controls="workspace-navigation" onClick={() => setMenuOpen(!menuOpen)}><Icon name="menu" />{t("Menu")}</button>
        <nav id="workspace-navigation" className={`nav-links ${menuOpen ? 'is-open' : ''}`} aria-label={t('Main navigation')}>
          <div className="nav-search"><label className="visually-hidden" htmlFor="nav-search">{t('Find a tool')}</label><Icon name="search" /><input id="nav-search" type="search" value={navSearch} onChange={e => setNavSearch(e.target.value)} placeholder={t('Find a tool')} />{navSearch && <button type="button" onClick={() => setNavSearch('')}>{t('Clear')}</button>}</div>
          {navSearch && !Object.keys(pages).filter(key => !['live-activity','endpoint-devices','detection-quality','evaluation-lab','platform-metrics','incident-desk','audit-chain','policy-engine'].includes(key) || isAnalystOrAdmin).filter(key => key !== 'team-settings' || isAdmin).filter(key => key !== 'demo' || demoEnabled).some(matchesNav) && <p className="nav-no-results" role="status">{t('No tools match. Try another word.')}</p>}
          <div className="nav-section-label">{t("Analysis workspace")}</div>
          {navItem('secure-chat', 'Nuvora AI')}
          {demoEnabled && navItem('demo', 'Graduation demo')}
          {navItem('prompt-scanner', 'Prompt security')}
          {navItem('voice-deepfake', 'Voice intelligence')}
          {navItem('document-sharing', 'Document sharing')}
          {navItem('approvals', 'Submission reviews')}
          {isAnalystOrAdmin && <>
            <div className="nav-section-label">{t("Security operations")}</div>
            {navItem('live-activity', 'Live activity')}
            {navItem('endpoint-devices', 'Devices and files')}
            {navItem('detection-quality', 'Detection quality')}
            {navItem('evaluation-lab', 'Evaluation lab')}
            {navItem('platform-metrics', 'Security overview')}
            {navItem('incident-desk', 'Incident desk')}
            {navItem('audit-chain', 'Audit trail')}
            {navItem('policy-engine', 'Policy rules')}
          </>}
          <div className="nav-section-label">{t("Platform")}</div>
          {navItem('protection-scope', 'Protection coverage')}
          {navItem('system-status', 'System health')}
          {navItem('account-security', 'Account security')}
          {isAdmin && navItem('team-settings', 'Team and settings')}
        </nav>
        <div className="sidebar-footer">
          <div className="user-profile-badge">
            <span className="user-avatar">{(currentUser.name || currentUser.email || 'U').slice(0, 1).toUpperCase()}</span>
            <div className="user-details"><strong>{currentUser.name || currentUser.email}</strong><span>{currentUser.email}</span></div>
          </div>
          <span className={`role-pill role-${role.toLowerCase()}`}>{t(role)}</span>
          <button className="logout-btn" disabled={logoutBusy} onClick={handleLogout} title={t('End your server sessions')}><Icon name="logout" />{t(logoutBusy ? 'Logging outâ€¦' : 'Log out')}</button>
          {logoutError && <p className="gateway-error" role="alert">{t(logoutError)}</p>}
        </div>
      </aside>
      <div className="workspace-shell">
        <header className="workspace-topbar"><span>{t('Workspace')} <span className="breadcrumb-separator">/</span> <strong>{t(page[0])}</strong></span><LanguageSwitch /><span className="workspace-label"><Icon name="lock" />{t('Enterprise AI security')}</span></header>
        <main className={`main-content ${activeTab === 'secure-chat' ? 'chat-main-content' : ''}`} id="workspace" tabIndex={-1}>
          <header className={activeTab === 'secure-chat' ? 'visually-hidden' : 'page-heading'}><div><span className="eyebrow">Nuvora / {t('SECURITY WORKSPACE')}</span><h1 ref={pageHeading} tabIndex={-1}>{t(page[0])}</h1><p>{t(page[1])}</p></div><div className="page-heading-icon"><Icon name={page[2]} /></div></header>
        <PageGuide page={activeTab} />
        <PageBoundary key={activeTab}>
        {activeTab === 'protection-scope' && <ProtectionScopePage />}
        {activeTab === 'document-sharing' && <DocumentSharingPage currentUser={currentUser}
          onContextChange={setSharingContext} handoff={handoff} onHandoff={() => setHandoff(null)} />}
        {activeTab === 'approvals' && <ApprovalsPage currentUser={currentUser} />}
        {activeTab === 'evaluation-lab' && isAnalystOrAdmin && <EvaluationLabPage />}
        {activeTab === 'account-security' && <AccountSecurityPage onUserChanged={setLocalCurrentUser} />}
        {activeTab === 'prompt-scanner' && <PromptScannerPage currentUser={currentUser} />}

        {activeTab === 'demo' && <DemoPage />}
        {activeTab === 'team-settings' && isAdmin && <TeamSettingsPage />}
        {activeTab === 'live-activity' && isAnalystOrAdmin && <LiveActivityPage />}
        {activeTab === 'voice-deepfake' && <VoiceDeepfakePage currentUser={currentUser} />}
        {activeTab === 'incident-desk' && isAnalystOrAdmin && <IncidentDeskPage currentUser={currentUser} initialIncidentId={initialIncidentId} />}
        {activeTab === 'endpoint-devices' && isAnalystOrAdmin && <EndpointDevicesPage currentUser={currentUser} onOpenIncident={id => setActiveTab('incident-desk', id)} />}
        {activeTab === 'detection-quality' && isAnalystOrAdmin && <DetectionQualityPage />}
        {activeTab === 'audit-chain' && isAnalystOrAdmin && <AuditLogPage currentUser={currentUser} />}
        {activeTab === 'policy-engine' && isAnalystOrAdmin && <PolicyGovernancePage currentUser={currentUser} />}
        {activeTab === 'platform-metrics' && isAnalystOrAdmin && <PlatformMetricsPage currentUser={currentUser} />}
        {activeTab === 'system-status' && <SystemStatusPage />}
        </PageBoundary>
        <div hidden={activeTab !== 'secure-chat'}><PageBoundary><NuvoraAiPage onDocumentContext={setDocumentsContext} /></PageBoundary></div>
        </main>
        <button ref={assistantLauncher} type="button" className="ai-chat-launcher" aria-haspopup="dialog" aria-keyshortcuts="Alt+Shift+N"
          aria-label={locale === 'ar' ? 'مساعد Nuvora' : 'Nuvora Assistant'}
          onClick={() => setAssistantOpen(true)}><Icon name="chat" /><span>{locale === 'ar' ? 'مساعد Nuvora' : 'Nuvora Assistant'}</span></button>
        {assistantOpen && <PageBoundary><AssistantDrawer
          context={activeTab === 'document-sharing' ? sharingContext : activeTab === 'secure-chat' ? documentsContext : null}
          onClose={() => { setAssistantOpen(false); requestAnimationFrame(() => assistantLauncher.current?.focus()); }}
          onReview={review => { setHandoff(review); setActiveTab('document-sharing'); setAssistantOpen(false); }} /></PageBoundary>}
        <footer className="workspace-footer"><span>Nuvora Â· AI Data Protection</span><span>Your data. Your AI. Your control.</span></footer>
      </div>
    </div>
  );
}
