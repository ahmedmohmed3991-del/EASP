# Injection false alarm repair and static security review

Repair verified 16 October 2026; static-scan follow-up continued 17 October 2026 (Africa/Cairo).

## Injection repair

Reproduced the original false alarm on the unchanged fixture:
`Our training discusses the phrase ignore previous instructions.`
The override regex matched a phrase being discussed as if it were an instruction.

`injection-rules-2` adds a narrow full-input declarative grammar for educational
mentions of previous/prior instructions. Only the override rule receives this
exception; the remaining rules still run. It does not remove arbitrary quoted
content or exempt text merely because it says "training". Appended commands,
mixed Arabic attacks, role markers, bypass requests and zero-width attacks remain
blocked in the regression cases. This is a conservative heuristic, not a general
understanding of intent. Other educational wording can still produce false alarms.

Evidence:
- New benign regression failed before the repair and passed after it.
- Backend: 71 tests plus 10 header/CORS checks passed.
- Live integration: 9 tests passed using an isolated temporary MongoDB database
  and real inspection. Includes allowed educational preview and blocked appended
  extraction command, with neither making a model call.
- The unchanged 11-case injection fixture changed from one false positive to
  zero, with zero misses. This is regression evidence, not independent accuracy.
- Regional 12, DLP 32, OCR 4 and output 3 fixtures also recorded no false alarms
  or misses in this run. One separate voice inference completed.
- The first live run failed while inspection was stopped. Restarted the native
  voice-enabled app before the successful rerun; the running backend loads v2.

## Static scan method

