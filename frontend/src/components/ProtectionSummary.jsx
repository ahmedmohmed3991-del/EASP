import React from 'react';
import { useLocale } from './Locale';
import ProtectionEvidence from './ProtectionEvidence';

export default function ProtectionSummary({ result }) {
  const { t } = useLocale();
  const count = result.inputEntityCount ?? result.inputEntities?.length ?? 0;
  const types = result.entityTypes || [...new Set((result.inputEntities || []).map(row => row.type))];
  return <><div className="protection-summary">
    <div><span>{t('Sensitive fields detected')}</span><strong>{count}</strong></div>
    <div><span>{t('AI delivery')}</span><strong>{t(result.forwarded ? 'Attempted' : 'Not sent')}</strong></div>
    <div><span>{t('Reply protection')}</span><strong>{t(result.outputProtection?.inspected ? 'Inspected' : 'No released reply')}</strong></div>
    {result.classification?.label && <div><span>{t('Classification')}</span><strong>{t(result.classification.label)} · {t(result.classification.destination === 'external' ? 'external destination' : 'local destination')}</strong></div>}
    {!!types.length && <p className="protection-types">{types.map(type => <span key={type}>{type.replaceAll('_', ' ')}</span>)}</p>}
  </div><ProtectionEvidence result={result} /></>;
}
