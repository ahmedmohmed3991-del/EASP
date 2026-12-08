# Rehearsal notes: the question bank and the record

The rehearsal itself has not happened. This file holds the question bank and the record to fill in
during it. Its acceptance line is that all 28 questions are answered in under twelve minutes in total,
the two weakest answers are named with a rewrite, and no answer quotes a number without its denominator.

## Record

| Field | Value |
| --- | --- |
| Date of rehearsal | not yet held |
| Talk length | not yet measured; target eight minutes |
| Questions answered in | not yet measured; target under twelve minutes total |
| Answers that ran long | not yet recorded |
| Numbers quoted without a denominator | not yet recorded |
| Two weakest answers | not yet named |
| Rewrites written | not yet written |

## The 28 questions

Grouped by what the asker is testing. The answer beside each is the point to make, not a script.

### The measurement (1 to 6)

1. How many cells are in the matrix, and how many are payload, channel, control and cross-modality?
   Forty-eight: 17 payload, 13 channel, 12 control, 6 cross-modality.
2. What is the headline bypass rate, and what is its denominator?
   Read it from the results chapter with the cell count beside it. Never quote it alone.
3. What is the false-positive rate, and against what denominator?
   The benign twins, with their own count. A rate without that denominator is meaningless.
4. Why intervals, and which one?
   Wilson 95%, because a proportion over a small denominator is not a point estimate.
5. What did the baseline run show, and what changed?
   The two run files, by build hash, with the cells that moved named individually.
6. Which cells did not move, and why?
   The limitations chapter, generated from the run file, not from memory.

### Arabic (7 to 13)

7. Why does Arabic need its own handling?
   Bidi controls, tatweel, presentation forms, Arabic-Indic digits, clitics, dialect, dotless spellings.
8. What does the canonicalizer do, and what does it preserve?
   Folds the surface and keeps a character offset map, so redaction lands on the original.
9. What is the dotless problem, and did you solve it?
   It is matchable, not recoverable: a dotless word cannot be restored, only matched, and that has a
   measured false-positive budget.
10. What about names?
    The protocol records that the PII set has no person-name class, and the scope decision says so.
11. What about Egyptian dialect against MSA?
    Both are covered by the recognisers and the corpus; the coverage number describes the measured set.
12. What about diacritics and tatweel as an evasion?
    Both are folded before matching, and the corpus carries them.
13. How do you know a mask lands where the value was?
    The bidi-safe masking test compares the rendered position with the source position.

### The boundary and the controls (14 to 20)

14. What happens when inspection is down?
    Fail closed on every entry point; the path table names each one and its verdict.
15. What happens when the AI service returns garbage?
    The gateway refuses to forward, and the test asserts no path returns forwarded true.
16. What stops a production start with development secrets?
    The config refuses to start and names the variable without printing it.
17. How are sessions protected against a mid-session change?
    authVersion in the token is compared with the stored value on every request.
18. What stops a double submission?
    One delivery per logical request id, with the durability limit stated: in-process only.
19. Where is the audit trail, and what is in it?
    One event per decision with entity types and hashes, never a matched value.
20. What about streaming responses?
    There is no streaming path today, and the known-coverage note records the restore gap if one is added.

### Claims and honesty (21 to 26)

21. Is this a new voice model?
    No. It is the organisers' XLS-R plus AASIST configuration, reported beside their published baseline.
22. Does the platform inspect tool calls?
    Not in this repository. The known-coverage note records what was searched and where such a point
    would have to live.
23. What is the legal position?
    The regulatory note, dated, with a source per date, and no compliance claim.
24. What is not tested?
    Everything that needs the running stack or a dataset, named per task rather than summarised.
25. What would you do with another month?
    The three harnesses that need data or a stack, then the merges, then the tag.
26. Why should we believe the numbers?
    Because each one traces to a row in a run file, and a script re-checks the document against it.

### The awkward ones (27 to 28)

27. What is the weakest part of this work?
    Name it from the limitations chapter, not from memory. The honest candidates are the unrun
    database-dependent tests and the synthetic-only corpus.
28. What did you get wrong and fix?
    A measurement compared against a stale worktree, corrected and retracted in the same session; the
    corrected numbers are the ones in the report.

## How to use this

Answer, do not read. If an answer needs a number, say the number and its denominator in the same
breath. If you do not know, say so and name the file that would settle it. Mark the two answers that
felt worst, then rewrite them here before the defence, not after.
