"""Download an immutable CAMeL-Lab revision and export a local ONNX detector."""
import json
import os
from pathlib import Path
import argparse

MODEL = 'CAMeL-Lab/bert-base-arabic-camelbert-mix-ner'


def prepare(destination):
    from huggingface_hub import HfApi, snapshot_download
    from transformers import AutoTokenizer, AutoConfig, AutoModelForTokenClassification
    import torch
    destination.mkdir(parents=True, exist_ok=True)
    revision = HfApi().model_info(MODEL).sha
    cache = destination.parent / 'hf-cache'
    snapshot = snapshot_download(MODEL, revision=revision, cache_dir=cache, allow_patterns=[
        'config.json', 'tokenizer_config.json', 'special_tokens_map.json', 'vocab.txt', 'model.safetensors', 'pytorch_model.bin'])
    tokenizer = AutoTokenizer.from_pretrained(snapshot, local_files_only=True, use_fast=True, trust_remote_code=False)
    config = AutoConfig.from_pretrained(snapshot, local_files_only=True, trust_remote_code=False)
    model = AutoModelForTokenClassification.from_config(config, attn_implementation='eager')
    if (Path(snapshot) / 'model.safetensors').exists():
        from safetensors.torch import load_file
        state = load_file(str(Path(snapshot) / 'model.safetensors'))
    else:
        state = torch.load(Path(snapshot) / 'pytorch_model.bin', map_location='cpu', weights_only=True)
    # Legacy training checkpoints include an unused pooling head and positional buffer.
    for unused in ('bert.pooler.dense.weight', 'bert.pooler.dense.bias', 'bert.embeddings.position_ids'):
        state.pop(unused, None)
    model.load_state_dict(state); model.eval()
    class Export(torch.nn.Module):
        def __init__(self): super().__init__(); self.model = model
        def forward(self, input_ids, attention_mask, token_type_ids):
            return self.model(input_ids=input_ids, attention_mask=attention_mask, token_type_ids=token_type_ids).logits
    sample = tokenizer('تحدث أحمد محمد مع العميل في القاهرة.', return_tensors='pt')
    names = ['input_ids', 'attention_mask', 'token_type_ids']
    torch.onnx.export(Export(), tuple(sample[n] for n in names), str(destination / 'model.onnx'),
                      input_names=names, output_names=['logits'], opset_version=17, dynamo=False,
                      dynamic_axes={n: {0: 'batch', 1: 'sequence'} for n in names + ['logits']})
    tokenizer.backend_tokenizer.save(str(destination / 'tokenizer.json'))
    (destination / 'labels.json').write_text(json.dumps(config.id2label), encoding='utf-8')
    (destination / 'provenance.json').write_text(json.dumps({'model': MODEL, 'revision': revision, 'license': 'Apache-2.0',
        'source': f'https://huggingface.co/{MODEL}', 'scope': 'PER/LOC/ORG named entities; not guaranteed address extraction'}, indent=2), encoding='utf-8')
    print('Arabic NER exported:', revision)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--output', type=Path, required=True)
    prepare(parser.parse_args().output)
