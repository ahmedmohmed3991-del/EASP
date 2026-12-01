import React from 'react';
import { useLocale } from './Locale';

// Renders a single system-status row: label + CONNECTED/DISCONNECTED badge.
export default function StatusRow({ label, connected, loading, detail }) {
  const { t } = useLocale();
  let badgeClass = 'badge badge-loading';
  let badgeText = 'Checking…';

  if (!loading) {
    badgeClass = connected ? 'badge badge-connected' : 'badge badge-disconnected';
    badgeText = connected ? 'Available' : 'Unavailable';
  }

  return (
    <div className="status-row">
      <div className="status-label">{label}</div>
      <div className="status-right">
        <span className={badgeClass}>{t(badgeText)}</span>
        {detail ? <details className="status-detail"><summary>{t('Technical details')}</summary><p dir="auto">{detail}</p></details> : null}
      </div>
    </div>
  );
}
