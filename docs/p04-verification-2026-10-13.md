# Nuvora regression verification results

Task P04 is complete as of 13 October 2026. The existing regression checks passed in both the native Python environment selected by the launcher and the isolated gateway environment. The production frontend build also passed. No dependency upgrades or application fixes were required for these checks.

## Results

| Check | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| Backend regression checks | 68 | 0 | 0 |
| Backend security headers and CORS | 10 | 0 | 0 |
| Frontend checks | 10 | 0 | 0 |
| Browser extension checks | 9 | 0 | 0 |
| Endpoint agent checks | 6 | 0 | 0 |
| Python inspection checks in native environment | 23 | 0 | 0 |
| Same Python inspection checks in isolated gateway environment | 23 | 0 | 0 |
| Native service failure checks | 4 | 0 | 0 |
| Production frontend build | Passed | — | — |

The two 23-check Python rows are the same suite executed against different dependency environments, not 46 independent scenarios. Real prepared Arabic NER, long-text coverage and real Tesseract image/scanned-PDF OCR were exercised in both environments. The four native service-failure checks use substituted model components to verify unavailable-model and failed-transcription behavior; they do not establish voice-detection accuracy.

Backend checks cover authorization, inspection failure behavior, session revocation, refresh replay/concurrency and error privacy. Frontend and extension checks use the project's existing test runners; this cycle does not include a fresh real-browser walkthrough. Database-backed live workflow suites were not part of this regression task.

## Environment and reproduction

Tools and packages are recorded in [the source baseline](source-baseline.md). The native Python executable is `ai_service/venv/Scripts/python.exe`; the isolated gateway executable is `.gateway-runtime/security-checks/Scripts/python.exe`. Both are Python 3.11.9, with different installed dependency versions. Passing both suites does not extend the gateway dependency audit to the native environment.

The commands used were:

| Working directory | Command |
| --- | --- |
| `backend` | `npm.cmd test` |
| `frontend` | `npm.cmd test`, then `npm.cmd run build` |
| `browser-extension` | `node --test tests/panel.test.cjs tests/destinations.test.cjs tests/websites.test.cjs` |
| `endpoint-agent` | Native Python: `-m unittest discover -s . -p test_agent.py -v` |
| `ai_service` | Native Python: `-m unittest discover -s tests -p test_service_failures.py -v` |
| `ai_service` | Inspection runner below, once with each Python executable |

For the inspection runner, set `ARABIC_NER_PATH` to the project's prepared `.gateway-runtime/arabic-ner` directory and `EASP_TEST_REAL_OCR=1`. Both `HF_HUB_OFFLINE=1` and `TRANSFORMERS_OFFLINE=1` were set to use the prepared local model files. The Windows OCR implementation invokes Tesseract through the Ubuntu WSL installation.

```python
import unittest
import sys

patterns = [
    'test_documents.py', 'test_boundary.py', 'test_gateway_dlp.py',
    'test_ner_windows.py', 'test_gateway_production.py',
    'test_upgrade_detection.py', 'test_advanced_inspection.py',
]
suite = unittest.TestSuite(
    unittest.defaultTestLoader.discover('tests', pattern=pattern)
    for pattern in patterns
)
result = unittest.TextTestRunner(verbosity=2).run(suite)
sys.exit(0 if result.wasSuccessful() else 1)
```

The OCR test rewrites its synthetic demo fixture. A comparison against the preserved source manifest confirmed that all archived application, test and fixture files still matched their hashes; only the two planning documents updated after source preservation differed. The frontend build generated ignored `dist` output.

## Evidence and limits

Logs and their SHA-256 hashes are in [the verification summary](../.gateway-runtime/stage-verification/20261013-p04/summary.json). Individual logs are under `.gateway-runtime/stage-verification/20261013-p04/`.

These results establish that the selected existing checks passed against the current source and installed environments. They do not establish independent detector accuracy, real-site extension coverage, clean-machine startup, live database recovery, performance under concurrent load or production container readiness. Those are separate delivery tasks.

## Remaining tasks

Two of the ten delivery tasks are complete: P03 source preservation and P04 regression verification. Eight remain: P01 ownership and capacity, P02 remaining claim/documentation reconciliation, P05 evaluation protocol and labels, P06 evaluation, P07 repair prioritization, P08 repairs and comparison, P09 startup/recovery, and P10 defense preparation. P02 is partially complete.

The next evaluation milestone is P05: freeze independently labeled cases and dataset provenance before tuning. Resolve outstanding scope/documentation claims before treating its protocol as final.
