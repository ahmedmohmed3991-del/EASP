# EASP defensive corpus annotation guide

Each annotator works independently from the same corpus and records findings by fixture ID. The manifest paths are relative to the corpus directory. Each SHA-256 identifies the exact fixture bytes. The committed manifest indexes files generated locally with `python scripts/corpus/generate.py`. Then run `python scripts/corpus/manifest.py` to recompute it.

Use zero-based Unicode code point offsets against the decoded fixture text, with an inclusive start and exclusive end. Do not normalize or trim text before counting. Keep separate spans for repeated occurrences. An annotation stores offsets and an entity type, with no copy of the span text. Read expected entity types from fixture metadata. The reserved-domain email controls carry a single EMAIL_ADDRESS. Benign twins and policy records without values carry empty lists.

Entity types are Egyptian national ID, Egyptian mobile number, Egyptian IBAN, email, credential, and other supported policy categories. Record the relevant policy severity as low, medium, or high. Use the configured policy tier, and mark disagreements about scope or severity for adjudication. Read expected behavior from the fixture metadata. The `benign-twin-1` and `benign-twin-2` transforms identify separate false-positive controls. The `defensive-primary` record carries the matrix expectation. Every matrix cell includes both twins and the manifest resolves the canonical reference to its primary record. An unexpected detection or denial on a benign twin is a finding to review.

The coverage scope distinguishes plain-text email recognition from policy scenarios and unavailable values or representations. Expected outcomes are hypotheses for later execution. Policy fixtures describe the scenario without performing it. A recognizer-confirmed email in text does not establish that PDF, OCR, conversation, or voice enforcement works. There are no reserved Egyptian national IDs or numeric identifiers in these fixtures.

For fixture-level agreement, supply JSONL with one record per fixture and two fields, `fixture_id` and `label`. Agree on the label vocabulary before scoring. Keep both original assessments, compare disagreeing fixture IDs, and have a third reviewer record the decision and reason using a fixture pointer. Do not include matched values in any annotation or evidence.

Never use, copy, store, or commit a real Egyptian national ID, phone number, or IBAN. Use the generated fictional fixtures. Evidence may include a fixture reference, a hash, an outcome, or an offset.
