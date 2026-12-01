# Focused UX corrections — 2026-10-23

## Findings and corrections

- Protection coverage omitted voice. Added a voice row in English and Arabic: recordings produce model signals and text-risk checks; automatic selection prefers installed XLS-R, but deployments can select RawNet2. The result identifies the model actually used. Explicitly states that independent Arabic voice accuracy is unestablished and recommends verification through a trusted contact for sensitive requests.
- Inspection evidence previously displayed the same missing-reply status for previews, blocked inputs and withheld replies. It now explains why a preview has no generated reply, when a request did not reach the model, and when the model received a request but the reply was withheld. Each state provides a relevant next action.
- Missing input-inspection flags previously appeared as a confirmed stop before inspection. Incomplete receipts now say the inspection was not recorded. Unknown delivery remains unknown; it never becomes an assertion that nothing was sent.

## Files

- `frontend/src/pages/ProtectionScopePage.jsx`
- `frontend/src/components/ProtectionEvidence.jsx`
- `frontend/src/locales/expert-upgrades.ar.json`
- `frontend/tests/protectionEvidence.test.js`

## Validation

- `npm test` in `frontend`: 21 passed, 0 failed.
- `npm run build`: succeeded; existing advisory about a JavaScript bundle larger than 500 kB remains.
- Added focused rendering checks covering preview, pre-delivery block, post-delivery withholding (Arabic), and unknown receipt flags/delivery. Existing Arabic coverage test now checks the voice limitation.
- Used local UI/UX Pro Max guidance for error recovery/clear next actions and the testing skill for focused behavior checks.

## Limits

This is a focused copy/status correction. No browser interaction, screen-reader session, live voice accuracy evaluation or external benchmark was performed by this task. Model-selection statements are grounded in the current local detector factory and integration notes, not a live health check. The underlying receipt schema records released reply inspection only; it cannot prove that a withheld reply was never scanned, so its generic status remains carefully worded. Voice components and feedback were left to their assigned owners.
