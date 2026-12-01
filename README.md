# Nuvora (EASP) — Enterprise AI Security Platform

**23 October expert round:** MFA revocation races were repaired, credential detection and bilingual inspection receipts were improved, and 200 newly reserved Arabic test cases measured 216/422 fully masked publisher-labeled fields (51.18%). This is scoped synthetic coverage, not overall accuracy. No new eligible independent voice recordings were found; voice holdout validation tooling is now available. See [expert results, evidence and remaining limits](docs/expert-round-2026-10-23.ar.md).

**23 October protection repairs:** overlapping DLP findings now mask their full union and retain credential priority; Arabic decorative/invisible-character injection bypasses were repaired. Two vulnerable transitive backend packages were updated, and runtime dependency audits were added to CI. See [the scoped review, verification and limitations](docs/review-improvements-2026-10-23.ar.md).

**16 October review:** session-race handling, audio service responsiveness, DOCX XML validation and keyboard navigation were repaired. Native Python dependencies were updated and audited. See [the skill review, 142 passing checks and remaining limits](docs/skill-review-2026-10-16.txt).

**Graduation next stages:** follow the [four-week delivery plan](docs/graduation-next-stages.md) and [current progress baseline](docs/project-progress-baseline.md). Priorities are reproducibility, independent evaluation, measured repairs and a reliable local defense. Dates are provisional; public hosting is optional.

**Current architecture and claims:** use [the graduation feature and evidence register](docs/current-graduation-claims.md). Reference proposals, notebooks and older rendered guides describe historical plans and must not substitute for current measured results.

**Delivery evaluation:** broader PII, social, OCR and official audio-sample results are recorded in [delivery results and open repairs](docs/delivery-results.md). RawNet2 class interpretation, pretrained filter settings and computation order were corrected against the official checkpoint/reference; `Wav2Vec2-XLSR-Large` is the primary local audio detector. [Defense content and the rehearsed demonstration](docs/graduation-defense-kit.md) explain what can currently be defended.

**Launch preparation:** server-side logout, single-use refresh rotation, updated audited dependencies, production database/container restrictions and a simpler sign-in/chat experience are prepared. See [verified checks and remaining launch gates](docs/launch-readiness.md). Hosting and live HTTPS/container verification remain pending.

**Nuvora AI:** chat and document protection share one workspace, with cybersecurity task starters, expandable conversation/privacy settings and Arabic/mobile support. See [workspace usage, skill sources and verification](docs/nuvora-ai-workspace.md).

**Graduation demo:** choose **Graduation demo** in the sidebar for four guided scenarios: live synthetic-secret blocking, real redacted PDF export, protected voice/text chat and a clearly labeled local incident-resolution rehearsal. Live checks follow current policies and service availability, so failures fail closed rather than returning simulated success.

**Talk to Nuvora:** Secure AI chat supports microphone recording → local transcription → editable draft → protected send, with device-voice playback for checked replies. Click **Record message**, allow microphone access, then **Stop recording**. Review the text before choosing **Send securely**. Launch with [`scripts/launchers/Start EASP.cmd`](scripts/launchers/Start%20EASP.cmd) (voice enabled) or [`scripts/launchers/Start EASP Lite.cmd`](scripts/launchers/Start%20EASP%20Lite.cmd) (chat and documents only).

**Latest feature upgrades:** saved encrypted conversations, downloadable redacted PDFs, decision feedback, regional detection, experimental multilingual similarity review, endpoint retries/rescans, incident deadlines/alerts and expanded evaluation are available. See [the feature guide and verification results](docs/nuvora-next-upgrades.md) and the [Nuvora upgrade guide](docs/nuvora-upgrade.md).

**Easy Windows startup:** run [`scripts/launchers/Start EASP.cmd`](scripts/launchers/Start%20EASP.cmd) (or the root `START-HERE.cmd` menu from the parent workspace). [`scripts/launchers/EASP Login Details.cmd`](scripts/launchers/EASP%20Login%20Details.cmd) shows local generated passwords; [`scripts/launchers/Stop EASP.cmd`](scripts/launchers/Stop%20EASP.cmd) stops managed gateway processes cleanly. See [new security features and startup](docs/new-security-features.md) for prompt-injection checks, reply protection, evaluation lab, incident reports, Arabic/RTL navigation and authenticator MFA.

