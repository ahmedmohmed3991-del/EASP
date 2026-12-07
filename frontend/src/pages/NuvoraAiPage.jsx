import React, { useEffect, useState } from 'react';
import Icon from '../components/Icon';
import SecureChatPage from './SecureChatPage';
import DocumentDlpPage from './DocumentDlpPage';
import { useLocale } from '../components/Locale';

export default function NuvoraAiPage({ onDocumentContext }) {
  const { t } = useLocale();
  const [mode, setMode] = useState('chat');
  const [working, setWorking] = useState(false);
  useEffect(() => { if (mode !== 'documents') onDocumentContext?.(null); }, [mode, onDocumentContext]);
  return <div className="nuvora-ai-workspace">
    <div className="ai-mode-switch" role="group" aria-label={t('Choose how to work with AI')}>
      <button className="btn-secondary" aria-pressed={mode === 'chat'} aria-controls="ai-chat-panel" disabled={working} onClick={() => setMode('chat')}><Icon name="chat" />{t('Chat')}</button>
      <button className="btn-secondary" aria-pressed={mode === 'documents'} aria-controls="ai-document-panel" disabled={working} onClick={() => setMode('documents')}><Icon name="audit" />{t('Documents')}</button>
      <span>{t('Ask a question or inspect a document in one protected workspace.')}</span>
    </div>
    <div id="ai-chat-panel" hidden={mode !== 'chat'}><SecureChatPage onActivity={setWorking} onOpenDocuments={() => setMode('documents')} /></div>
    <div id="ai-document-panel" hidden={mode !== 'documents'}><DocumentDlpPage onActivity={setWorking} onContextChange={mode === 'documents' ? onDocumentContext : undefined} /></div>
  </div>;
}
