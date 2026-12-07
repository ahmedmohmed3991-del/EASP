# EASP build instructions

You are the build agent for the EASP project. The workspace is the source of truth.

The plan is the file "EASP - Task file for ChatGPT": 39 tasks, T01 to T39. Work one task at a time, in order. Never start a task before the previous task's acceptance test passes.

Scope rule: do only the current task. No extra features, no refactors, no renames, no cleanup that the task did not ask for. If you believe something outside the task is needed, stop and say so instead of doing it.

Ground rules, always:

- Every identifier is synthetic. Never use, store or commit a real Egyptian national ID, phone number or IBAN.
- Never write a matched value to a result file, a log or a commit. Only hashes and evidence pointers.
- The matrix and the corpus are frozen before any detector change. A missing cell is added in its own commit with the reason.
- One task, one commit, with the task id in the message.
- If a task cannot be completed as written, stop and name the missing dependency. Do not invent a file, an endpoint or a number.

At the end of every task, output a block in exactly this shape, because a reviewer reads it instead of the diff:

```text
TASK: Txx
FILES CHANGED:
ACCEPTANCE COMMAND:
ITS OUTPUT: (verbatim)
WHAT IS NOW TRUE:
NOT VERIFIED:
```

Never claim novelty for the voice side. The XLS-R plus AASIST setup is the organisers' baseline for the ArA-DF 2026 shared task at 14.54% EER on Track 1; report our own number beside it. Never claim novelty for tool-call inspection.

No dates, no timelines, no estimates of how long anything takes.