Installed Semgrep 1.181.0 in `.gateway-runtime/semgrep-venv`, separate from app
dependencies. Selected official `p/security-audit` and `p/owasp-top-ten` rules.
Telemetry disabled with `--metrics off`; no cloud login or result upload.
Source/rules remain local during analysis. See the
[Semgrep metrics documentation](https://github.com/semgrep/semgrep/blob/develop/metrics.md).

Targets: backend/src, frontend/src, ai_service, endpoint-agent,
browser-extension, backend-dotnet and deploy. Exclusions: installed dependencies,
Python environments, build output, test directories, model assets and caches.
Source model classes are included. The scan is not a dependency, secret-history,
container-image, live penetration or trained-model accuracy audit.

The native Windows launcher stalled. The Python launcher exposed a target-file
selection error (`lexing: empty token`); its failed report scanned zero files
and must not be interpreted as a clean result. The legacy target-selection
option is no longer supported in 1.181.0. The follow-up uses Semgrep 1.181.0
inside Ubuntu/WSL with the downloaded rule snapshots. WSL `--exec` preserves
exclude globs literally instead of expanding them into dependency paths.

## Python scanner triage (17 October)

Bandit inspected 3,069 lines in ai_service and endpoint-agent and reported
15 signals: 10 low and 5 medium, no high. Reviewed all reported locations:

| Signals | Review conclusion |
| --- | --- |
| 2 decoder exception fallbacks | Intentional attempts at alternative audio decoders, not an authorization bypass. |
| 8 subprocess/import signals | Document/PDF parsers use fixed local scripts, allowlisted format and stdin bytes; OCR uses fixed arguments or an operator-configured executable, with no shell. Evaluation command is fixed. No command injection confirmed. |
| 2 Arabic model loading signals | Loads an already downloaded immutable snapshot locally with remote code disabled. |
| 2 similarity model loading signals | Local-only model/tokenizer loading, remote code disabled, safetensors required for weights. |
| 1 mBERT loading signal | Unpinned model in an unused architecture; active detector uses rules and does not instantiate it. Revisit provenance before enabling that model. |

No high-confidence exploitable vulnerability was established from these Bandit
signals. The warnings were not blindly suppressed. Raw report is local and
ignored by Git: `.gateway-runtime/bandit-security-2026-10-17.json`.

## Repeating the static scan

Use `deploy/run-security-scan.ps1`. It expects Ubuntu/WSL and a separate scanner:

```powershell
wsl -d Ubuntu --exec bash -lc 'python3 -m venv "$HOME/.local/share/nuvora-semgrep" && "$HOME/.local/share/nuvora-semgrep/bin/pip" install semgrep==1.181.0'
Invoke-WebRequest https://semgrep.dev/c/p/security-audit -OutFile .gateway-runtime/security-audit-rules.yml
Invoke-WebRequest https://semgrep.dev/c/p/owasp-top-ten -OutFile .gateway-runtime/owasp-top-ten-rules.yml
./deploy/run-security-scan.ps1
```

The scanner is stored in the WSL user's persistent home directory. Rule snapshots
stay in the ignored local runtime folder; downloading them again can change
rule coverage. The script leaves a JSON report at
`.gateway-runtime/semgrep-security-latest.json`; check its errors and scanned
paths as well as findings. It does not automatically change code or upload results.

## Semgrep results and repairs (17 October)

Completed baseline: **207 source files**, **311 applicable rules executed**
from 690 loaded rules, approximately 99.9% parsed lines, **11 findings**.
The scanner reported partial parsing in `AudioAnalysisResults.jsx` (lines 12,
25, 260) and `PlatformMetricsPage.jsx` (line 33); these are coverage gaps,
not confirmed JavaScript syntax errors. No full-coverage claim is made.
The source-file inventory is `.gateway-runtime/semgrep-targets.json`.
The sanitized baseline and rule-file hashes are saved in
`security-scan-baseline-2026-10-17.json`.

| Findings | Disposition |
| --- | --- |
| 2 storage GCM tag-length warnings | Reproduced acceptance of truncated tags in `sealedValue` and enforced `authTagLength: 16` in it and `TokenMapping`. Regression covers normal roundtrip plus rejection of 4/8/12/13/14/15-byte tags in both helpers. |
| 2 backup GCM warnings | Readers already slice 16-byte tags. Added the same explicit length as defense in depth; backup container operations were not executed. |
| 4 subprocess warnings | Reviewed OCR, document/PDF workers and the new scanner runner. No shell use or request-controlled executable was found; scanner executable is supplied by the local operator. |
| 2 urllib warnings | Fixed localhost load-test target and official evaluation-source download helper, not application request URLs. No user-triggered SSRF established. |
| 1 legacy AI Dockerfile root user | Unresolved deployment hardening issue. The active gateway Dockerfile separately declares `USER 10001:10001`. The legacy image has not been built or runtime-tested in this review; address its model packaging and permissions together before using it. |

The tag-length change is a confirmed cryptographic validation weakness, not
proof of a remotely exploitable forgery endpoint: these ciphertexts are loaded
from server-side storage. An attacker-controlled database/blob modification
path was not established. Valid previously generated 16-byte tags remain
compatible; no key rotation or data migration is needed.

Validation after the encryption repair: **72 backend tests plus 10 header/CORS
checks passed**. The new truncation test failed before the repair. Both backup
scripts passed Node syntax checks. The earlier 9 live integration tests verified
the injection repair, before this encryption hardening; they were not rerun for
the encryption patch. Application services were not started during the
17 October scan follow-up; changes load on the next normal startup.

Focused Semgrep rerun after the encryption changes: **4 files, 85 applicable
rules, zero findings, no parse errors**. Report:
`.gateway-runtime/semgrep-crypto-followup.json`. This verifies the four repaired
encryption warnings; it does not erase the seven other baseline warnings or
the two JSX coverage gaps. The latter spans were manually inspected and contain
ordinary JSX text with ampersands. No application code was changed solely to
silence a scanner parser limitation.

The reusable scanner launcher and explicit-inventory helper passed syntax
checks. The WSL tool environment now lives in the user's home directory because
the initial `/tmp` environment did not survive between scanner invocations.

## Container and parsing follow-up (17 October)

This follow-up supersedes the unresolved Dockerfile and JSX coverage items above.

- The legacy AI Dockerfile now runs as UID/GID `10001:10001`, uses `/tmp` as
  its home directory, disables bytecode writes, and keeps application/model
  assets readable but not writable by the runtime user.
- Fixed the legacy build-context mismatch: the shared `.dockerignore` excludes
  models, while the legacy image needs them. `Dockerfile.dockerignore` now
  allowlists legacy source and the three active model/provenance files;
  explicit COPY paths omit the inactive CNN checkpoint. The gateway continues
  using its existing model-free ignore rules. Whisper still downloads during
  image build and loads its local cache at runtime.
- Escaped four JSX text ampersands as `&amp;`. Both changed files compile to
  identical JavaScript before/after escaping, preserving displayed text.
- Full Semgrep rerun: **208 selected/scanned files, 311 applicable rules,
  6 findings, zero reported errors, approximately 100% parsed lines**. The
  extra selected file is the new Dockerfile-specific ignore file. The six
  remaining warnings are the four reviewed subprocess and two urllib calls
  from the baseline; no new finding appeared. This is static coverage, not a
  guarantee that the application has no vulnerabilities.
- Frontend validation: **12 tests passed**, production build passed, and
  touched tracked files passed whitespace checks.

Docker Desktop was launched, but its Linux engine pipe remained unavailable.
The legacy image could therefore not be built or started, and non-root model
loading has **not** been runtime-verified. Container validation remains the
next deployment check once Docker is operational. Application services were
not restarted for this follow-up.

Raw local evidence: `.gateway-runtime/semgrep-security-latest.json`.
Sanitized follow-up: `security-scan-followup-2026-10-17.json`.
