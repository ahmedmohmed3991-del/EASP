# Nuvora delivery evaluation protocol

Frozen on 13 October 2026 before detector changes. This measures local behavior and identifies repairs; it is not production accuracy or an independently human-reviewed conversational benchmark.

| Set | Selection and annotation | Limits |
| --- | --- | --- |
| PII | 120 test and 40 development texts from [Sitr](https://huggingface.co/datasets/mabahboh/sitr-arabic-pii), revision `9635384c7e241c57258ac8db73120deba3f34223`; publisher synthetic character spans; Apache-2.0 | Gulf/Levant distribution, no person-name class, no independent human review |
| Voice | 60 [official ASVspoof LA demonstration samples](https://nii-yamagishilab.github.io/samples-xin/main-asvspoof2019.html); 20 bona-fide and 40 spoof labels from table headings | Curated related utterances; checkpoint training overlap unknown; official page states Open Data Commons Attribution License |
| Social | 80 variants of 20 authored semantic situations | Synthetic diagnostic cases, not independent human labels |
| Documents | 10 TXT, 10 CSV, 10 browser-rendered PNG email cases | Synthetic reserved-domain identifiers; not population OCR accuracy |

PII is shuffled with fixed seeds and deduplicated across splits, without detector-output filtering. Original annotation offsets are checked against source text. `medicine_name` is excluded following the publisher's non-identifier mapping; other annotated types, including unsupported regional types, remain in the denominator. Source files/manifests/audio are hashed. No voice threshold or class orientation was tuned on these samples.

PII metrics distinguish full span coverage and exact boundaries without assuming label-type equivalence. Unmatched detections may be legitimate entities absent from the source ontology, so they are not independently verified false positives. Social results use per-label/micro metrics; voice uses the existing threshold and full confusion matrix. Report voice false positives alongside accuracy/F1. EER, calibration and real-call generalization are not established.

Document checks distinguish exact extraction, detected-email redaction and rejection. Visual review found that the initial Pillow renderer lacked Arabic shaping. Its Arabic OCR results are unsuitable. Corrected browser-rendered fixtures have new hashes; their higher score is a fixture correction, not an application accuracy improvement.

Record warmup separately and use nearest-rank p95. Voice timing covers loaded-model inference with two Torch CPU threads, excluding Whisper/policy/model-response time. Document timing includes extraction and DLP. The separate load check makes 12 requests each with 1/2/4 workers. Hardware includes a post-load memory observation; process lifetime peak is not an isolated benchmark peak.

Preserve `delivery-baseline.json`. After-repair PII/social results reuse the original diagnostic manifests, whose results informed priorities; they are no longer untouched final holdout evidence. Added credential contexts use development examples. Freeze a fresh independent final set before claims of generalization.

Reproduce acquisition with `deploy/baseline/prepare-evaluation.py`, correctly shaped PNGs with `prepare-ocr-fixtures.cjs`, detection with `ai_service/run_delivery_evaluation.py` and a new output name, and bounded load with `measure-concurrency.py`. Use the recorded native Python/Playwright/Chrome environments. Keep attribution notices with externally sourced data.
