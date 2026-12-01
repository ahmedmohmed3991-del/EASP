# Security and usability readiness — 2026-10-13

The project has been hardened and prepared for deployment. It has not been published or certified safe for public operation. A domain/server has not yet been selected, and the local Docker daemon was unavailable for container build/runtime verification.

## Security fixes

- **Session revocation:** logout now increments the user's authentication version and removes the refresh token on the server before clearing browser state. This ends that account's sessions across browsers. Expired MFA step-up does not prevent logout.
- **Refresh rotation:** newly issued tokens have random identifiers; refresh tokens carry a dedicated purpose, accept HS256 only, validate identity and rotate through an atomic compare-and-set. Replayed/simultaneous use cannot mint another valid refresh chain. Older refresh tokens require signing in again.
- **Error privacy:** authentication, profile, audit, metrics, health and central error paths no longer return database exception details. Authentication responses have `Cache-Control: no-store`.
- **Production boundaries:** startup rejects shared security keys and missing/weak inspection-service tokens. A readiness checker verifies separate generated keys/passwords, real domain/email and a digest-pinned Ollama image without printing secret values.
- **Database permissions:** the production API now uses a separate database user restricted to the application database. Root database credentials remain available for authorized administration/backup, not ordinary API requests. Fresh-volume initialization and existing-volume migration are distinct procedures.
- **Container restrictions:** backend and inspection containers use non-root users, read-only filesystems, bounded temporary storage, dropped capabilities and no-new-privileges. The backend installs the committed lockfile with `npm ci`. Configuration validation passed; Linux build/runtime behavior still requires verification.
- **Browser policy:** production Caddy configuration adds same-origin CSP, iframe blocking and camera/location restrictions while allowing microphone access from the application's origin. These headers require deployed/browser verification.
- **Arabic inspection:** upgrading tokenizers exposed incomplete overflow behavior on long text. The scanner now tokenizes complete input and builds bounded overlapping windows itself. A real model test confirms late Arabic names are redacted; window-limit exhaustion fails closed.

These are scoped fixes and hardening measures, not a claim that every route, parser, model or infrastructure component is vulnerability-free.

## Dependency checks

Backend npm audit initially reported five affected package entries; frontend audit reported three. Backend updates include Axios 1.20.0, Express 4.22.3, proxy-addr 2.0.8 and qs 6.16.0. Frontend now uses Vite 6.4.4 and updated source-map tooling. Both npm audits report **zero known advisories** after updates.

The advisories were checked against primary records: [proxy-addr](https://github.com/advisories/GHSA-jqcg-44mw-7w3h), [Axios](https://github.com/advisories/GHSA-r4gj-5m52-g5wh), and [Vite](https://github.com/advisories/GHSA-fx2h-pf6j-xcff). Advisory severity does not establish exploitability under this application's configuration; for example, the cited proxy-addr issue concerns subnet-based trust, while this deployment uses a fixed proxy-hop topology.

The production Python gateway has a dedicated manifest and resolved lockfile. PDF/image pins were updated to pypdf 6.20.1 and Pillow 12.3.0; the API and tokenizer dependencies were updated and tested in an isolated Python 3.11 environment. `pip-audit` resolved and audited **37 gateway dependencies with zero known advisories**; evidence is in [gateway-dependency-audit.json](gateway-dependency-audit.json).

Optional similarity pins were updated to Transformers 5.19.0 and huggingface-hub 1.31.0; direct-version OSV queries returned no advisories for those versions. The optional runtime has not been installed/model-tested and remains disabled by default. Legacy native voice/model-preparation environments are separate from this gateway audit. OS packages and embedded native PDF/model libraries still require container image scanning; npm/pip audits cannot establish their security.

## Website usability

Chat now keeps advanced cybersecurity tasks, voice input and protection explanations in expandable sections. Document workflows retain scan-before-send and drafts survive mode switches. Sign-in starts with an empty email, provides show/hide password controls, optional authenticator input, focused failure feedback and invitation guidance. Production builds hide demonstration-account controls and demo navigation. Arabic translations and mobile reflow were verified for affected screens.

Three additional project skills are installed:

| Skill | Purpose |
| --- | --- |
| `web-design-guidelines` | Vercel interface and accessibility review |
| `nuvora-usability` | Task completion, progressive disclosure and clear feedback |
| `nuvora-accessibility` | Keyboard, semantics, focus, mobile and Arabic RTL checks |

The Vercel skill was copied unchanged from [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/063bee94c3f4df8453406c830b0a7df0f2860278/skills/web-design-guidelines), pinned at `063bee94c3f4df8453406c830b0a7df0f2860278`. Search showed approximately 728K installs and the repository had 32,333 stars. Its only shipped file is markdown, with no executable/automatic entrypoints or secret access; it retrieves current public guidelines from Vercel when invoked. The two Nuvora skills are original project instructions. All three passed validation and static review with no scanner findings. They support development work; they are not executable website features.

## Verified and pending

- Backend: 68 regression tests and 10 security-header/CORS checks passed, covering authorization, DLP failure behavior, session revocation, token replay/concurrency and error privacy.
- Frontend: 10 tests and the production build passed. Browser checks use synthetic API fixtures and cover task starters, scan-before-send, mode preservation, keyboard activation, unsupported files, Arabic/mobile layouts, password controls and error focus. Production login was checked without demo account controls or Graduation demo navigation.
- Python: 23 document/boundary/DLP/window/integration tests passed without skips. Real prepared Arabic NER and Tesseract image/scanned-PDF OCR checks passed under the updated gateway environment. A TestClient integration check confirms internal-token rejection, actual synthetic PII redaction and input-length rejection.
- Compose: `prepare-production.ps1` preserved existing secrets, added the separate application database password and image digest, and `config --quiet` passed. Readiness currently fails only the real-domain and real-administrator-email checks, as expected for placeholders.

Before inviting real users: choose hosting/domain; build and scan the Linux images; verify TLS, proxy/rate-limit behavior, security headers and fail-closed paths on that stack; enable privileged-account MFA; rehearse encrypted backup restoration; measure model/scanner concurrency and memory; confirm privacy/retention requirements and operational monitoring. Do not expose Vite, MongoDB, the inspection API or Ollama directly. Follow [production-deployment.md](production-deployment.md) for the commands and fresh/existing database distinction.