**Complete hands-on guide:** open [EASP-Complete-User-Guide.html](docs/EASP-Complete-User-Guide.html) in your browser, or visit `http://localhost:3080/easp-complete-guide.html` while the native app is running.

> **Secure AI gateway:** protected AI chat and persistent live activity feed run through the Node.js backend + FastAPI AI service + local Ollama LLM. See [the gateway guide](docs/secure-ai-gateway.md).

The DLP workspace includes a policy builder/simulator, local Arabic NER ONNX detection, OCR (`Tesseract ara+eng`), repeated-attempt alerts, browser extension destination rules, confidential reference fingerprints, invitations and retention settings. See [the agent demo guide](docs/endpoint-agent.md), [verified features and limits](docs/upgrades-verification.md), [extension setup](browser-extension/README.md), and [prepared HTTPS deployment](docs/production-deployment.md).

---

## 1. Executive Platform Overview

The **Enterprise AI Security Platform (EASP / Nuvora)** is a Zero-Trust cybersecurity platform protecting organizational AI workflows across two primary defensive pillars:

1. **Data Loss Prevention (DLP) & Document Sanitization**: Prevents accidental leakage of API keys, credentials, PII, Arabic named entities, and confidential documents into AI prompts using reversible AES-256-GCM tokenization, isolated DOCX/OCR extraction, and rasterized PDF redaction (`pdf_protection.py`).
2. **Social Engineering, Voice Deepfake & Speaker Verification Defense**: Combines `Faster-Whisper` speech transcription, `Wav2Vec2-XLSR-Large` deepfake inspection, acoustic speaker profiling (`F0 / Formants / MFCC`), optional Gemini multimodal audio forensics, and bilingual `mBERT` + regex social-engineering classification.

All signals feed deterministic and ML risk scoring (`/risk/evaluate`, `/risk/evaluate-ml` with `XGBoost + SHAP`) and an append-only **SHA-256 Hash-Chained Audit Ledger**.

---

## 2. Repository Structure

```text
easp/
├── ai_service/                 # Python FastAPI AI Microservice (Port 8000 / 8080)
│   ├── app.py                  # Full voice, biometric, DLP, NLP, risk & doc service
│   ├── gateway_app.py          # Lightweight production gateway profile (EASP_ENABLE_VOICE toggle)
│   ├── boundary.py             # InternalBoundary ASGI auth (X-Service-Token) & size limits
│   ├── dlp/                    # Regex patterns + local Arabic NER ONNX detector
│   ├── social_engineering/     # mBERT multi-label classifier + Egyptian Arabic/EN patterns
│   ├── voice_deepfake/         # XLSR detector, RawNet2 baseline & acoustic speaker profiler
│   ├── audio/                  # 16kHz PCM preprocessor & Faster-Whisper transcriber
│   ├── risk_engine/            # Deterministic weights + XGBoost/SHAP explainable risk
│   ├── document_extract.py     # Isolated subprocess DOCX/PDF/OCR text extractor
│   ├── pdf_protection.py       # Disposable raster-only PDF inspect/redaction worker
│   ├── semantic_similarity.py  # Local 384-d mean-pooled embedding service
│   └── tests/                  # Python unit, holdout, DLP & gateway regression tests
├── backend/                    # Node.js / Express Security Core & Gateway API (Port 5000 / 5080)
│   ├── src/                    # Routes, controllers, Mongoose models, LLM/AI clients
│   ├── scripts/                # Manual verification & live-check scripts (verify-*.cjs)
│   └── tests/                  # Security header, RBAC, regression & unit test suites
├── frontend/                   # React 18 + Vite SOC Console & Secure AI Chat Workspace
├── backend-dotnet/             # Optional .NET backend modules & migrations
├── backend-dotnet.Tests/       # .NET test project
├── browser-extension/          # Chromium extension for prompt interception (v1.3)
├── endpoint-agent/             # Monitored local folder watcher & DLP agent
├── deploy/                     # Production readiness checks, nginx & Semgrep security gate
├── docs/                       # Architecture guides, evaluation baselines, previews, diagrams/ & reports/
│   ├── diagrams/               # Layer 4 AI Inspection & Local LLM Draw.io flowchart + Arabic guide PDF
│   ├── reference/              # Graduation proposal & chapter deliverables
│   └── reports/                # Voice defense HTML/PDF report builder & artifacts
├── scripts/                    # Organized local startup & administration scripts
│   ├── launchers/              # .cmd / .bat / run_all.ps1 user entry launchers
│   ├── gateway/                # Gateway setup, native runner, Docker & LAN firewall scripts
│   └── agent/                  # Endpoint agent enrollment & startup PowerShell scripts
├── team/                       # All-in-one team dev runner & Arabic team onboarding guides
├── data/ & database/           # Reference datasets & MongoDB initialization script
├── voices/ & transcripts/      # Speaker audio samples & generated transcripts
├── docker-compose.yml          # Core development stack
├── compose.gateway.yml         # Gateway Docker stack (MongoDB, FastAPI, Ollama, Backend, UI)
├── compose.gateway-native-model.yml  # Native Ollama relay compose overlay
├── compose.production.yml      # Hardened HTTPS production compose definition
└── .env.example                # Environment variable template (no real secrets)
```

