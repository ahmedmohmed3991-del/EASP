# Automatic folder monitoring

## Demonstrate the running system

1. Open http://localhost:3080 and sign in as Administrator or Analyst using the existing local account credentials.
2. Choose **Devices and files**. The Windows demo agent should be **ONLINE**, with health **READY**. The table refreshes every five seconds.
3. Open the project's `.gateway-runtime/monitored-demo-3080` folder. Only direct children of this dedicated folder are monitored. Put a synthetic TXT file there, or change an existing sample.
4. Wait for two stable polling cycles, then inspection. Small text files normally appear within several seconds; document extraction and OCR can take longer.
5. Watch the new classification and sharing decision appear. Click **Investigate** to see the incident, inspection timeline, and related same-device activity. Assignment/status changes appear as triage events.
6. Choose **Detection quality** to view the saved local evaluation, including its missed case and limitations.

The five initial samples demonstrate public text, an email, a registered confidential document excerpt, a synthetic password assignment, and a Confidential marking. Verification subsequently changed the public sample to include an email, leaving both its previous Public inspection and new Internal inspection visible.

For a fresh Public example, create a new TXT file containing `Our public release notes are available on the website.` For an Internal example, use `Contact customer@example.com for this synthetic demonstration.` For a Confidential marking, start a file with `CONFIDENTIAL` on its own line. Use synthetic data for demonstrations.

## Start and stop

Start the main project with **Start EASP.cmd**, then double-click **Start EASP Agent.cmd** if the agent has not been enrolled yet. Once configured, the native launcher automatically starts its agent. Repeating the agent launcher preserves enrollment and does not start a second managed process.

From PowerShell in the project directory:

```powershell
.\start-endpoint-agent.ps1 -Port 3080
.\stop-endpoint-agent.ps1 -Port 3080
```

The Docker profile has a separate enrollment, journal, demo folder and database. Start **Start EASP Docker.cmd**, then use:

```powershell
.\start-endpoint-agent.ps1 -Port 3081
```

Its folder is `.gateway-runtime/monitored-demo-3081`, and its dashboard is http://localhost:3081. The Docker setup launcher automatically resumes an already configured 3081 agent. The native stop script also stops managed host agents registered in its process manifest; restarting the relevant launcher resumes them. Agent configuration and sample files are preserved.

The agent is a background process under your current Windows account. There is no Windows boot service or scheduled task. Files unchanged since a successful inspection are skipped, including after restart. Policy changes apply to subsequent inspections; unchanged files are not automatically re-evaluated.

## Classification decisions

| Classification | Supported signals | Default sharing decision |
|---|---|---|
| Public | No supported sensitive signal detected | Allow |
| Internal | Sensitive fields, or a leading Internal marking | Redact detected fields; escalate a marking alone |
| Confidential | Registered phrase/document reference, credential, or leading Confidential marking | Block |

Administrators can change monitored-file classification policies. Credentials and registered references always block sharing, regardless of those settings. These policies are separate from gateway policy rules.

**This agent monitors and reports.** A Block result is a sharing decision, not an operating-system file lock. The agent does not send files to a generative model, redact originals, move files, delete files, or quarantine files. It does not intercept arbitrary filesystem access, network transfers, clipboard operations or USB activity. Users can stop the process. Public classification is not a guarantee that a document is safe.

## Enroll another Windows device after HTTPS deployment

Remote enrollment is prepared but has not been exercised against a public server because no hosting destination/domain is configured yet.

1. Deploy the prepared HTTPS package to your chosen server/domain.
2. As Administrator, open **Devices and files**, enter a non-sensitive device label and create an enrollment. Its token is shown once and expires after ten minutes.
3. Copy `enroll-endpoint-agent.ps1` and `endpoint-agent/agent.py` to the Windows client. Install Python 3.10 or later if it is not already available.
4. Choose an explicit, ordinary local folder to monitor. Run the enrollment script, substituting your actual HTTPS origin, displayed device ID, and chosen folder:

```powershell
.\enroll-endpoint-agent.ps1 -Gateway https://your-actual-host -DeviceId YOUR_DISPLAYED_DEVICE_ID -Folder C:\EASP-Monitored
```

5. Enter the one-time token at the private prompt. Run the Python command printed by the script. The configuration is saved beneath `%LOCALAPPDATA%\EASP\agent`.

Remote HTTP origins and redirects are rejected. Local HTTP is allowed only for localhost/127.0.0.1. TLS certificate validation remains enabled. Revoking a device rejects its next authenticated request; an already accepted inspection may finish. A disabled enrolling account also disables its device authentication.

Revoked credentials are not silently replaced. Stop the agent and create a fresh enrollment/configuration through the enrollment script; do not reuse the old credential. Local demo setup preserves existing configuration, including revoked enrollment, rather than automatically creating new access.

## Data and limits

- TXT, CSV, PDF, DOCX, PNG, JPG and JPEG; at most 2 MB per file and 1,000 candidate files in the direct folder. Extraction/OCR retains its existing supported-format and text limits. Unsupported files are skipped; failed inspections withhold the verdict and retry later.
- No recursive traversal. Symbolic links/reparse points and files changing during a read are rejected. This is best-effort user-space monitoring, not a tamper-resistant security service.
- Document bytes go to your EASP inspection backend for extraction and DLP; no generative AI call occurs. Dashboard events and incident records contain metadata, opaque file references and detector types, without original filenames or document text.
- Device credentials are hashed on the server. On Windows, the local credential is encrypted with DPAPI for the current account and its configuration directory has restricted permissions. Do not distribute that configuration.
- The local journal contains keyed file/content hashes and scan IDs, without filenames or original text. The server retains a keyed content fingerprint internally to reject changed-content replay; it is omitted from APIs. Endpoint scan history expires after 90 days. Audit records and incidents follow their existing retention behavior.
- Classification references use the existing phrase/eight-word matching rules; paraphrases, translation, short excerpts and OCR mistakes can miss. Confidential marking detection recognizes supported leading line labels, not arbitrary visual banners.
- **Detection quality** displays the saved 32-sample synthetic evaluation: 23 correct spans, no extra spans, one missed span. It is not continuous monitoring or a production accuracy estimate. OCR, document-reference matching and browser coverage are outside this evaluation.

## Verification

Local integration checks for both running profiles:

```powershell
node backend/scripts/verify-endpoints.cjs http://localhost:3080
node backend/scripts/verify-endpoints.cjs http://localhost:3081
```

These checks modify only the dedicated synthetic public sample and create/revoke a disposable device, retaining its test metadata and audit history. They verify automatic rescanning, roles, metadata-only responses, classification, timelines, one-use enrollment, replay protection, revocation and the audit chain.
