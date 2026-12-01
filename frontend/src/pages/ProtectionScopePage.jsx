import React from 'react';
import { useLocale } from '../components/Locale';

const channels = [
  ['Protected chat', 'Input, saved context and replies are checked before release.', 'Detection can miss unfamiliar sensitive data. Use placeholders and review the result.'],
  ['Documents and PDF', 'Supported files are inspected; detected PDF regions can be masked before export.', 'OCR can miss fields. A redacted file protects detected or manually masked regions only.'],
  ['Voice analysis', 'Supported recordings are checked for synthetic-voice signals, transcribed and inspected for text risks. Check the result for the model used.', 'Automatic selection prefers installed XLS-R; deployments can use RawNet2. Voice scores are model signals, not proof of identity. Independent Arabic voice accuracy is not established; verify sensitive requests through a trusted contact.'],
  ['Browser extension', 'The protected panel and explicitly enabled website composers use gateway checks.', 'A website may read text while you type. Unsupported composers and a disabled extension are outside protection.'],
  ['Devices and files', 'Selected folders are monitored, with inspection retries and device health.', 'Monitoring is not a system-wide file-transfer block and does not prevent users from stopping the agent.']
];

export default function ProtectionScopePage() {
  const { t } = useLocale();
  return <div className="page-pane">
    <section className="glass-card feature-card"><h2>{t('Know what is protected')}</h2>
      <p>{t('Protection depends on the channel, enabled permissions and available inspection services. These are capability boundaries, not a live service-health report.')}</p>
      <div className="table-scroll"><table className="cyber-table"><thead><tr><th scope="col">{t('Channel')}</th><th scope="col">{t('What it does')}</th><th scope="col">{t('What to review')}</th></tr></thead>
        <tbody>{channels.map(([channel, protection, limit]) => <tr key={channel}><th scope="row">{t(channel)}</th><td>{t(protection)}</td><td>{t(limit)}</td></tr>)}</tbody></table></div>
    </section>
    <section className="glass-card feature-card"><h2>{t('When an inspection fails')}</h2>
      <p>{t('A mandatory inspection failure stops delivery or withholds the reply. Check service health and retry; a failed inspection does not mean the content is safe.')}</p>
      <h3>{t('What is retained')}</h3><p>{t('Saved conversations are encrypted and expire according to their selected retention. Activity and incident records contain metadata; deleting a conversation does not erase all account activity. Avoid putting secrets in analyst notes.')}</p>
      <h3>{t('Reporting a detection mistake')}</h3><p>{t('Use the feedback buttons on a decision. Reports contain metadata only and require analyst review; they do not automatically change rules or train a model.')}</p>
    </section>
  </div>;
}
