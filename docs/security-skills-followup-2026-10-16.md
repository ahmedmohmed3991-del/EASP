# Security skill selection and application

Reviewed 16 October 2026 (Africa/Cairo).

## Skills selected

Applied the existing `nuvora-app-security`, `nuvora-ai-dlp-security` and
`nuvora-dependency-security` instructions, with the installed general
`security-review` workflow. They fit the active Express gateway, React client
and Python document inspection boundaries. No additional skill installation
was necessary for this pass. These are development workflows, not new model
capabilities or training.

Discovery checked the skills.sh leaderboard and ran `skills find security` and
`skills find --owner trailofbits security`. Relevant popular candidates:

| Skill | Discovery installs (rounded) | Fit |
| --- | --- | --- |
| [Trail of Bits Semgrep](https://skills.sh/trailofbits/skills/semgrep) | 9.1K | Future automated static analysis |
| [Trail of Bits Differential Review](https://skills.sh/trailofbits/skills/differential-review) | 7.9K | Already installed; review security changes |
| [Trail of Bits Insecure Defaults](https://skills.sh/trailofbits/skills/insecure-defaults) | 6.5K | Configuration and fail-open reviews |

The [publisher repository](https://github.com/trailofbits/skills) showed about
7.6K stars and describes these workflows. Popularity is a discovery signal,
not a safety guarantee or an exhaustive ranking. Newly discovered candidates
were not installed, fully vetted or executed. Azure/Firebase/Supabase-specific
results do not fit this project's current stack.

## Configuration repair

Direct backend startup previously defaulted to `0.0.0.0` in development,
where built-in signing/encryption keys are allowed. This created unnecessary
network exposure when the host firewall allowed incoming connections. The
native gateway launcher already explicitly used loopback; this is not evidence
that the running native installation was compromised or exposed.

- Backend development startup now defaults to `127.0.0.1`.
- An explicit `API_HOST` remains supported. Production retains its container
  binding. Development Docker profiles explicitly bind inside the container
  so their reverse proxy and port mappings continue to work.
- The older `docker-compose.yml` now publishes MongoDB, API and frontend ports
  on host loopback only, and requires nonempty signing/encryption settings.
  This presence check does not certify key strength; example keys remain
  development-only. Production continues to enforce its existing checks.

These changes take effect on the next startup/container recreation. Running
services were not restarted. Intentional LAN sharing should use the documented
gateway setup and its explicit bind configuration.

## Review and verification

Traced authentication/token refresh, MFA, conversation ownership, approval
ownership and single-use claims, PDF export, DOCX extraction, provider transport,
and gateway input/output/context inspection. No additional high-confidence
exploitable application vulnerability was established in the sampled paths.

- Backend suite: **69 tests passed**, plus **10 security-header/CORS checks**.
- New binding regression opens actual sockets in isolated child processes:
  default development loopback, explicit container binding, production binding.
- Fresh backend and frontend `npm audit --json`: **zero known advisories** each.
- Both changed Compose profiles passed `config --quiet` using synthetic settings.
- `git diff --check` passed (line-ending notices only).

Existing tests use synthetic fixtures/mocked dependencies; they are not a live
database penetration test. No full .NET, extension, endpoint-agent, Python
dependency or container-image audit was performed in this follow-up. No Semgrep
scan, public deployment, live container startup or new model-accuracy evaluation
was performed. Existing project changes were preserved.

## Follow-up: local activation and live checks

Completed later on 16 October 2026. At the start of this follow-up only MongoDB
was running. Started the existing native launcher with voice enabled; it also
resumed the previously configured endpoint agent for the demo folder.

- MongoDB (27017), model provider (11434), inspection (8080), backend (5080)
  and frontend (3080) all listen on `127.0.0.1`.
- Inspection health reports `gateway-with-voice`, voice ready, Arabic NER and
  Arabic/English OCR available.
- Actual employee sign-in succeeded. Unauthenticated gateway access returned
  401; employee access to administrator settings returned 403.
- A harmless password-advice prompt passed through the running gateway to the
  real local model, returned a nonempty reply and passed output inspection.
  This smoke request creates ordinary activity records in the local app.
- The live security feature suite passed **8/8 tests**, using real MongoDB and
  inspection with a generated isolated test database, deleted on completion.
  It covered injection blocking, output protection, approval ownership/expiry/
  replay, MFA replay/session revocation, report permissions, evaluation and one
  actual voice inference. Its model replies are mocked; the separate smoke
  request above verified real model delivery.
- Fixture evaluation measured regional 12, DLP 32, injection 11, OCR 4 and
  output 3 cases. It recorded one injection false positive and no misses in
  these fixtures. These limited fixtures do not establish general accuracy.

The native app is available at http://localhost:3080. Docker containers were
not launched or recreated; the previous Compose validation remains the extent
of container verification.
