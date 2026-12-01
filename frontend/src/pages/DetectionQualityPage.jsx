import React, { useEffect, useState } from 'react';
import { ErrorState, LoadingState } from '../components/PageFeedback';
import { endpointApi } from '../services/apiClient';
import { useLocale } from '../components/Locale';
export default function DetectionQualityPage() {
  const [report, setReport] = useState(null), [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => { let disposed = false; setError(''); endpointApi.quality().then(r => { if (!disposed) setReport(r.data); }).catch(e => { if (!disposed) setError(e.message); }); return () => { disposed = true; }; }, [retry]);
  if (error) return <ErrorState message={error} onRetry={() => setRetry(value => value + 1)} />;
  if (!report) return <LoadingState label="Loading detection-quality results…" />;
  return <DetectionQualityResults report={report} />;
}

export function DetectionQualityResults({ report }) {
  const { t, locale } = useLocale();
  const number = value => Number.isFinite(value) ? value.toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB') : '—';
  const percent = value => Number.isFinite(value) ? (value * 100).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB', { maximumFractionDigits: 1 }) + '%' : '—';
  return <div className="page-pane"><section className="glass-card document-card">
    <h2>{t('Labeled detection test results')}</h2>
    <p>{t('Saved synthetic Arabic/English evaluation. This is not live monitoring or a population accuracy estimate.')}</p>
    <p>{t('Samples')}: {number(report.samples)} · {t('Checked at')}: {new Date(report.generatedAt).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}</p>
    <p>{t('Contextual Arabic model')}: {t(report.contextualArabicConfigured ? 'Configured' : 'Not configured')}</p>
    <div className="endpoint-metrics">{[['Correct detections', number(report.true_positives)], ['Extra detections', number(report.false_positives)], ['Missed sensitive spans', number(report.missed_entities)], ['Precision', percent(report.precision)], ['Recall', percent(report.recall)], ['Median scan time', number(report.latencyMs.median) + ' ms']].map(([label, value]) => <div key={label}><span>{t(label)}</span><strong>{value}</strong></div>)}</div>
    <p>{t('Exact matches require the correct type and text position. Precision describes correct detections; recall describes how many labeled fields were found.')}</p>
    <p>{t('95th percentile')}: {number(report.latencyMs.p95)} ms · {t('Maximum')}: {number(report.latencyMs.maximum)} ms</p>
  </section><section className="glass-card document-card"><h2>{t('Language groups')}</h2><div className="table-scroll"><table className="cyber-table"><thead><tr>{['Sample group', 'Samples', 'Correct', 'Extra', 'Missed'].map(label => <th scope="col" key={label}>{t(label)}</th>)}</tr></thead><tbody>{report.languageGroups.map(g => <tr key={g.language}><th scope="row">{t(g.language)}</th><td>{number(g.samples)}</td><td>{number(g.tp)}</td><td>{number(g.fp)}</td><td>{number(g.fn)}</td></tr>)}</tbody></table></div></section>
    <section className="glass-card document-card"><h2>{t('Cases that need improvement')}</h2>{report.failures.length ? <ul>{report.failures.map(f => <li key={f.sample}><bdi>{f.sample}</bdi>: {t('Missed')}: {number(f.missed_entities)} · {t('Extra')}: {number(f.false_positives)} {f.challenge ? t('(challenge case)') : ''}</li>)}</ul> : <p>{t('No failed samples in this run.')}</p>}
    <p>{t('Reports contain identifiers and counts only. OCR, website coverage and unseen documents require separate evaluation.')}</p></section></div>;
}