---

## 3. Integrated Architecture

```text
               ┌──────────────────────────────────────────────────┐
               │       React + Vite SOC Frontend (Port 3000/3080) │
               │   Secure Chat | Audio AI | Docs | SOC Desk       │
               └────────────────────────┬─────────────────────────┘
                                        │ HTTP / JSON / JWT
                                        ▼
               ┌──────────────────────────────────────────────────┐
               │       Node.js / Express Security Core (5000/5080)│
               │ • Auth, MFA, RBAC & Helmet / Strict CORS         │
               │ • AES-256-GCM Reversible Tokenization (TTL)      │
               │ • SHA-256 Hash-Chained Audit Ledger + Policies   │
               └──────────────┬────────────────────┬──────────────┘
                              │                    │
       X-Service-Token        ▼                    ▼  /v1/chat/completions
     ┌──────────────────────────────┐    ┌────────────────────────────────┐
     │ Python FastAPI AI (8000/8080)│    │ Ollama Local LLM (Port 11434)  │
     │  • InternalBoundary Guard    │    │  • Model: qwen3.5:0.8b (Q8_0)  │
     │  • DLP Regex + ArabicNER ONNX│    │  • KV Cache: q8_0 (8-bit)      │
     │  • mBERT Social Eng Detector │    │  • Reasoning: none (low-lat)   │
     │  • Isolated Doc/PDF Workers  │    │  • Private local/Docker net    │
     │  • XLSR INT8 + Whisper + DSP │    └────────────────────────────────┘
     │  • XGBoost + SHAP Risk Engine│
     └──────────────┬───────────────┘
                    │
                    ▼
     ┌──────────────────────────────────────────────────┐
     │          MongoDB Database (Port 27017)           │
     └──────────────────────────────────────────────────┘
```

---

## 4. Model Precision & Quantization Status

Quantization is applied strictly where empirical verification confirms **negligible accuracy drift**:

| Component | Active Precision | Control / Location | Notes |
|---|---|---|---|
| **Ollama Local LLM** (`qwen3.5:0.8b`) | **`Q8_0` (8-bit)** + **`q8_0` KV Cache** | `scripts/launchers/run_all.ps1`, `scripts/gateway/start-gateway-native.ps1` | Already 8-bit quantized in GGUF (`file_type=7`); keeps Arabic & formatting quality high without aggressive 4-bit degradation. |
| **Faster-Whisper** (`transcriber.py`) | **`int8` (CPU)** / `float16` (CUDA) | `ai_service/audio/transcriber.py` | Built-in CTranslate2 8-bit CPU inference. |
| **Wav2Vec2-XLSR-Large** (`xlsr.py`) | **Dynamic `INT8` (CPU)** | `ai_service/voice_deepfake/xlsr.py` (`EASP_QUANTIZE_XLSR=true`) | Quantizes `nn.Linear` layers in memory after SHA-256 verification. Measured **`1.74×` CPU speedup** (`2881ms -> 1660ms` on 5 clips), `0` verdict flips, `max_spoof_diff=0.0033`, and `min_emb_cos=0.99895`. |
| **mBERT Social Engineering** | **`FP32` (Retained)** | `ai_service/social_engineering/detector.py` | Intentionally kept `FP32`: dynamic `INT8` produced up to `0.9509` probability shift on benign Arabic text during testing. |
| **Semantic Similarity** | **`FP32` (Retained)** | `ai_service/semantic_similarity.py` | Intentionally kept `FP32`: dynamic `INT8` drifted embedding cosine down to `0.895` (`avg 0.9496`). |

