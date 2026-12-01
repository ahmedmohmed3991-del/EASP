"""Local experimental embeddings; no external request and no text persistence."""
import json
import os
from pathlib import Path
from threading import Lock

_lock = Lock()
_runtime = None


def embed(text):
    global _runtime
    if not _lock.acquire(blocking=False):
        raise ValueError('Similarity engine busy')
    try:
        import torch
        from transformers import AutoTokenizer, AutoModel
        if _runtime is None:
            location = Path(os.getenv('SIMILARITY_MODEL_PATH', str(Path(__file__).resolve().parent.parent / '.gateway-runtime' / 'similarity-model')))
            provenance = json.loads((location / 'provenance.json').read_text('utf-8'))
            tokenizer = AutoTokenizer.from_pretrained(location, local_files_only=True, trust_remote_code=False)
            model = AutoModel.from_pretrained(location, local_files_only=True, trust_remote_code=False, use_safetensors=True)
            model.eval()
            _runtime = tokenizer, model, provenance
        tokenizer, model, provenance = _runtime
        encoded = tokenizer(text, return_tensors='pt', padding=True, truncation=True, max_length=128, stride=32, return_overflowing_tokens=True)
        encoded.pop('overflow_to_sample_mapping', None)
        if encoded['input_ids'].shape[0] > 64:
            raise ValueError('Too many semantic windows')
        vectors = []
        with torch.inference_mode():
            for start in range(0, encoded['input_ids'].shape[0], 8):
                batch = {k: v[start:start + 8] for k, v in encoded.items()}
                output = model(**batch).last_hidden_state
                mask = batch['attention_mask'].unsqueeze(-1).expand(output.size()).float()
                pooled = (output * mask).sum(1) / mask.sum(1).clamp(min=1e-9)
                vectors.extend(torch.nn.functional.normalize(pooled, p=2, dim=1).tolist())
        return {'vectors': vectors, 'model': provenance['model'], 'revision': provenance['revision']}
    finally:
        _lock.release()
