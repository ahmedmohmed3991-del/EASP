# Nuvora preserved source baseline

The source-preservation task is complete for the current local application. A verified archive captures the working tree rather than relying on the older Git commit. Native checkpoints are saved separately, and the manifest records installed dependencies and model checksums. [Application regression checks subsequently passed](p04-verification-2026-10-13.md); clean-machine startup remains a later task.

## Saved milestone

Created on 13 October 2026. Baseline directory: `backups/source-baselines/20261013T142137Z` (ignored by Git).

| Artifact | Contents | Verification |
| --- | --- | --- |
| [Source archive](../backups/source-baselines/20261013T142137Z/source.zip) | 363 current source, configuration-template, test, fixture and supporting files; 1,298,306 bytes | Every archived file matches its manifest size and SHA-256; ZIP integrity passed |
| [Native checkpoints](../backups/source-baselines/20261013T142137Z/native-checkpoints.zip) | CNN, RawNet2 and XGBoost files; 72,752,218 bytes | Every checkpoint matches its inventory hash; ZIP integrity passed |
| [Baseline manifest](../backups/source-baselines/20261013T142137Z/manifest.json) | File hashes, exclusions, Git state, tool versions, Python packages, direct installed Node dependencies and 28 model-file records | The source and checkpoint archive hashes passed independent repeat verification using the saved utility |

Source archive SHA-256: `a876cc5f2d9b31260bfd023659ecb89620d06e7641623e1bfc4fc3ecd5319296`.

The source is based on branch `complete-project`, commit `7e8a17bd55e20d40da360fabde9e171ed393b2de`, plus the current tracked changes and untracked files captured in the manifest. Creating the archive did not commit, stage or discard existing work. This completion report and its subsequent status updates were written after the snapshot and are outside that archived source revision.

## Reproduction boundaries

Real environment files, databases, backups, browser profiles, logs, installed dependencies, downloaded model/runtime caches, historical notebooks, rendered reports and screenshots are excluded. Seventy-five Git candidate entries were excluded by the documented rules; no candidate was excluded by the final local-secret comparison. Public development defaults and one reviewed synthetic private-key fixture are retained; they are not credentials suitable for deployment.

Installed model caches remain on this machine. Their paths and hashes are in the manifest. Arabic NER provenance identifies CAMeL-Lab revision `40b8059a6f3bfbb49d64038e131f49b93cc37417`; similarity provenance identifies MiniLM revision `e8f8c211226b894fcb81acc59f3b34ba3efd5f42`. Whisper files are hashed, but the preparation script does not record an immutable upstream revision. The Ollama model manifest and its blobs are hashed, and all recorded blob digests matched their declared values. These checks establish file identity, not detection accuracy or authenticated training provenance.

The checkpoint archive preserves the exact local native weights even where upstream provenance is incomplete. It is a local recovery artifact, not an authorization to redistribute model weights. The downloaded caches must be preserved or reacquired separately to recreate the full runtime; the source ZIP alone is not a ready-to-run installation or database backup.

## Environment finding for the next stage

Recorded tools: Node `v24.18.0`, npm `11.16.0`, Docker CLI `29.7.2`. The inventory utility ran under Python `3.13.3`, while both installed application environments use Python `3.11.9`.

| Package | Native environment selected by the normal launcher | Isolated audited gateway environment |
| --- | --- | --- |
| FastAPI | 0.141.1 | 0.143.0 |
| pypdf | 6.1.3 | 6.20.1 |
| Pillow | 11.3.0 | 12.3.0 |
| tokenizers | 0.19.1 | 0.23.1 |
| ONNX Runtime | 1.30.0 | 1.20.1 |

The normal launcher selects `ai_service/venv/Scripts/python.exe`; its installed packages therefore differ from the isolated gateway audit. The gateway audit must not be presented as covering the native voice environment. Determine a supported profile and rerun its checks before changing dependencies. No package versions were changed during source preservation.

## Verify or create a later milestone

From the project root, verify this saved baseline:

```powershell
python deploy/baseline/create-source-baseline.py --verify backups/source-baselines/20261013T142137Z
```

Create another baseline after reviewed source changes:

```powershell
python deploy/baseline/create-source-baseline.py
```

Each run creates a new timestamped directory. The utility uses the Python standard library, reads local configuration only for secret comparison, and records package metadata without importing the models. It does not start application services. Secret comparison is scoped rather than a comprehensive credential audit.

For restoration, extract the archives into a separate empty checkout, restore the documented model/cache prerequisites, generate fresh environment secrets and install the corresponding dependencies. Run the verification suite and demonstration startup before using that copy. Do not overwrite the current checkout or restore a database merely to verify source recovery.

Earlier candidate directories from 14:19–14:20 UTC are superseded; use the 14:21:37 UTC directory above. See [the delivery plan](graduation-next-stages.md) for the next milestone.