---

## 5. Quickstart & Local Setup

### Option A: Interactive Windows Launcher
Run `START-HERE.cmd` in the workspace folder, or directly run scripts in [`scripts/launchers/`](scripts/launchers):
- **Team All-in-One Mode:** [`scripts/launchers/Start Team.cmd`](scripts/launchers/Start%20Team.cmd)
- **Native Gateway Mode (Chat + Docs + Voice):** [`scripts/launchers/Start EASP.cmd`](scripts/launchers/Start%20EASP.cmd)
- **Native Gateway Lite (Chat + Docs):** [`scripts/launchers/Start EASP Lite.cmd`](scripts/launchers/Start%20EASP%20Lite.cmd)
- **Multi-Window Native Mode (Ports 3000 / 5000 / 8000 + Ollama):** [`scripts/launchers/start_all.bat`](scripts/launchers/start_all.bat)
- **Docker Gateway Mode:** [`scripts/launchers/Start EASP Docker.cmd`](scripts/launchers/Start%20EASP%20Docker.cmd)

### Option B: Manual CLI Setup

```bash
git clone https://github.com/ahmedmohmed3991-del/EASP.git easp
cd easp
cp .env.example .env
```

1. **Backend:**
   ```bash
   cd backend
   npm ci
   node src/scripts/seedUsers.js
   node src/scripts/seedPolicies.js
   npm start
   ```
2. **AI Microservice:**
   ```bash
   cd ai_service
   python -m venv venv
   .\venv\Scripts\activate      # Windows (or source venv/bin/activate on Linux/macOS)
   pip install -r requirements.txt
   python app.py                # Full voice + NLP + DLP + risk service on Port 8000
   ```
3. **Frontend:**
   ```bash
   cd frontend
   npm ci
   npm run dev
   ```

*(Optional secrets such as `GEMINI_API_KEY` belong strictly in local ignored `.env` / `ai_service/.env` files — never commit real keys.)*

---

## 6. Test & Verification Suites

Run the automated CI test suites to verify integrity:

```bash
# 1. Backend Security Headers, RBAC, DLP & Gateway Unit Tests
cd backend && npm test

# 2. Frontend Accessibility, Security & UI Mapping Tests
cd frontend && npm test && npm run build

# 3. AI Microservice DLP, Holdout & Voice Data Gate Tests
cd ai_service
python -m unittest tests.test_gateway_dlp tests.test_delivery_repairs tests.test_upgrade_detection tests.test_egypt_credentials tests.test_arabic_holdout tests.test_credential_context tests.test_voice_holdout tests.test_xlsr_voice

# 4. Deployment Security Gate Tests
python -m unittest discover -s deploy/tests
```

*(Manual end-to-end verification helpers for running servers are stored under [`backend/scripts/`](backend/scripts).)*

---

## 7. Security & GitHub Hygiene Notes

- **Zero Secrets in Source:** `.env`, `.env.gateway`, `.env.production`, `backend/.env`, `ai_service/.env`, `.gateway-runtime/`, and `.team-runtime/` are excluded in [`.gitignore`](.gitignore).
- **Large Neural Weights Excluded:** Multi-hundred-MB checkpoints (`wav2vec2_large_xlsr/model.safetensors`, `best_mbert_social_engineering.pt`, `*.safetensors`, `*.onnx`) stay local and ignored so repository pushes remain within GitHub's file-size limits.
- **No Fabricated Benchmarks:** Model metrics and telemetry report only verified empirical outputs; offline components fail closed cleanly without simulated success.
