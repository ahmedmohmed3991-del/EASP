# Nuvora Protected AI — version 1.3

The EASP project now uses the Nuvora product brand. Existing gateway URLs, account emails, extension ID and stored destination rules remain compatible.

New in 1.3: draft inspection without AI delivery, task starters, a connection check with timestamp, protection summaries, protected-text copy, document scan receipts and Clear workspace. Previews never authorize delivery; every send is freshly inspected. Receipts exclude document text, filenames and original matched values.

Reload the unpacked extension in Chrome/Edge after replacing its files, then reopen the panel and reload protected website tabs. The downloadable ZIP contains the same updated source.

# EASP Protected AI extension

Chrome and Edge (Manifest V3, Chrome 116+). It provides a protected side panel: authenticated AI chat, importing selected page text on demand, document inspection, and protected text export.

## Install

1. Start EASP with `Start EASP.cmd` (http://localhost:3080). Docker uses http://localhost:3081.
2. Download the extension from Document protection, then extract the ZIP into a permanent folder. Alternatively use this `browser-extension` folder directly.
3. Open `chrome://extensions` or `edge://extensions`, turn on Developer mode, and select **Load unpacked**. Choose the folder containing `manifest.json`.
4. Pin EASP Protected AI to the toolbar and click it to open the side panel.
5. Set the gateway address and sign in with an existing EASP account. The packaged manifest public key keeps the extension ID stable and the backend permits exactly that origin.
6. For another device on your LAN, use the host's current LAN address with port 3080 or 3081. HTTP is for the trusted local demo; use HTTPS for a shared deployment. Grant access only to your own gateway.

## Demo

- On a regular webpage, highlight text, click **Import selected text**, then **Send securely**. Browser internal pages and some embedded frames cannot be imported.
- Send synthetic `password=DemoOnly_Extension123!`. Delivery is blocked and an analyst sees an incident with a linked request ID.
- Upload a synthetic TXT/CSV, PDF, DOCX, PNG or JPEG. **Scan only** makes no model call. After inspection, **Send protected text** resubmits the original file for fresh server inspection plus your instruction.
- Open Live activity in an analyst session to see DOCUMENT or BROWSER EXTENSION events. Event records omit raw content and filenames.

## Scope and storage

The panel scans content you submit there. Website protection additionally modifies the supported composer on websites you explicitly enable. Selection import uses temporary active-tab permission only after a click. Additional gateway hosts and external website adapters require explicit optional permission.

The gateway origin, destination policy and blocking preference are saved to local extension storage. The authentication token is held in trusted-context `chrome.storage.session`, cleared on sign-out or browser restart. Passwords are never saved. Prompts, selected text, replies and documents stay in the panel's temporary memory; original files are uploaded only to the internal extraction pipeline and never to the model. Only inspected/redacted text reaches the model.

Document support: UTF-8 TXT/CSV, PDF/DOCX and PNG/JPEG, 2 MB maximum, 18,000 extracted characters. Text PDF supports up to 30 pages; scanned PDF OCR up to 6 pages. Arabic/English OCR runs locally; uncertain OCR, annotations, interactive PDFs, encryption, macros and embedded DOCX images/attachments are rejected. The app shows a geometry-only map of detected OCR fields. Export creates a new text file, not a sanitized original document. Automated detection and OCR can miss sensitive values.

## Destination blocking (version 1.1)

An administrator edits approved/blocked domains in **Team and settings**, then enables publication of that policy. In the extension, sign in and click **Refresh administrator policy**, then **Enable destination blocking**. Approve access only to the listed blocked hosts. Rules block those domains and their subdomains; approved domains are labels, not an allow-only firewall. The extension does not inspect traffic payloads on other sites.

The worker refreshes every five minutes while signed in and never requests additional site access in the background. New domains need another explicit enable step. Existing rules remain active while offline or signed out; **Disable destination blocking** removes the extension's owned rules. Users can remove or disable this unpacked extension. Managed browser deployment would be needed for enterprise enforcement. Reload the extension after replacing its files.

Chrome for Testing passed actual extension-origin sign-in, gateway blocking, dynamic network blocking and website composer checks in an isolated profile. Test-only permissions were granted in the private verification clone. Normal Chrome/Edge installation, permission prompts and live AI website layouts still require manual verification.

## Website submissions and confidential references (version 1.2)

1. Reload the updated unpacked extension, open the panel and sign in.
2. Choose **Local demonstration**, click **Enable website protection**, and open/reload `/website-dlp-demo.html` on the same gateway origin. Other choices are ChatGPT (`chatgpt.com`), Claude (`claude.ai`) and Gemini (`gemini.google.com`); grant access only to your selected site, then reload its tab.
3. Send the synthetic email. The extension stops the original action, inspects through EASP without an AI call, shows protected text, and requires **Replace and send**. Changing the composer after inspection invalidates approval. Credentials and registered confidential excerpts are blocked. Unavailable inspection stays stopped. File selection/drop/paste are stopped; use EASP Document protection instead.
4. As an administrator, open **Team and settings → Confidential content references**. Register an internal phrase or upload/paste a reference document. Original text is discarded; only keyed HMAC fingerprints and a non-sensitive label are stored. A matching phrase or copied eight-word document excerpt blocks gateway input, document inspection, website inspection and matching AI output. Register `/demo-confidential-reference.txt` for a synthetic demonstration; local verification already registered it under **Synthetic demo document reference**.

This is supported-composer interception, not complete network DLP. Websites can read typed text before sending, and scripts, alternate composers, voice input, unsupported layouts or background requests can bypass these UI adapters. Use the protected panel when stronger control of the model submission path is needed. Live provider layouts have not been tested; selectors may change. Disable protection and reload open tabs to remove a guard. An unpacked extension can be disabled by its user.

Document matching normalizes case, whitespace and punctuation, then looks for an exact contiguous sequence of eight words. Paraphrases, translations, short excerpts and OCR errors can miss. Up to 20 active references; document reference limit 1,031 words / 20,000 characters, file limit 2 MB. Changing the application's encryption key requires registering references again. Keep labels non-sensitive because labels are visible to administrators.

## Development

After editing, run `package.ps1` to update the downloadable ZIP, then reload the unpacked extension. Do not regenerate the manifest key: changing it changes the extension ID and requires updating the exact backend CORS origin. The manifest key is public identification material, not a secret.

For the local integration checks, start the native gateway, run `node backend/scripts-verify-confidential.cjs`, then `node browser-extension/verify-runtime.cjs` from the repository root. The latter uses the official Chrome for Testing runtime already downloaded into `.gateway-runtime/browser-test/chrome-win64`, creates a private test clone/profile, and disables its disposable accounts afterwards. The distributed ZIP excludes the verification harness. The native computer-control helper failed to initialize, so normal-profile UI installation was not attempted.

References: [Chrome side panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel), [Chrome session storage](https://developer.chrome.com/docs/extensions/reference/api/storage), [pypdf extraction limits](https://github.com/py-pdf/pypdf/blob/main/docs/user/extract-text.md).
