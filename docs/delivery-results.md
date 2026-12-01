# Nuvora delivery results and remaining repairs

Updated on 13 October 2026. Protected delivery, source recovery, encrypted synthetic restoration and current regression checks work locally. Broader evaluation exposed substantial detector limitations. Voice authenticity and broad regional detection remain experimental.

## Measured results

| Area | Observation | Scope |
| --- | --- | --- |
| PII | 146/259 spans initially covered; 150/259 (57.9%) after bounded credential/token repairs | Same 120 publisher-labeled synthetic Gulf/Levant texts; diagnostic comparison, not Egyptian population accuracy |
| Social rules | Micro precision 0.600, recall 0.571, F1 0.585 | 80 variants of 20 authored situations; misses/false alarms remain; no trained mBERT |
| Voice before mapping repair | All 40 spoof and all 20 genuine samples flagged as spoof | The original CNN-dominant pipeline failed all genuine examples |
| Reference-aligned RawNet2 baseline | 36/40 spoof detected, 4 missed; 17/20 genuine correct, 3 falsely flagged | Accuracy 88.3%, recall 90%, genuine false-positive rate 15%, F1 0.911 on this curated diagnostic subset; not real-call accuracy |
| Corrected documents | Exact email extraction/removal 28/30; another OCR spelling substitution was redacted; one low-confidence PNG rejected | 20/20 TXT/CSV passed; corrected synthetic PNG fixtures, not independent Arabic OCR accuracy |
| PDF export | Detected email absent from independent OCR; no source text layer; ordinary text readable; mask visually checked | One synthetic PDF; checks detected fields only |
| Load | 36/36 inspections successful, zero observed unsafe email results | 12 requests each at 1/2/4 workers; success p95 1.796/0.889/1.761 seconds; not full pipeline latency |
| Recovery | Fresh source API start; 18 collections/24 synthetic records restored through AES-GCM; tamper rejected before restore | Same-machine native BSON/JSON snapshot with prepared inspection environment; not Docker mongodump or clean-machine recovery |
| Browser | Secret block, PDF download, actual local-model chat, isolated incident practice, honest metrics and Arabic mobile notice passed | Temporary synthetic accounts disabled; synthetic audit records retained |

The latest DLP median/p95/max were 84/464/1,176 ms; voice inference median/p95 were 169/386 ms. Latest document/OCR maximum was 5,259 ms, so the three-second objective was not met uniformly. Do not attribute timing differences solely to source changes.

## Tested repairs

- Repeated values now use distinct annotation offsets: a two-email case moved from incorrectly reported precision/recall 0.5/0.5 to correct 1.0/1.0. The evaluator also uses nearest-rank p95.
- Explicit token/code fields, bounded Arabic contexts and JWT-shaped privacy candidates are credentials. JWT shape recognition does not validate token signatures or issuance. Regression cases include benign discussion to avoid broad keyword blocking.
- Active social metadata says `english-regex-heuristic`. Documentation no longer claims calibrated mBERT or zero voice false positives.
- The RawNet2 checkpoint matches official weights: `52d8ad5f524a0f600c7c876d7a157a8f06c44a03504d0b2795c852f5e42c9127`. Spoof is class 0; unknown weights are rejected before adopting that mapping. The unverified CNN is inactive. The 1,024-coefficient filter setting, Mel boundaries and residual computation now match the official pretrained graph. An independent reference signal differs by only `2.04e-8` in its class probabilities. Long recordings also include their previously omitted final window.
- The metrics screen shows dated scoped results rather than unsupported DLP/mBERT/XGBoost success figures. Voice results are experimental predictions, with a localized identity limitation notice.
- Browser rendering corrected Arabic OCR test inputs; it did not repair the recognition model.

Four delivery-repair tests and four native voice tests cover duplicate scoring, credential contexts, class orientation, unknown weights, reference parity and tail coverage. Core inspection/document/boundary checks are rerun in both Python profiles; native failure checks separately cover model/transcription failure. Frontend checks/build passed; transient Windows file locks required retries. Earlier P04 backend/extension/agent results retain their date/scope.

## Prioritized open repairs

| Priority | Work | Completion evidence |
| --- | --- | --- |
| Required first | Verify checkpoint provenance/class mappings and replace/revalidate unreliable voice configuration | Independent genuine/spoof performance; do not flip labels or tune thresholds on the test examples to manufacture success |
| Required | Close remaining credential-context leaks | Independent token/PIN/spoken-code cases and benign negatives |
| Required for broader regional claims | Specify/add supported identifiers, addresses and phone formats | Validated regional tests; medical/passport/employee/spoken identifiers are currently missed |
| Required for social intent claims | Obtain human-reviewed conversations and compare rules with a trained classifier | Independent conversational and Arabic results |
| Improvement | Broaden OCR testing and diagnose substitutions/rejections | Representative readable inputs; retain fail-closed thresholds |
| Optional | Public hosting and new modalities | Separate production readiness gates |

[Official RawNet2 data code](https://raw.githubusercontent.com/eurecom-asp/rawnet2-antispoofing/master/data_utils_LA.py) assigns bona-fide class 1; the official download is byte-identical to the local file. Its [configuration](https://raw.githubusercontent.com/asvspoof-challenge/2021/main/LA/Baseline-RawNet2/model_config_RawNet.yaml) and [model graph](https://raw.githubusercontent.com/asvspoof-challenge/2021/main/LA/Baseline-RawNet2/model.py) established the filter/computation corrections. The intermediate mapping-only result had 9 genuine false alarms and 17 spoof misses; reference alignment and complete window coverage now yield 3 and 4 respectively. No decision threshold was tuned against these cases. Preserve all intermediate results rather than hide unsuccessful iterations.

Records: [original baseline](evaluation/delivery-baseline.json), [credential repairs](evaluation/delivery-after-repairs.json), [mapping-only result](evaluation/delivery-final.json), [reference alignment](evaluation/delivery-reference-aligned.json), [current complete-window result](evaluation/delivery-latest.json), [independent reference parity](evaluation/rawnet-reference-parity.json), [load](evaluation/concurrency.json), [hardware](evaluation/hardware.json), [recovery](evaluation/recovery-rehearsal.json), [browser](evaluation/ui-rehearsal.json), [protocol](evaluation/protocol.md).

Recovery used the verified archive at `backups/source-baselines/20261013T154504Z/` with 377 source files and three native checkpoints. Later UI/documentation changes followed it. Historical voice-defense builders/reports contain unsupported 100%/zero-false-positive claims; use current evidence instead. Required model-quality repairs prevent P08 from being marked complete.
