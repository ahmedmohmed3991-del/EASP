# Nuvora graduation defense kit

Present a working cybersecurity prototype, its actual evidence and measured limitations. Protected AI delivery is the strongest demonstration. Voice implementation bugs were corrected, but detection remains experimental and has errors on the curated sample set.

## Presentation content

| Slide | Main message | Evidence |
| --- | --- | --- |
| 1 | Nuvora protects employee AI workflows | Objective and local workspace |
| 2 | Prompts/documents/replies can carry sensitive content | Fictional credential example |
| 3 | Identity, inspection, policy, delivery and audit form the architecture | Current claims register diagram |
| 4 | Core protection includes chat/context/output, documents, roles and encryption | Feature/status register |
| 5 | Browser/endpoint integrations have boundaries | Recognized-site actions versus folder monitoring |
| 6 | Evaluation freezes sources and labels before measurement | External PII/audio and scoped synthetic challenges |
| 7 | Broader evaluation exposed gaps | 150/259 PII coverage; social F1 0.585; current voice baseline has 3/20 genuine false alarms and 4/40 spoof misses |
| 8 | Repairs improve correctness and bounded coverage | Repeated-email metric fix, credential regression and truthful UI |
| 9 | Delivery and recovery were rehearsed | Real browser, fresh API startup, encrypted restore and tamper rejection |
| 10 | Further work follows measured failures | Model provenance, conversations, regional/OCR coverage; optional hosting |

This is slide content and speaking guidance, not a finished PowerPoint deck. Do not substitute historical simulated figures for current results.

## Eight minute demonstration

1. Sign in locally as an employee and show restricted operations destinations.
2. Open **Graduation demo**, inspect its synthetic secret and explain the actual block/no-forward decision.
3. Load the synthetic PDF, preview/export, and show the black mask plus readable ordinary text. Explain detection limits.
4. Use typed fallback for a benign protected request to the actual local model. Transcription is different from authenticity analysis.
5. Complete the practice incident; explain that it does not close real incidents.
6. As an analyst/admin, show saved evaluation separately from live telemetry and state the failed voice finding.
7. Show recovery evidence and one before/after repair. If a live service fails, use clearly labeled recorded evidence rather than simulate success.

The automated browser walkthrough completed these steps and checked the Arabic mobile voice notice. A teammate's independent hands-on rehearsal is still useful and has not been claimed as completed.

## Speaker opening

“Our contribution is a controlled security workflow: authenticate, inspect, enforce policy, protect model delivery and record the decision. We tested that workflow separately from model accuracy. Broader evaluation found coverage gaps and severe voice false positives, which remain experimental limitations. We corrected misleading claims and prioritized repairs using these results.”

## Questions and answers

| Question | Evidence-based answer |
| --- | --- |
| Is this cybersecurity or AI research? | Identity, enforcement, encryption, failure behavior and audit are the engineering contribution. Models are inspection components. |
| Do you run mBERT? | No. Active social analysis uses English rules; the architecture is historical design material. |
| What is your accuracy? | There is no single population score. State separate dataset sizes, coverage/F1/confusion matrix and limitations. |
| How did you repair voice? | Official checkpoint identity resolved the class mapping; official configuration/graph resolved filter and computation mismatches. Unknown CNN scoring is inactive and all audio windows are inspected. Remaining errors and missing real-call calibration are disclosed; no threshold was tuned on these examples. |
| Is endpoint/browser coverage universal? | No. Folder monitoring does not block all transfers; adapters cover recognized enabled-site actions. |
| Is PDF export guaranteed safe? | It removes detected regions/source objects. OCR/detection can miss fields, so review remains necessary. |
| Did you meet three seconds? | Bounded text inspection did in this run. Some document inputs exceeded it; full model/telephony latency is not established. |
| Can you recover? | A source copy with fresh Node dependencies started on this machine, and an encrypted synthetic native snapshot restored. Production and clean-machine recovery are separate. |
| Is it publicly deployed? | No. Required delivery is local; hosting has separate pending gates. |

Use [current claims](current-graduation-claims.md), [delivery results](delivery-results.md), [protocol](evaluation/protocol.md) and frozen manifests. Keep source/model/environment records available. Rehearse startup on the presentation laptop. Keep screenshots as labeled fallback evidence and avoid historical unsupported figures.
