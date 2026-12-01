# Nuvora feature upgrades

Implemented and verified locally on 11 October 2026. Start the application with **Start EASP.cmd**, then open http://localhost:3080. These changes extend the earlier upgrade guide.

## Features and how to use them

| Feature | Where to use it | Behavior and limits |
| --- | --- | --- |
| Saved conversations | Secure AI chat | Create, search, reopen and delete protected conversations. Choose retention of 1–90 days when creating a conversation. Stored messages are encrypted and owner-only. Up to six recent exchanges and 10,000 characters are checked again against current protection rules before providing context to the model. |
| PDF redaction export | Document protection → Export redacted PDF | Preview detected regions, add extra rectangles and download a newly flattened PDF. Automatic masks cannot be removed. Export repeats inspection and removes the original text layer, metadata and interactive content. Limit: 2 MB, six pages. Review every page because OCR and detection can miss information. |
| Decision explanations and feedback | Chat/document results → Why this decision? | See the matched rule and safer-writing guidance; report false alarms or missed data. Analysts review metadata-only feedback in the evaluation workspace. |
| Regional detection | Existing chat, document and endpoint scans | Adds structurally checked Egyptian national ID candidates, Unicode digits and labeled Arabizi names, addresses and passwords. Structural checks do not establish that an identity is genuine. |
| Multilingual similarity review | Administrator → Confidential references | Register an existing reference for local embedding comparison; try candidate text and review advisory alerts. Encrypted vectors use a pinned multilingual model. Similarity remains experimental and does not change allow/block decisions. |
| Endpoint reliability | Endpoint devices and monitoring configuration | Policy changes trigger rescanning of unchanged files. Failed delivery survives restart with a persistent retry journal containing no document contents. Queue counts appear in device health. Selected subfolders and Windows startup are optional. |
| Incident operations | Incident desk | Severity-based deadlines, overdue escalation, related-case groups and a persistent notification outbox. Analysts can manage deadlines; administrators configure defaults and notification settings. Grouping preserves individual cases. |
| Evaluation upgrades | Evaluation lab | Upload independent labeled JSON cases, compare runs on identical datasets, inspect exact-entity precision/recall and challenge OCR results, and queue labeled WAV batches. Voice batches accept up to ten files, 5 MB each and 25 MB combined. Audio and filenames are not retained in evaluation results. |

## Optional configuration

External notifications are disabled until an administrator enables them and the server has `INCIDENT_WEBHOOK_URL` and `INCIDENT_WEBHOOK_SECRET` configured. Use a public HTTPS receiver and a signing secret of at least 32 characters. Notifications carry incident metadata only, with signed payloads and stable event IDs for deduplication. No external receiver was configured or contacted during this upgrade.

From the project directory, select existing subfolders relative to the agent's monitored folder:

```powershell
.\configure-agent-monitoring.ps1 -Port 3080 -SelectedSubfolders 'Reports','Research'
```

Optional Windows startup can be enabled with `-EnableStartup` and removed with `-DisableStartup`. These switches preserve the selected folder configuration unless `-SelectedSubfolders` is supplied. Neither startup nor extra folders were enabled automatically.

The local similarity model is installed. Docker builds can opt in through `ENABLE_SIMILARITY=true` and the configured read-only model mount. Docker configurations were validated, but images were not rebuilt or deployed during this work.

## Verification

- Backend fast checks: 72 passed; frontend checks: nine passed; production frontend build passed.
- Live feature and upgrade workflows: 18 passed across the two suites. After the final conversation-role and PDF-download fixes, the upgrade suite was rerun: all ten passed.
- Python regional/gateway/document checks: 14 passed; endpoint-agent checks: six passed.
- Real browser checks passed for model conversation memory, reopening/deletion, PDF preview and nonempty download, Arabic at mobile and landscape widths, evaluation and incident settings.
- Independent PDF verification confirmed the synthetic email was absent from OCR output, ordinary page text remained visible, masked pixels were black and the exported file had no source text layer or metadata.
- Three synthetic similarity examples are recorded in [similarity-sample-results.json](similarity-sample-results.json). They are smoke tests, not a population accuracy estimate. Voice-batch workflow tests use controlled model responses and do not establish voice-detection accuracy.

Screenshots: [conversations](previews/upgrade-conversations.png), [Arabic mobile PDF review](previews/upgrade-pdf-ar-mobile.png), [evaluation](previews/upgrade-evaluation.png), [incident operations](previews/upgrade-incidents.png).
