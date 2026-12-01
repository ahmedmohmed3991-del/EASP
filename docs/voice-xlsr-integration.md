# XLS-R voice model integration — 2026-10-20

## Installed

The user-supplied `D:\ai_service.rar` contains a new Wav2Vec2 XLS-R checkpoint. Its SHA-256 matches the publisher's file at revision `f7050b586236dc910d1157f430def2d0647b02b4`:

https://huggingface.co/Gustking/wav2vec2-large-xlsr-deepfake-audio-classification

The model is installed under `ai_service/models/wav2vec2_large_xlsr`. Its 1.26 GB safetensors file stays local and is ignored by Git. Configuration and provenance are retained separately.

The bundled virtual environment and personal speaker profiles were not imported. Existing RawNet2 and CNN checkpoints are byte-identical to their counterparts in the archive. The existing verified RawNet2 implementation is retained. The supplied ensemble was not activated: it reverses RawNet2's verified spoof class, only examines the first five seconds with XLS-R, and can describe an unavailable model as authentic. CNN class provenance remains unverified.

## Runtime behavior

- `VOICE_MODEL=auto` (default): select XLS-R when its model directory exists, otherwise legacy RawNet2.
- `VOICE_MODEL=xlsr`: require XLS-R; a load or inference failure never becomes a successful heuristic verdict.
- `VOICE_MODEL=rawnet2`: explicit rollback to the existing verified baseline.
- `VOICE_CPU_THREADS=4` by default; bounded to 1–8 threads.
- Offline safetensors loading with checkpoint identity verification and remote code disabled.
- Upstream labels: real=0, fake=1; upstream 16 kHz normalization.
- Complete five-second windows, with an overlapping final window to include the tail.
- Maximum window fake score, threshold 0.5. This aggregation remains experimentally calibrated.
- Clear, non-silent recordings from 0.5 to 120 seconds. Invalid input returns HTTP 422.
- Existing transcription, acoustic measurements, DLP, policy evaluation and single-job concurrency remain connected.

Restart with `start-gateway-native.ps1 -Voice` after stopping only the current inspection process, or use the regular full application launcher. Health exposes `voice_model: Wav2Vec2-XLSR-Large`.

## Verification

- 15 focused Python tests passed, including legacy class mapping, complete window coverage, rejection of invalid results, and service failure handling.
- 14 frontend tests passed; production build succeeded with the existing large-bundle advisory.
- Live authenticated backend analysis through port 3080 returned HTTP 200, XLS-R model identity, transcription and acoustic results in 2.57 seconds.
- Live 11-second coverage fixture produced three windows and reported 11 seconds analyzed.
- Inspection health: healthy, voice ready; backend health: OK and MongoDB connected.
- Chrome login and voice-page navigation succeeded. Automated browser upload could not proceed because the extension's file-access permission is disabled. The authenticated HTTP check exercised the same backend route instead.

## Accuracy limits

The short local `sample_executive_call.wav` scored 0.1700, and `spoof_synthetic_attack.wav` scored 0.0957; neither was flagged as synthetic. Filenames are not independent ground truth, but the second outcome means these checks must not be presented as proof of detection accuracy. Representative labeled genuine and synthetic speech, including Arabic, is needed to measure false positives, misses and thresholds. Publisher metrics are not local validation.

Live integration evidence: `voice-xlsr-live-check.json`. No credentials or transcription text are included.
