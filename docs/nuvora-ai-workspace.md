# Nuvora AI workspace

Open **Nuvora AI** in the sidebar. **Chat** provides conversations, voice input, draft inspection and cybersecurity task starters. **Documents** provides document inspection, protected model delivery, text/receipt exports, OCR maps and existing PDF redaction tools. The separate Document protection sidebar item has been removed.

Switching modes preserves drafts and document results. Saved conversations and retention settings are under **Saved conversations and privacy settings**. Document results remain session-only and are not saved as conversation context. Scanning remains mandatory before document delivery, and delivery runs a fresh server inspection. Exporting protected text does not sanitize the original attachment.

## Project cybersecurity skills

These are development-agent workflows in `.agents/skills`, not executable features or model training:

| Skill | Coverage |
| --- | --- |
| `nuvora-app-security` | Authentication, authorization, API/upload security and browser boundaries |
| `nuvora-ai-dlp-security` | Gateway, prompt injection, redaction, OCR and output protection |
| `nuvora-dependency-security` | Dependency advisories, supply chain and deployment configuration |
| `nuvora-incident-response` | Incident investigation, phishing triage and evidence preservation |
| `differential-review` | Security regressions, changed-code review and impact analysis |

The four Nuvora skills are original project-specific instructions. Differential Review is copied unchanged from [Trail of Bits](https://github.com/trailofbits/skills/tree/442fc9d6c89b1e937e6f7a477e7071ea75fcbea4/plugins/differential-review/skills/differential-review), pinned to commit `442fc9d6c89b1e937e6f7a477e7071ea75fcbea4`. Its CC BY-SA 4.0 license is included. Discovery used [skills.sh](https://www.skills.sh/trailofbits/skills): Differential Review showed 7.7K installs; the source repository had 7,505 stars when checked on 2026-10-13. These metrics are discovery signals, not a security guarantee.

## Static vetting

All five installed folders passed skill validation. The third-party skill's eight files were read, including its asset and license. No executable helpers, auto-run hooks, MCP servers, network code or escaping symlinks are installed. Instructions may request local shell/read/write operations when invoked; user authorization and repository rules still apply. Optional upstream agents are not included; use supported local capabilities or direct analysis for those steps.

The security scanner flagged the dependency skill's sentence about keeping credentials out of source control and reporting only key names. Manual review confirmed it prohibits revealing values and requests no exfiltration. Other installed skills produced no scanner findings. No audited third-party scripts were executed. Other discovered skills/plugins were not installed.

## Application AI

`backend/src/services/assistantInstructions.js` provides concise Nuvora AI guidance for secure code, phishing, data protection, threat modeling, dependencies and incident response. It asks for evidence, uncertainty, remediation and verification. The backend does not dynamically load external skill files into model instructions. Existing DLP/policy/output enforcement remains responsible for protection.

This improves guidance and usability; it does not add autonomous scanners, train a model or verify every AI answer. The configured model/provider remains the existing one.

## Verification

- Frontend: 10 tests passed; production build passed.
- Backend: 10 security-header/CORS checks and 63 regression/security tests passed.
- Browser: `frontend/tools/verify-ai-workspace.cjs` passed with synthetic API fixtures. Checks cover merged navigation, task starters, scan-before-send, delivery controls, draft/file preservation, unsupported files, Arabic RTL, mobile overflow and absence of draft/document text in browser storage.
- Screenshots: `docs/previews/nuvora-ai-workspace.png` and `docs/previews/nuvora-ai-mobile-ar.png` were visually inspected.

Browser tests use fixtures; backend tests separately exercise gateway enforcement and HTTP transport against a test-owned provider. No live model answer-quality evaluation was performed.
