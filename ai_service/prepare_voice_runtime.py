"""Prepare a local Whisper cache without changing the detector's pretrained weights."""
import sys
from pathlib import Path
from faster_whisper.utils import download_model

target = Path(sys.argv[1]).resolve()
target.mkdir(parents=True, exist_ok=True)
if not (target / 'model.bin').is_file():
    download_model('base', output_dir=str(target))
print('Local speech model ready.')
