import React, { useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useLocale } from './Locale';

function CodeBlock({ children }) {
  const { t } = useLocale();
  const code = useRef(null);
  const [status, setStatus] = useState('');
  async function copy() {
    try { await navigator.clipboard.writeText(code.current.textContent); setStatus('Copied'); }
    catch { setStatus('Copy unavailable. Select the reply text to copy it.'); }
  }
  return <div className="reply-code"><div className="reply-code-toolbar"><span>{t('Code')}</span><button type="button" className="btn-secondary" onClick={copy}>{t('Copy code')}</button></div><pre ref={code} dir="ltr" tabIndex={0}>{children}</pre><span role="status">{t(status)}</span></div>;
}

// Only checked reply text reaches this renderer. Never execute HTML or load remote images.
const components = {
  pre: CodeBlock,
  a: ({ children }) => <span className="reply-link-text">{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h3>{children}</h3>,
  table: ({ children }) => <div className="table-scroll" tabIndex={0}><table>{children}</table></div>,
};

export default function FormattedReply({ text }) {
  return <div className="formatted-reply" dir="auto"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={components}>{text || ''}</Markdown></div>;
}
