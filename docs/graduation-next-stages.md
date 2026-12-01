# Nuvora graduation delivery plan

Prepared on 13 October 2026. The next milestone is a repeatable graduation demonstration supported by honest evaluation results. New feature development is paused while the team establishes a reproducible baseline, measures detection quality, fixes demonstrated weaknesses and finishes the defense materials.

## Decisions and planning assumptions

The agreed priorities are graduation delivery, a feature freeze, evaluation of the existing social-engineering rules before considering mBERT, and a local demonstration as the required delivery target. Public hosting is optional unless the supervisor requires it. On 13 October the user removed team ownership/capacity assignment (P01) from scope.

The original four-week working window is **13 October through 9 November 2026**, not a confirmed university deadline. Technical work has progressed against the task evidence below. Team assignment and capacity collection are outside the current scope; milestone role labels are descriptive, not assignments. Prefer sequential required work and cut optional hosting/features before reducing evaluation or demonstration reliability.

## Current progress

The project has protected chat, encrypted saved conversations, document inspection and PDF export, Arabic detection, browser submission guards, endpoint monitoring, incident workflows and an evaluation workspace. Security hardening and a deployment package are also present. Local verification is recorded in the October 10–13 reports.

Independent accuracy evidence remains limited. The active social-engineering detector uses English keyword rules, not trained mBERT inference. Voice inference is implemented, but independent voice accuracy is not established. The source checkout contains substantial changes beyond its latest commit, so that commit alone cannot reproduce the present application.

Use [the progress baseline](project-progress-baseline.md) to distinguish implemented capability, recorded checks and outstanding evidence.

## Milestones

| Window | Required work | Responsible role | Exit condition |
| --- | --- | --- | --- |
| Week 1, 13–19 October | Reconcile scope and claims; preserve the current source; rerun the existing checks; prepare independently labeled evaluation cases | Project coordinator, with security and evaluation owners | Current feature inventory, reproducible source milestone, check results and evaluation protocol exist |
| Week 2, 20–26 October | Evaluate DLP, Arabic/OCR, voice and social rules; measure inspection latency and failure behavior | Evaluation owner, with platform owner | Versioned results, error examples and a ranked repair backlog exist |
| Week 3, 27 October–2 November | Repair high-impact failures; compare before/after results; verify clean startup and recovery | Platform and security owners | Required workflows pass; remaining limitations are explicit; recovery is demonstrated |
| Week 4, 3–9 November | Rehearse the local demonstration; finish results, architecture, limitations and presentation materials | Project coordinator and documentation owner | A teammate can start and demonstrate the project using the written instructions |

## Work queue and completion criteria

| ID | Task | Prerequisite | Completion evidence |
| --- | --- | --- | --- |
| P01 | Removed from scope at the user's request | — | Cancelled; not counted as completed |
| P02 | Inventory the current feature set and reconcile README, architecture and report claims | None | Every graduation claim points to implementation or an explicitly labeled future item |
| P03 | Review tracked and untracked source, exclude secrets and runtime/data artifacts, then preserve a source milestone | P02 | Reviewed source commit or archive plus model/environment manifest; a commit identifier alone is insufficient |
| P04 | Rerun backend/frontend checks, production frontend build and applicable Python checks | P03 | Commands, environment, date, pass/fail/skip counts and failures recorded |
| P05 | Freeze labels, case identifiers, dataset provenance and evaluation splits before tuning | P02 | Evaluation protocol and independent test manifest |
| P06 | Run baseline detection and latency evaluation | P04, P05 | Per-category results, failures and resource measurements |
| P07 | Rank failures by leakage risk, blocking impact, frequency and repair cost | P06 | Required repairs separated from optional improvements |
| P08 | Repair and compare against the frozen baseline | P07 | Regression checks and comparable before/after results; any test-set reuse disclosed |
| P09 | Rehearse startup, service failure and encrypted backup restoration using disposable synthetic data | P04 | Successful clean start and restore; failed inspection prevents forwarding |
| P10 | Prepare and rehearse the defense | P08, P09 | Demonstration script, results tables, limitations and troubleshooting instructions |

