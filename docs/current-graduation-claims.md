# Nuvora current architecture and graduation claims

Use this register for the current defense. Historical proposals and notebooks record intended architecture, planned datasets and some simulated figures. Earlier DOCX/PDF/HTML guides remain dated references; current implementation and linked measurements take precedence.

## Active architecture

```mermaid
flowchart LR
    U[Employee browser] --> F[React workspace]
    F --> B[Node API authentication and policy]
    B --> I[Local Python inspection]
    I --> D[DLP patterns and Arabic NER]
    I --> V[Optional voice models and transcription]
    I --> S[English social keyword rules]
    B --> L[Configured local model provider]
    L --> B
    B --> M[MongoDB encrypted records and audit]
    B --> A[Analyst and incident workflows]
```

The native launcher serves frontend 3080, Node API on loopback 5080, inspection on loopback 8080 and model provider on loopback 11434. The gateway checks input, saved context and output. The .NET backend and mBERT architecture are preserved alternatives/design material, not the active Node gateway implementation.

## Claim register

| Claim | Current scope and evidence |
| --- | --- |
| Sensitive-data protection | Structured patterns and Arabic NER with policy enforcement and encrypted mappings. The active DLP engine does not run Presidio/spaCy merely because older documents mention them. |
| Voice defense | Auto selection prefers installed XLS-R; RawNet2 can be selected explicitly or when the XLS-R directory is absent. The result identifies the model used. RawNet2 reference parity and the existing XLS-R diagnostics are documented separately. CNN is retained but inactive. Independent Arabic accuracy, calibration and real-call reliability remain unestablished. |
| Social-engineering detection | English keyword indicator scoring; trained mBERT inference is not active. |
| Risk and policy | Deterministic policy decisions. Optional XGBoost is validation-unverified in service health; do not claim independently validated ML fusion. |
| Audit | Hash chaining and application controls provide tamper evidence; privileged database modification remains possible. |
| Endpoint protection | Selected-file monitoring, device health, retry and rescanning; no universal transfer blocking or tamper protection. |
| Browser protection | Opt-in adapters for recognized actions; not universal traffic interception. |
| PDF export | Fresh inspection and raster export remove detected regions/source objects; detection/OCR can miss fields. |
| Similarity | Experimental advisory comparison; smoke tests do not establish accuracy or justify automatic blocking. |
| Deployment | Local app and prepared production configuration. Public hosting and Linux production readiness remain pending optional gates. |

## Evidence boundaries

[The 23 October expert round](expert-round-2026-10-23.ar.md) froze 100 new development and 200 new test cases from the externally published synthetic Sitr source, excluding exact texts from the earlier 160 cases. Final full-span coverage was 216/422 annotated fields (51.18%) on the 200 new test cases with Arabic NER enabled. This is coverage relative to publisher labels, not overall accuracy or an Egyptian benchmark; same-source template overlap can remain. Voice inventory found no new eligible independent labeled recordings. The round also repaired authenticated MFA revocation races and clarified bilingual protection receipts.

[P04 verification](p04-verification-2026-10-13.md) records actual checks in both Python environments. Synthetic fixtures and controlled model responses validate the specified workflows, not independent detector accuracy.

External PII/audio manifests are under `docs/evaluation/`. PII is publisher-labeled synthetic data; audio labels come from an official curated table. Training overlap and real-world generalization remain unresolved. New social/OCR challenges are synthetic and not independently human-reviewed.

No target becomes a measurement merely because it appears in a proposal or notebook. Distinguish inspection, model-response time, warmup and concurrent load.

The old roadmap's Phase 0 statement is historical. Notebook cells marked simulated remain simulated. The dataset catalog distinguishes acquisition from proposed usage. The older gateway guide's 21/24 result is an earlier scoped run; the later saved 23/24 synthetic result is not a full benchmark. Cite current results with their own dates, source hashes and sample counts.
