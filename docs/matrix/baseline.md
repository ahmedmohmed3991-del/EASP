# EASP baseline measurements

Baseline commit `eed8b5d613ccc4308e5300206f5d49bf78d547d4`. The figures below come from the existing evaluation reports. The T01 run records test execution separately.

| Measurement | Recorded value | Source |
| --- | --- | --- |
| Arabic held-out coverage | 216 of 422 labeled values fully covered (51.18%) across 200 texts | [Expert verification summary](../evaluation/expert-2026-10-23/verification-summary.json) |
| PII span coverage after repairs | 150 of 259 spans (57.9%) | [Delivery results](../delivery-results.md) |
| Social rules, micro-averaged | Precision 0.600, recall 0.571, F1 0.585 | [Delivery results](../delivery-results.md) |
| RawNet2 genuine false positives | 3 of 20 genuine clips | [Delivery results](../delivery-results.md) |
| DLP latency | Median 84 ms, p95 464 ms, maximum 1,176 ms | [Delivery results](../delivery-results.md) |
| Document and OCR latency | Maximum 5,259 ms | [Delivery results](../delivery-results.md) |

## Baseline artifacts

SHA-256 values cover the exact bytes stored in the baseline commit.

| Artifact | SHA-256 |
| --- | --- |
| [Evaluation protocol](../evaluation/protocol.md) | `fdb1ef23bac9ed3dbbc5df49112b457c1b3277ca2fb6aae986553b0b857f4faa` |
| [XGBoost risk engine](../../ai_service/models/xgboost_risk_engine.json) | `d7a12db0c1afca85a2a4c0a4a965b58a14a324b02f5b0412677077c1c6aa7312` |