**Current status: 8 of 9 active tasks complete; P08 remains partially complete. P01 was cancelled.** P02 has current claims and corrected active UI/metadata; P03 source is preserved; P04 checks passed. P05 frozen manifests/protocol, P06 scoped detection/timing/load results and P07 prioritized repairs are recorded. P09 passed same-machine source/API recovery and encrypted synthetic native restoration with explicit limits. P10 defense content and a real local browser walkthrough are prepared; a finished PowerPoint deck or independent teammate rehearsal is not claimed. P08 includes tested bounded repairs but remains open for required model-provenance, credential/coverage and social-quality gaps. See [delivery results](delivery-results.md) and [defense materials](graduation-defense-kit.md).

## Evaluation protocol

Use independently labeled cases that were not copied from detector patterns. Keep related examples, speakers and document templates together when splitting data to avoid leakage. Tune only on a development set. Freeze the test set before evaluation, and disclose any later reuse. Small samples support a scoped project result, not population-wide accuracy.

The following are initial workload targets, adjustable to available time and lawful dataset access. They are not statistical sufficiency thresholds.

| Component | Initial evaluation workload | Required measurements |
| --- | --- | --- |
| DLP text | 120 independent prompts, balanced across Arabic/English and sensitive/benign examples | Exact-span precision, recall and F1; missed secrets; false alarms by entity/language |
| Documents and OCR | 30 documents/images across Arabic/English, clean/scanned and difficult layouts | Extraction errors, entity misses, export readability and residual sensitive content |
| Voice defense | 60 independently labeled clips, including genuine/spoof and differing recording conditions where available | Confusion matrix, false-positive/false-negative rates and inference time; EER only with a suitable score-based protocol |
| Social-engineering rules | 80 independently annotated benign/attack texts or transcripts; include Arabic to expose coverage gaps | Precision/recall/F1 per label; benign keyword mentions; indirect attacks and language limitations |

For voice, record label provenance, model checkpoint and speaker/source separation. If suitable labeled audio is unavailable, report inference demonstrations separately and leave accuracy unestablished. Do not relabel arbitrary built-in audio to manufacture a benchmark.

Measure inspection separately from total model-response time. Record hardware, warmup, input size, sample count, median/p95 latency and failures. The original three-second objective is a target until measured for the specified workflow. Check sequential operation first, then a small concurrent load that fits the demonstration machine, recording memory and timeout behavior.

Required delivery criteria are: no observed forwarding of raw secrets in the defined critical regression cases; denied actions for unauthorized roles; failure of inspection stops forwarding; usable PDF exports pass visual and extraction checks; independent results and remaining errors are disclosed. Passing these cases does not prove zero leakage on arbitrary input.

## Upgrade decisions after evaluation

Prioritize observed secret leakage, incorrect authorization, unsafe failure behavior, corrupted exports and unreliable startup. Then address recurring false alarms, Arabic/OCR weaknesses, user confusion and performance bottlenecks.

A trained mBERT upgrade is conditional on available labeled data, a training owner, suitable compute and time for independent comparison. Keep the current rules as the baseline. Do not call keyword scores calibrated model probabilities. Keep multilingual similarity advisory until it has adequate evaluation; no automatic blocking based solely on its current smoke tests.

Public deployment, new deepfake modalities, PBX integration, universal traffic interception and endpoint tamper protection remain outside this delivery cycle. If public hosting becomes required, add the pending container/TLS/proxy/image-scanning/MFA/monitoring and production-recovery gates from [launch readiness](launch-readiness.md) before real-user access.

## Demonstration and defense

Rehearse benign protected chat, a blocked synthetic secret, Arabic/document redaction and PDF download, incident review, and a separately labeled voice-analysis example. Show the actual policy result and failures; do not guarantee a predetermined voice classification. Explain that endpoint scanning monitors folders and browser adapters cover recognized actions on enabled sites.

Prepare architecture and data-flow diagrams, a feature/status matrix, dataset and model provenance, reproducible result tables, limitations, and one repair with measured before/after evidence. Have a saved local evidence fallback for service failure, clearly labeled as recorded rather than live.

## Weekly progress review

At each milestone, record completed task IDs, linked evidence, open failures and the next achievable work. Track passed delivery criteria and remaining blockers rather than an unsupported completion percentage. A feature is complete only when its implementation, verification and documentation agree.

If time runs short, preserve the reliable local demonstration and honest results. Cut public hosting and optional model/features first. A failed check reopens the associated task; it does not become complete because the planned date has passed.
