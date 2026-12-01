import React from 'react';
import Icon from './Icon';
import { useLocale } from './Locale';

export function LoadingState({ label = 'Loading…' }) {
  const { t } = useLocale();
  return <div className="page-feedback" role="status"><span className="spinner" aria-hidden="true" /><p>{t(label)}</p></div>;
}

export function EmptyState({ title, description, action, onAction }) {
  const { t } = useLocale();
  return <div className="page-feedback empty-state"><Icon name="search" /><h3>{t(title)}</h3><p>{t(description)}</p>{onAction && <button className="btn-secondary" onClick={onAction}>{t(action)}</button>}</div>;
}

export function ErrorState({ message, onRetry }) {
  const { t } = useLocale();
  return <div className="page-feedback error-state" role="alert"><Icon name="incident" /><h3>{t('We could not finish this step')}</h3><p>{t(message)}</p>{onRetry && <button className="btn-secondary" onClick={onRetry}>{t('Try again')}</button>}</div>;
}

export class PageBoundary extends React.Component {
  state = { failed: false, attempt: 0 };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <ErrorState message="This page could not be displayed. Try opening it again." onRetry={() => this.setState(state => ({ failed: false, attempt: state.attempt + 1 }))} />;
    return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
  }
}
