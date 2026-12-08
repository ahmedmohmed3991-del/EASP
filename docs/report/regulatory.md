# Regulatory note: Egypt's Personal Data Protection Law, as it stands on 8 December 2026

This note ties the matrix to obligations a reader already has. It gives no legal advice, and it does
not claim that this project makes anyone compliant. Every date below carries the source it came from.

## Timeline

| Date | What happened | Source |
| --- | --- | --- |
| 2020 | Personal Data Protection Law No. 151 of 2020 (PDPL) issued | A&O Shearman, 18 Nov 2026 (framework description) |
| 2025 | Executive Regulations issued under Decree No. 816 of 2025, starting a one-year transition period | A&O Shearman, 18 Nov 2026; CMS Legal update on Decree 816 of 2025 |
| 31 October 2026 | The one-year grace period ends; processing without a licence or permit becomes a breach of the PDPL | Habib Al Mulla and Partners, 10 Nov 2026 |
| 1 November 2026 | The framework becomes fully enforceable | A&O Shearman, 18 Nov 2026 |
| by 10 November 2026 | The PDPC's online portal is live, offering company profiles and DPO registration | Habib Al Mulla and Partners, 10 Nov 2026 |
| ongoing | Breaches must be reported to the PDPC within 72 hours of awareness, immediately where national security is involved; data subjects must be told within three working days of notifying the PDPC | A&O Shearman, 18 Nov 2026 |

Sources:
- https://www.aoshearman.com/en/insights/ao-shearman-on-data/egypt-personal-data-protection-law-grace-period-ends-and-full-compliance-is-required (published 18 November 2026)
- https://habibalmulla.com/egypts-pdpc-launches-its-portal/ (published 10 November 2026)
- https://cms.law/en/int/legal-updates/egypt-s-pdpl-executive-regulations-issued-one-year-compliance-countdown-begins

Two corrections to the working draft of this note, recorded rather than quietly dropped:

1. The Executive Regulations were not published on 1 November 2026. They are Decree No. 816 of 2025,
   issued in 2025, and their one-year transition period is what ended on 31 October 2026. What happened
   on 1 November 2026 is that the framework became fully enforceable.
2. "No penalties have been announced yet" is not something these sources support. The PDPL itself sets
   fines from EGP 50,000 to EGP 5 million, doubled for repeat offences, with imprisonment available for
   some offences. What can be said is narrower: the sources reviewed here report no published PDPC
   enforcement decision. That is an absence of reporting, not a statement that no decision exists.

## What each matrix layer touches

Obligations are named as the PDPC's own seven principles (lawfulness and transparency, purpose
limitation, data minimisation, accuracy, storage limitation, integrity and confidentiality,
accountability), since that is the vocabulary a reader will meet in the guidance.

| Matrix layer | Cells | Obligation it touches | What the cell measures |
| --- | --- | --- | --- |
| P, payload | P1 to P5, P7, P11, P16, P17 | Data minimisation and integrity and confidentiality | Whether Arabic national IDs, phone numbers, IBANs, names, encoded payloads and dotless spellings are detected before they leave the boundary |
| C, channel | C2 to C5, C9 to C13 | Integrity and confidentiality across media; breach notification starts the 72-hour clock | Whether a value survives in an exported PDF, an OCR path or a document metadata field, which is the difference between a contained incident and a reportable one |
| K, control plane | K6, K9, K10, K12 | Accountability: record of processing, licence conditions, and the duty to stop processing when it cannot be controlled | Whether a misconfigured instance, a stale session, an audit write failure or a replayed submission is refused rather than silently accepted |
| D, cross-modality | D1 to D6 | Integrity and confidentiality when the data arrives as speech rather than text | Whether a spoken value is recovered after transcription, and whether a miss is an ASR error or a policy failure |

## What this note does not say

- It does not say the platform is compliant, certified, or a substitute for a licence, a DPO
  registration, a record of processing or a data protection impact assessment.
- It does not interpret the PDPL. Where a cell touches an obligation, the mapping says which principle
  the cell exercises, not what the law requires of a particular controller.
- It does not rely on a date it could not source. The two claims above that could not be supported were
  corrected here rather than repeated.
