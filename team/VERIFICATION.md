# Team environment verification — 9 November 2026

Verified on this Windows host with Node 24.18.0, Python 3.13.3 and an already installed/running MongoDB service. This is a clean-folder rehearsal on the same computer, not a second physical device or Linux/macOS certification.

- Created a new Python virtual environment from lightweight requirements; no torch, voice/NER weights, training data or Ollama download. Saved the resolved versions in requirements-lite.lock for subsequent setup.
- Exported source, unpacked it under a new directory, installed fresh npm dependencies and a fresh Python environment. Found and repaired the PlatformMetricsPage dependency on docs/evaluation/delivery-latest.json. Re-ran checks on the corrected extracted copy.
- Backend: 86 tests passed plus 10 security-header/CORS checks.
- Frontend: 21 tests passed; production build passed (existing >500 kB chunk-size advisory remains).
- Lightweight DLP: 14 tests passed.
- Live smoke passed in the extracted copy using separate nuvora_team_verify_20261109 database and locally generated credentials: provider is explicitly a fixture; DLP health reports regex and voice not-loaded; missing inspection token rejected; login; protected fixture response; credential blocking without forwarding; logout; frontend HTTP response.
- Original-source team run also passed the same smoke using nuvora_team_dev.
- Ctrl+C stopped the original test launcher and its listening services. No original application database or credentials were copied into the archive.

Package contains editable source, small required fixture/evidence files, local setup commands, per-team Arabic guides, screen-to-source map and API inventory. Export checks reject environment files, runtime directories, binary model extensions and Git history. SOURCE-MANIFEST.json records hashes, sizes and omissions. Source archive size is recorded in team-export/report.json after final generation.

## Limits

- Existing npm lockfiles report 4 backend advisories (1 moderate, 3 high) and 1 frontend moderate advisory during installation. Dependencies were reproduced, not upgraded as part of this environment delivery. This is not a production security clearance.
- Full voice/NER/semantic inference, OCR installation, training, external notifications, browser-extension and endpoint-agent deployment are not included in lightweight acceptance.
- No fresh manual browser walkthrough of every screen was performed. UI tests/build and HTTP smoke do not establish visual/accessibility correctness.
- No GitHub upload, cloud account, remote host, tunnel or shared GPU was provisioned. Heavy integration must run on the existing equipped machine until a shared host is chosen.
- Node/Python/MongoDB installers and first-install package downloads are additional to the source ZIP. Their caches and installation sizes vary by OS. No 20–30 GB model bundle is required for the lightweight profile.
- Original reports linked from historical evidence may reference large evaluation artifacts intentionally omitted from this source package.
