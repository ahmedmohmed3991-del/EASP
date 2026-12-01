import React from 'react';
import { useLocale } from './Locale';

export default function ProtectionEvidence({ result }) {
  const { t, locale } = useLocale();
  const evidence = result.protectionEvidence;
  const checkedAt = evidence?.checkedAt ? new Date(evidence.checkedAt) : null;
  const hasReceipt = evidence?.schema === 'nuvora-protection-evidence-v1';
  const stopped = ['BLOCK', 'ESCALATE'].includes(result.action);
  const replyStatus = evidence?.outputDlpInspected === true ? 'Inspected'
    : evidence?.preview === true ? 'Not applicable: preview does not generate a reply'
    : result.forwarded === false ? 'Not applicable: request was not delivered'
    : 'No released reply inspection recorded';
  const nextStep = stopped
    ? result.forwarded === true
      ? 'The request reached the model, but its reply was withheld. Review the decision reason before trying again.'
      : result.forwarded === false
        ? 'The request was stopped before delivery. Review the decision reason and remove sensitive content before trying again.'
        : 'Review the decision reason before trying again. This receipt does not establish whether delivery occurred.'
    : evidence?.preview === true
      ? 'This was a preview. No request was delivered by this inspection. Review the protected text before sending.'
      : evidence?.outputDlpInspected !== true
        ? 'Reply inspection is not confirmed by this receipt. Check the decision and service health before sharing a reply.'
        : null;
  return <details className="decision-details">
    <summary>{t('Inspection evidence and limits')}</summary>
    <p>{t('This receipt describes this inspection. It is not an accuracy score or a guarantee that every sensitive field was found.')}</p>
    {hasReceipt ? <>
      <dl className="evidence-fields">
        <dt>{t('Channel')}</dt><dd>{t(evidence.source)}</dd>
        <dt>{t('Inspection mode')}</dt><dd>{t(evidence.preview ? 'Preview only' : 'Protected delivery request')}</dd>
        <dt>{t('Input DLP check')}</dt><dd>{t(evidence.inputDlpInspected === true ? 'Inspected' : evidence.inputDlpInspected === false ? 'Stopped before DLP inspection' : 'Inspection not recorded')}</dd>
        <dt>{t('Reply DLP check')}</dt><dd>{t(replyStatus)}</dd>
        {checkedAt && Number.isFinite(checkedAt.getTime()) && <><dt>{t('Checked at')}</dt><dd>{checkedAt.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}</dd></>}
        {evidence.generationModel && <><dt>{t('Reply generation model')}</dt><dd><bdi>{evidence.generationModel}</bdi></dd></>}
      </dl>
      {nextStep && <p>{t(nextStep)}</p>}
      <p className="gateway-footnote">{t('Reply generation and sensitive-data detection are separate components.')}</p>
      <details><summary>{t('Technical reference')}</summary><p><bdi>{result.requestId}</bdi></p><p><bdi>{evidence.pipelineRevision}</bdi></p></details>
    </> : <p>{t('This older result has no inspection evidence receipt. Run a fresh inspection to create one.')}</p>}
    <p>{t('Only detected content is protected. Review documents before sharing; OCR, unfamiliar formats and unsupported identifiers can cause misses.')}</p>
  </details>;
}
