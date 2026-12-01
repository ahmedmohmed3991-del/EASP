# Nuvora product upgrade

The product brand is now **Nuvora**, chosen by the project owner. The site, login, browser extension, incident reports and newly enrolled authenticator labels use the name. Existing EASP account emails, database names, launchers, extension identity, tokens and integration routes remain compatible. This change does not register a business name or domain.

## Protected AI chat

- Start with a summary, email or explanation task.
- Choose a balanced, brief or detailed answer. Only three fixed server instructions are allowed; users cannot supply a system prompt through this control.
- Choose **Check before sending** to inspect the draft without a model call. The protected preview shows detected field counts and types. Editing clears it.
- **Send securely** always rescans the current message under current policies. A preview is not an approval or reusable grant.
- Copy the inspected reply; expand **Delivered request** to see what reached the model. Ctrl/Cmd + Enter sends; Enter alone creates a new line.
- Replies are inspected in full before display. Messages remain independent; this upgrade does not add conversational model memory or change the installed model.

## Document inspection

Choose a file or drop one into the upload area. Scan first, review field counts/types and extraction method, then copy/download protected text or send freshly inspected extracted text to AI. Task starters support summaries, action items and plain-language explanations.

**Download scan receipt** creates a JSON record of the request ID, decision, format, extraction method, counts and entity types. It excludes text, AI replies, filenames and original sensitive values. It is a convenience export, not a digitally signed compliance certificate.

Existing limits remain: 2 MB, 18,000 extracted characters, TXT/CSV/PDF/DOCX/PNG/JPEG; Arabic/English OCR supports images and up to six scanned PDF pages. Export creates protected text and does not sanitize the original PDF or Word document. Automatic detection can miss sensitive content.

## Extension 1.3

The extension adds response styles, task starters, draft preview, connection checks with timestamps, protection summaries, protected-text copy, document receipts and **Clear workspace**. The connection check confirms configured model availability, not a guarantee of DLP coverage. Every actual send still performs inspection.

Download the updated ZIP from Document protection. For an existing unpacked installation, replace the extracted files and click **Reload** in `chrome://extensions` or `edge://extensions`; reopen the panel and reload enabled website tabs. The manifest key and extension ID are unchanged.

The side panel controls the gateway request and reply path. Website adapters still cover recognized send actions only, and direct attachments remain stopped there. Websites may read typed content before sending; live provider layouts need manual verification.

## Run

Use the existing desktop shortcut or `Start EASP.cmd`. The name on the site is Nuvora. Open http://localhost:3080 and use your existing accounts.

## Verification

Backend and extension tests cover authenticated preview routes, no provider call or token-original persistence during previews, fresh policy checks on sends, response-style validation, content clearing and private scan receipts. Real Chrome checks cover login, draft preview, editing invalidation, an actual model reply, document redaction and receipt download, Arabic/mobile layout and the actual loaded extension. Screenshots are in `docs/previews/nuvora-*.png`.

Verified on 11 October 2026: 67 backend checks, 9 frontend checks and 9 extension checks passed (85 total); the frontend build and real browser workflow passed. The local application was restarted with the updated backend and remains available on port 3080.
