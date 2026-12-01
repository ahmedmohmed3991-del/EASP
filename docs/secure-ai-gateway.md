# Secure AI gateway and live operations

Automatic Windows folder monitoring, **Devices and files**, **Detection quality**, and incident investigation timelines are now available. See the [agent walkthrough](endpoint-agent.md) for the running demonstration, launchers, enrollment, and monitoring limits.

Version 1.2 adds opt-in website send protection and confidential-reference matching. See the [extension walkthrough](../browser-extension/README.md) and [verification report](upgrades-verification.md). Administrators manage fingerprints under **Team and settings**; use the synthetic reference file and website demo for a local demonstration. These adapters inspect recognized send actions, not all website traffic.

This implementation lives in the Node.js backend in `grad codex/easp`. The parallel .NET backend has not been migrated. It turns the manual prompt scanner into a real AI request path: authenticated employee → input inspection → policy decision → protected model request → output inspection → safe reply. Analyst/admin users see durable metadata in **Live activity**, refreshed every three seconds.

## Windows setup without a paid API key

Prerequisites: Node/npm, Python, the running local MongoDB service, and internet access for the initial download. The script uses the existing Python environment or creates an isolated one. Ollama is downloaded from the official GitHub release, its SHA-256 digest is checked, and the runtime and model are stored inside ignored `.gateway-runtime/`.

From the repository root:

```powershell
.\start-gateway-native.ps1
```

Open `http://localhost:3080`. Inspection runs on loopback port 8080; the Node API runs on loopback port 5080; Ollama runs on loopback port 11434. The existing MongoDB service is reused with a **separate database**, `easp_gateway_native`.

The setup generates `.env.gateway` with random secrets and separate account passwords. Accounts are `admin@easp.local`, `analyst@easp.local`, and `employee@easp.local`; their passwords are `GATEWAY_ADMIN_PASSWORD`, `GATEWAY_ANALYST_PASSWORD`, and `GATEWAY_EMPLOYEE_PASSWORD` in that local file. Share only the employee credentials with test teammates. The seed creates accounts and baseline policies only, with no invented incidents, metrics or activity. It never changes an existing account password.

To allow teammates on the same trusted LAN:

```powershell
.\stop-gateway-native.ps1
.\start-gateway-native.ps1 -Lan
```

The script prints the candidate LAN URLs. Only the frontend listens on the LAN; API traffic is proxied through the frontend. Windows firewall rules may need to allow port 3080 on the private network. The script does not change firewall rules. This is a LAN development environment, not an Internet production deployment. Use synthetic data for this HTTP demo.

Stop only the processes started by the script:

```powershell
.\stop-gateway-native.ps1
```

PID and start-time checks prevent stopping unrelated processes. MongoDB and stored data are preserved. Logs are under `.gateway-runtime/`.

Native startup defaults to CPU inference for predictable first-run behavior. After stopping the managed processes, add `-Gpu` to opt into GPU discovery. The initial GPU warmup on the tested laptop exceeded the provider timeout; CPU mode was used for the working demonstration.

## Docker alternative

On the prepared Windows laptop, **Start EASP.cmd** starts the native environment on port 3080. MongoDB is an automatic Windows service. The firewall rule `EASP-Gateway-LAN` allows TCP 3080/3081 only from `LocalSubnet`; it can be removed with `Remove-NetFirewallRule -Name EASP-Gateway-LAN` in an administrator shell. No router forwarding or internet publication was configured.

The Docker Desktop development profile reuses the managed Windows Ollama model, avoiding another multi-gigabyte model runtime download:

```powershell
.\start-gateway-docker.ps1 -Lan
# Frontend: http://localhost:3081
```

This starts Docker Desktop if needed and the native dependencies first, then containerized MongoDB, inspection, API and Nginx frontend. **Start EASP Docker.cmd** provides the same startup and opens port 3081 in a browser. A private, unprivileged Nginx relay connects the Docker network to Windows Ollama, supplying its expected localhost Host header; its model port is not published. Native and Docker profiles have separate MongoDB databases/activity histories. Both use the generated account passwords in `.env.gateway`. To stop this profile without deleting data:

```powershell
docker compose --env-file .env.gateway -f compose.gateway.yml -f compose.gateway-native-model.yml down
```

During environment setup, the C: drive filled and Docker's disk became read-only. Docker's disk directory was relocated, with a verified copy, to `.gateway-runtime/docker-disk` on E:; a Windows directory junction preserves the original Docker path. `.gateway-runtime/docker-data-before-recovery.vhdx` preserves the pre-recovery disk. Keep this runtime directory in place while Docker uses it, and stop Docker/WSL before moving it. This is machine-specific environment setup, not part of a cloud deployment.

