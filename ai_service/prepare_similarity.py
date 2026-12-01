"""Prepare immutable local multilingual embeddings, without executable model code."""
import json
from pathlib import Path
from huggingface_hub import HfApi, snapshot_download

MODEL = 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'
if __name__ == '__main__':
    destination = Path(__file__).resolve().parent.parent / '.gateway-runtime' / 'similarity-model'
    revision = HfApi().model_info(MODEL).sha
    snapshot_download(MODEL, revision=revision, local_dir=destination,
        allow_patterns=['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'sentencepiece.bpe.model', 'model.safetensors'])
    (destination / 'provenance.json').write_text(json.dumps({'model': MODEL, 'revision': revision, 'license': 'Apache-2.0'}), encoding='utf-8')
    print('Prepared local similarity model revision:', revision)
