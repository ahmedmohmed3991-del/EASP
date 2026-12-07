# EASP baseline measurements

Baseline commit `eed8b5d613ccc4308e5300206f5d49bf78d547d4`. The figures below come from the existing evaluation reports. The T01 run records test execution separately.

| Measurement | Recorded value | Source |
| --- | --- | --- |
| Arabic held-out coverage | 216 of 422 labeled values fully covered (51.18%) across 200 texts | [Expert verification summary](../evaluation/expert-2026-10-23/verification-summary.json) |
| PII span coverage after repairs | 150 of 259 spans (57.9%) | [Delivery results](../delivery-results.md) |
| Social rules, micro-averaged | Precision 0.600, recall 0.571, F1 0.585 | [Delivery results](../delivery-results.md) |
| RawNet2 genuine false positives | 3 of 20 genuine clips flagged in a curated diagnostic subset; real-call performance remains unmeasured | [Delivery results](../delivery-results.md) |
| DLP latency | Median 84 ms, p95 464 ms, maximum 1,176 ms | [Delivery results](../delivery-results.md) |
| Document and OCR latency | Maximum 5,259 ms | [Delivery results](../delivery-results.md) |

## Baseline artifacts

Paths in this table are relative to the repository root. SHA-256 values cover the exact bytes stored in the baseline commit.

| Artifact | SHA-256 |
| --- | --- |
| [`docs/evaluation/protocol.md`](../evaluation/protocol.md) | `fdb1ef23bac9ed3dbbc5df49112b457c1b3277ca2fb6aae986553b0b857f4faa` |
| [`ai_service/models/xgboost_risk_engine.json`](../../ai_service/models/xgboost_risk_engine.json) | `d7a12db0c1afca85a2a4c0a4a965b58a14a324b02f5b0412677077c1c6aa7312` |

## Reproduce the T01 run

This section records the run configuration and observed assertion values from the T01 evidence. The measurement table above quotes the two evaluation reports.

The [T01 evidence](https://github.com/ahmedmohmed3991-del/EASP/issues/3#issuecomment-7485737939) contains the command outputs and clean-tree checks. Use a clean checkout of the baseline commit. Use the EASP Python 3.11.9 interpreter with PyTorch 2.14.1+cpu. Set `$py` to that interpreter and `$target` to a temporary dependency directory outside the checkout.

```powershell
& $py -m pip --disable-pip-version-check install --target $target pytest==9.2.0 openpyxl==3.1.5 PyMuPDF==2.2 python-docx==1.2.0
$env:PYTHONPATH = "$(Join-Path (Get-Location) 'ai_service');$target"
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTEST_ADDOPTS = '-p no:cacheprovider --tb=short'
$env:PYTEST_DISABLE_PLUGIN_AUTOLOAD = '1'
$env:HF_HUB_OFFLINE = '1'
$env:TRANSFORMERS_OFFLINE = '1'
& $py -m pytest ai_service/tests -q
Push-Location backend
npm ci --offline --no-audit --no-fund
npm test
Pop-Location
Remove-Item Env:AI_SERVICE_URL -ErrorAction SilentlyContinue
node backend/scripts/verify-live.cjs
```

The RawNet2 reference assertion is a known baseline failure. The CPU run returned `[0.115798, 0.884202]`, compared with `[6.592614e-04, 9.993407e-01]` at an absolute tolerance of `2e-5`. Clearing AI_SERVICE_URL restores the verifier's localhost default and deliberately reproduces the recorded connection failure. The documented Compose profile keeps inspection on its internal network.