```powershell
.\setup-gateway.ps1
# Or expose the frontend on the trusted LAN:
.\setup-gateway.ps1 -Lan
```

The dedicated `compose.gateway.yml` uses MongoDB, a lightweight Python inspection service, Ollama, the Node API and an Nginx-served frontend. Only frontend port 3080 is published; database, inspection and model ports stay internal. This profile does not load voice/deepfake models. Stop containers without deleting data using:

```powershell
docker compose --env-file .env.gateway -f compose.gateway.yml down
```

## A real cross-role demonstration

1. Open a browser session as `analyst@easp.local` and select **Live activity**.
2. In a separate browser profile or on another device, sign in as `employee@easp.local` and select **Secure AI chat**.
3. Send a harmless request. A real model reply appears; the analyst sees RECEIVED → FORWARDED → COMPLETED.
4. Send `Draft a greeting for customer@example.com`. The provider receives a placeholder, and INPUT_REDACTED appears. The employee sees only the protected delivered request and inspected reply.
5. Send `password=DemoOnly_Example123!`. INPUT_BLOCKED appears and no model call occurs.
6. Stop the model service and send a harmless request. The UI reports an error and activity records ERROR; it does not show a simulated answer.

Chat submissions are independent, with no conversational memory. Conversation content is held in the page's memory and cleared on navigation or logout, never persisted to browser storage. The activity stream retains only metadata: request ID, user, model, local/external destination, action, stages, entity types/counts and duration. Counts refer to the most recent 100 events, not lifetime totals. Activity is persistent across API restarts.

## Security behavior and limits

- Every gateway request requires an authenticated, active database account. Activity requires an Analyst or Administrator database role.
- All detected credentials are blocked independently of aggregate risk. Policies can also block/escalate. Other detected data is always tokenized before delivery, even under an ALLOW policy.
- The exact redacted payload is validated against detected spans and mappings, including Unicode offsets. Inconsistent/malformed inspection results, failed token persistence, or failed pre-delivery audit/event persistence prevent provider calls.
- Output is inspected separately. Credentials cause the reply to be withheld; other sensitive output is replaced. A scanner outage withholds the reply.
- Provider URLs/model/keys are configured on the server. Client requests cannot select a destination, model, API key, system prompt, or unscanned history. Redirects are disabled. Remote endpoints require HTTPS.
- Raw prompts/replies, plaintext mappings and provider exception payloads are excluded from gateway activity and audit metadata. Original input PII mappings use the existing encrypted token store; output mappings are not stored for restoration.
- The default `qwen3.5:0.8b` is a compact local model. Reply quality and latency depend on hardware, and it is not a security detector.
- Detection is regex/checksum based; the lightweight social classifier is rule based. Context-bound Arabic name fields are supported, but general Arabic named-entity recognition/Presidio is not implemented. Automatic detection can miss unstructured or obfuscated data. No claim of universal browser/device coverage is made.
- FORWARDED records delivery authorization and a provider attempt, not proof that a remote service accepted the request. Errors after an attempted call have `forwarded: true`.
- An audit write and activity write are separate database operations. A failure prevents the next release; it can leave an audit entry without a corresponding feed entry.

## Egyptian DLP and incident workflow

