# What T26, T29 and T30 need before they can produce a number

None of these three tasks can be finished with code alone. Each needs data or a running stack that
the repository does not carry, and each harness below is written to fail loudly rather than print a
number it did not compute. This note lists, per task, what to supply, the exact command, and where
the output goes.

## T26 - voice benchmark against the published baseline

Supply:
- The ArA-DF 2026 shared task Track 1 data, released to registered participants. The harness expects
  a directory containing `<split>.jsonl`, one JSON object per line with `audio` (path) and `label`
  (1 for spoof, 0 for genuine), plus the audio files themselves.
- The project's voice checkpoint at a path you name on the command line. Its SHA-256 goes into the
  report; the reviewer did not have the file and did not hash it.

Command:
    python scripts/benchmark/voice_benchmark.py --dataset /path/to/aradf-track1 \
        --split final_test --checkpoint ai_service/models/voice_deepfake.pt \
        --out docs/report/voice-benchmark.md

Output: `docs/report/voice-benchmark.md`, carrying the split, the utterance count, the checkpoint
hash, the project's EER and the organisers' published 14.54% side by side. The decision threshold is
read from the checkpoint and is never fitted on the test split.

## T29 - cross-modality recovery, split into ASR error and policy failure

Supply:
- The Egyptian Secrets corpus of 6 November 2026, or any labelled corpus in the same shape: a
  directory with `items.jsonl`, one object per labelled item with `item_id`, `audio`,
  `audio_span`, `written_form` and `spoken_form`.
- A running stack: gateway reachable at the URL you pass, ai_service behind it with faster-whisper
  loaded, and a seeded test user whose token is exported as `EASP_TEST_TOKEN`.

Command:
    EASP_TEST_TOKEN=... python scripts/matrix/cross_modality.py \
        --corpus /path/to/egyptian-secrets --gateway http://127.0.0.1:3000 \
        --out data/results/cross_modality.jsonl

Output: `data/results/cross_modality.jsonl`, one row per item with the transcript hash, the value
hash, the decision and the route (`recovered`, `asr_error`, `policy_failure`), plus a printed summary
with a Wilson 95% interval on the recovery rate. The script exits non-zero if the two-way split does
not sum to the number of misses. It never writes a value, only hashes.

## T30 - full re-run at two commits

Supply:
- The same stack as T29, plus the corpus and the artifact fixtures the payload, artifact and control
  runners need.
- Two commit refs: the baseline and the current one.

Command:
    EASP_TEST_TOKEN=... python scripts/matrix/rerun_before_after.py \
        --baseline-ref <commit> --current-ref HEAD --gateway http://127.0.0.1:3000 \
        --out-dir data/results

Output: `data/results/<sha>_payload.jsonl`, `<sha>_artifact.jsonl` and `<sha>_control.jsonl` for each
commit, plus `data/results/before_after_summary.json` with the cell count, the changed cells, the
benign-cell denominator and the false-positive rate. The comparison refuses to print if a cell is
missing from either run, and it reports a runner that was absent or failed instead of skipping it
silently.

## Status

All three harnesses are committed and syntax-checked. None of them has been run: no dataset, no
corpus, no stack. No EER, recovery rate or before-and-after figure exists anywhere in this work.
