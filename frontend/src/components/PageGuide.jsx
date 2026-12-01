import React from 'react';
import { useLocale } from './Locale';

const guides = {
  'protection-scope': ['Choose the channel you use.', 'Review its limits before sharing sensitive information.', 'Check service health if an inspection fails.'],
  'secure-chat': ['Write a message or choose a suggested task.', 'Optionally check it first. Sending always runs a fresh inspection.', 'Read the checked reply; open protection details when needed.'],
  'prompt-scanner': ['Paste the text you want to inspect, or try a sample.', 'Select Inspect text to check it against your security policies.', 'Review the decision and protected text. This tool does not send to AI.'],
  'voice-deepfake': ['Choose a supported audio recording.', 'Keep the default analysis settings unless you need a specific pitch comparison.', 'Review the findings and their limitations before taking action.'],
  'approvals': ['Find a submission that is eligible for review.', 'Check its protected preview and the approval expiry.', 'An approved submission is inspected again before delivery.'],
  'live-activity': ['Watch recent security events as they arrive.', 'Pause updates to read an event without the list moving.', 'Use Incident desk to investigate blocked requests.'],
  'endpoint-devices': ['Check which devices are online and reporting.', 'Choose a device to see its recent file inspections.', 'Open a linked incident to investigate a blocked file.'],
  'detection-quality': ['Review the saved test run and its date.', 'Compare correct, extra and missed detections.', 'Use the listed failures to understand where detection needs improvement.'],
  'evaluation-lab': ['Choose the evaluation you want to run.', 'Start the run and wait for its results.', 'Compare findings with earlier runs; unavailable results are not passes.'],
  'platform-metrics': ['Review the current security summary.', 'Refresh to load the latest available measurements.', 'Open Incident desk or Live activity to investigate the details.'],
  'incident-desk': ['Filter by status or severity to find relevant cases.', 'Open a case and review its evidence and timeline.', 'Record your findings before resolving or dismissing it.'],
  'audit-chain': ['Browse the most recent recorded actions.', 'Use verification to check the integrity of the audit chain.', 'Refresh to see new records. Existing records cannot be edited here.'],
  'policy-engine': ['Review the active rules and their priority.', 'Use the simulator to check an example without sending it to AI.', 'Administrators can save policy changes after reviewing their impact.'],
  'system-status': ['Check whether the application services are reachable.', 'Refresh after reconnecting or restarting a service.', 'If a service stays unavailable, share its details with your administrator.'],
  'account-security': ['Check whether authenticator protection is enabled.', 'Follow the setup instructions in your authenticator app.', 'Keep your recovery codes somewhere private and accessible.'],
  'team-settings': ['Review the destinations and retention settings.', 'Save only the changes your team needs.', 'Create an invitation to give a teammate the appropriate role.'],
  demo: ['Follow the four guided steps in order.', 'Use only the fictional examples provided.', 'Review each outcome before moving to the next step.'],
};

export default function PageGuide({ page }) {
  const { t } = useLocale();
  return <details className="page-guide" key={page}><summary>{t('How to use this page')}</summary><ol>{(guides[page] || []).map(step => <li key={step}>{t(step)}</li>)}</ol></details>;
}
