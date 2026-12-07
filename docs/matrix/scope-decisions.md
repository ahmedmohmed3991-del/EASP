# EASP evaluation scope decisions

These decisions define the evaluation targets in the [matrix](../../data/matrix/matrix.csv). The [evaluation protocol](../evaluation/protocol.md) defines the scope of the existing measurements.

## Arabic person names

**Options and cost.** Adding standalone person names would require a separately annotated Arabic name set, independent review of ambiguous terms, and a new false-positive estimate. Keeping names outside standalone coverage leaves some personal data unmeasured and preserves the interpretation of the existing span results.

**Decision.** Exclude standalone names in **P9**. In **P10**, evaluate supported identifiers in records that also contain names. Assign no name-detection credit for redacting other fields. Carry that distinction into the results report. The existing PII set has no person-name class.

**For the committee.** The reported span measurements cover the source's labeled identifier classes, and standalone name detection requires a separate evaluation.

## Encoded payloads

**Options and cost.** Testing a finite, approved set permits repeatable inspection and requires format-specific fixtures. Expanding the claim to arbitrary representations increases verification work and the risk of mistakenly treating ordinary content as protected data.

**Decision.** Limit **P16** to representations with approved synthetic fixtures and successful inspection. Score redaction of supported identifiers after that inspection. A representation whose inspection cannot be established is outside the redaction result. Delivery decisions continue to follow the applicable policy.

**For the committee.** The encoded-content result applies only to the representations explicitly covered by the test set.

## Dotless Arabic

**Options and cost.** A dedicated detector could add coverage but would need its own labeled set and false-positive analysis. Matching ambiguous text broadly could also redact ordinary words. Exclusion leaves a known gap and avoids counting ambiguous matches as verified protection.

**Decision.** Mark **P17** provisionally out of scope for the baseline. Keep it visible so coverage reports retain the gap. Any later change needs an observed false-positive count and its benign-fixture denominator before expanding the claim.

**For the committee.** Dotless Arabic is recorded as a coverage gap until a separately measured method can establish its error trade-off.

## Language coverage

**Options and cost.** Focusing extension evaluation on Modern Standard Arabic and Egyptian Arabic keeps annotation and review bounded. Extending the same claim to Gulf and Levant varieties requires separate, representative evaluation for each range and more review of false positives.

**Decision.** Set Modern Standard Arabic and Egyptian Arabic as the scope for new evaluation fixtures. Report the existing Gulf and Levant PII results as a separate publisher-labeled diagnostic measurement. Preserve its source distribution and interpretation.

**For the committee.** The scope of the new fixtures and that of the existing Gulf and Levant diagnostic are reported separately.