The detector supports Arabic and Persian decimal digits without changing character offsets, Egyptian mobile formats (`010`, `011`, `012`, `015`, `+20`, `0020`), context-bound 14-digit national ID fields, labeled Arabic names containing two to six words, and Arabic password assignments. Name fields preserve the label and replace only the value. National ID matching is a privacy heuristic requiring a label such as `الرقم القومي` or `National ID`; it does not validate identity, issuance or a checksum. The [Egyptian Ministry of Interior form](https://moi.gov.eg/Account/ForgotActivationCode) specifies a 14-digit identifier. Mobile patterns follow the [NTRA numbering plan published through ITU](https://www.itu.int/oth/T020200003E) and its [015 update](https://www.ituob.org/issues/1133-en/).

The reproducible 32-example synthetic evaluation (`ai_service/evaluate_dlp.py`, results in `docs/dlp-evaluation.json`) found 21 correctly typed spans, zero false detections and three missed entities: an unlabeled name, a single-word name and an unlabeled national ID. Precision was 100% and recall 87.5% on this small fixture only; these are not production accuracy estimates. The fixtures are synthetic format examples and must never be substituted with real personal records.

INPUT_BLOCKED (credential, BLOCK or ESCALATE policy) and OUTPUT_BLOCKED stages automatically open one indexed case per gateway request. Policy-engine case creation is deferred for this path to avoid duplicates. Incident creation stores metadata and the blocking audit reference; raw prompts, replies and detected values are excluded. An incident persistence outage prevents the next release and produces a safe gateway error. Ordinary redactions and operational outages do not create security cases. Older activity is not retroactively converted into cases.

In **Incident desk**, the queue refreshes every five seconds. Open a case, select **Assign to me**, change its status to **INVESTIGATING**, add a note and mark it **RESOLVED** or **DISMISSED / false positive**. Reopening clears the closure timestamp. Analysts cannot take another analyst's assignment; administrators can override it. Assignment and status changes are audited, and optimistic concurrency rejects conflicting saves. `Triggered by` identifies the request owner separately from the assigned analyst. Notes are analyst-authored content: do not paste secrets into them.

After deploying the update, send synthetic `كلمة المرور: DemoOnly_Example123!` from the employee chat. It should be blocked before forwarding and appear as an OPEN credential-exposure case on the analyst desk. The analyst can inspect its request ID, detector type, gateway stage and audit reference.

```powershell
cd ai_service
.\venv\Scripts\python.exe evaluate_dlp.py --output ..\docs\dlp-evaluation.json
```

## Documents and browser extension

Open **Document protection** to upload TXT/CSV, PDF, DOCX, PNG or JPEG. Choose **Scan only** for an inspected preview with no model delivery. Credentials or blocking policies open incidents even in preview mode. After a successful scan, **Send document text securely** uploads the original again and freshly inspects the complete extracted text plus the instruction. The model receives only protected text. **Download protected text** produces a new UTF-8 TXT file; it does not sanitize the original document.

Limits: one file up to 2 MB, 18,000 extracted Unicode characters, instruction up to 1,500 characters; text PDF up to 30 pages, scanned PDF OCR up to 6 pages. TXT/CSV must be UTF-8. DOCX includes Word XML paragraphs, tables, headers, footers and notes; embedded DOCX images/attachments and macros remain unsupported. Arabic/English Tesseract OCR supports PNG/JPEG and scanned PDFs; low-confidence OCR, encrypted or interactive PDFs and annotations are rejected. Original metadata/layout is not certified safe or included in the AI payload. Parser errors are generic and never echo document content. Extraction runs in a disposable subprocess with a 120-second timeout, two concurrent slots, pixel limits and archive expansion bounds; the Linux child also has memory/CPU limits. Native Windows extraction does not have an OS memory cap. Files remain in request memory; request buffers are cleared on completion. No scanner can guarantee complete detection.

Protected document APIs (authenticated, shared per-user request limit): `POST /api/v1/gateway/documents/scan` and `/documents/chat`, multipart field `file` plus optional `instruction`. Internal authenticated `/documents/extract` is not publicly exposed. Failed extraction returns 422 without a model call; scanner or persistence failures stop release. Metadata events record source DOCUMENT or BROWSER_EXTENSION, not filenames or raw content.

The Chrome/Edge extension is in `browser-extension/` and downloadable as `/easp-browser-extension.zip`. Install using `/extension-setup.html`: extract the ZIP, open `chrome://extensions` or `edge://extensions`, enable Developer mode, choose **Load unpacked**, and pin EASP Protected AI. Set the gateway origin (3080 native / 3081 Docker), then use an existing EASP account. Click **Import selected text** to import the current page selection, then **Send securely**. Only submissions through this panel are protected; other website traffic is not intercepted. Internal browser pages and some frames cannot be imported.

The extension uses Manifest V3, sidePanel, storage, activeTab and scripting. Access is installed only for loopback gateway hosts; additional gateway hosts need an optional permission grant. Gateway origin persists locally; tokens use trusted-context session storage, not local/sync storage. Prompts/replies/passwords/files are not saved. Sign-out and browser restart remove the extension token. The public manifest key fixes extension ID `cgjaeiagekfjgdlpgcldpjkgeokcijgc`; backend CORS permits exactly that origin. It is not an authentication substitute. Endpoint redirects are rejected, and shared external endpoints must use HTTPS. Repackage changes with `browser-extension/package.ps1`; reload the extension after edits.

`/dlp-demo.html` provides synthetic selectable page text and downloadable contact/credential TXT samples. Demo: employee submits credential document or extension chat; analyst sees a blocked request and its incident. PII document preview shows replacement tokens, then the protected text can be sent to the actual local model.

Additional checks:

```powershell
cd ai_service
.\venv\Scripts\python.exe -m unittest discover -s tests -p test_documents.py
cd ..
node --test browser-extension/tests/panel.test.cjs
```

Sources for implementation behavior: [Chrome side panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel), [Chrome session storage](https://developer.chrome.com/docs/extensions/reference/api/storage), [pypdf extraction limitations](https://github.com/py-pdf/pypdf/blob/main/docs/user/extract-text.md).

Verified on 2026-10-10: 62 automated checks passed (10 backend security, 28 backend gateway/regression, 8 frontend, 7 DLP, 5 extraction and 4 extension behavior checks). Native and Docker profiles both returned a protected actual model reply, replaced four entities in the synthetic contact document, blocked a credential document with one linked incident, rejected an invalid PDF and recorded document/extension sources without raw values. Their audit chains verified. The actual browser interface was exercised for document selection, preview, model delivery and protected TXT export; a screenshot is in `docs/previews/document-protection.jpg`. Chrome/Edge extension behavior was tested with browser API mocks and its live server endpoints; the package still needs manual loading into Chrome/Edge for an installed-extension test. Docker's recurring stale socket startup fault was repaired by preserving only its temporary socket folders; the active disk and data volumes were retained.

## External provider and production path

The same gateway supports an OpenAI-compatible endpoint via server variables `LLM_BASE_URL`, `LLM_MODEL`, and `LLM_API_KEY` (see `.env.example`). Keep keys on the server, never in a `VITE_` variable. The local setup deliberately overrides the endpoint to Ollama. A hosted deployment needs a real host/domain, TLS, production secrets, explicit account provisioning, and deployment-specific proxy/rate-limit configuration; none has been published by this change.

## Upstream ideas reviewed

- [LiteLLM](https://github.com/BerriAI/litellm) and its [Presidio masking guide](https://docs.litellm.ai/docs/proxy/guardrails/pii_masking_v2): enforce protection on the actual provider payload before the call, with output protection as a separate step.
- [Occludra gateway](https://github.com/occludra/gateway): a self-hosted security proxy with a shared provider boundary and operation visibility.
- [Ollama OpenAI compatibility](https://github.com/ollama/ollama/blob/main/docs/api/openai-compatibility.mdx): local model execution behind the same request adapter.

These informed the architecture; no upstream application code was copied or new gateway framework dependency installed.

## Verification

```powershell
cd backend
npm test
cd ../frontend
npm run build
cd ../ai_service
python -m unittest tests.test_gateway_dlp
```

Gateway tests cover actual outbound sanitization, credential/policy blocks, inspection/audit/token-store outages, unsafe output withholding, provider error privacy, Unicode offsets and feed authorization. DLP regressions cover spaced cards, whole/truncated private keys, password assignments, nested matches and IBAN checksums.

Validated on 2026-10-09: 43 automated checks passed (10 backend security checks, 21 backend regression/gateway tests, 8 frontend tests and 4 Python DLP tests), and the frontend production build succeeded. Native startup, stop and restart were exercised. Ubuntu/WSL 2 and Docker Desktop were subsequently initialized, and Docker's official `hello-world` container ran successfully. All gateway images were rebuilt without cache after the disk-space incident. MongoDB, inspection, backend and the native-model relay passed their container health checks; the Nginx frontend served the site and API on port 3081.

The Docker profile was checked with actual authenticated requests and browser-origin headers: the model reported ready, credentials were blocked without forwarding, and an email-bearing request was redacted and answered in about 6.3 seconds. Its original email was absent from the returned payload and analyst activity feed. Employee feed access returned HTTP 403; the analyst could read the 12 real test events. No simulated events were seeded.

The Egyptian-DLP/incident update was verified on 2026-10-10. All 49 automated checks passed (10 security checks, 24 backend tests, 8 frontend tests and 7 Python tests), and the interface built successfully. A live Arabic-password request opened exactly one CRITICAL credential-exposure case without forwarding. The analyst assigned, investigated, resolved and reopened it, then released assignment; its secret value was absent from case metadata. A real AI request containing a labeled Arabic name, Arabic-digit national ID and Egyptian mobile number redacted all three input entities and answered in about 6.4 seconds. Browser automation was unavailable during this update, so visual interaction verification remains separate from the API/build checks.

Actual CPU-backed Ollama requests completed: an email-bearing request was sanitized and answered in about 3.3 seconds, and a browser request returned `EASP is ready.` in about 1.4 seconds. These are demonstration timings, not benchmarks. The original email was absent from the delivered prompt, returned reply and activity metadata; audit integrity verified. A credential-bearing request was blocked before delivery, and the employee account received HTTP 403 for the analyst activity endpoint. The same machine reached the LAN frontend URL; access from a separate physical device remains to be checked.
