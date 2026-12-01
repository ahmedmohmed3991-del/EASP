"""Optional local ONNX named-entity detector; no prompts leave the inspection service."""
import json
import os
import re
from pathlib import Path
from threading import Lock


def token_window_ranges(length, width=254, overlap=48, limit=128):
    """Build complete bounded windows independent of tokenizer overflow behavior."""
    if not 0 <= overlap < width or length < 0:
        raise ValueError('Invalid inspection window')
    count = 0
    for start in range(0, length, width - overlap):
        count += 1
        if count > limit:
            raise ValueError('Arabic text exceeds the inspection window limit')
        end = min(length, start + width)
        yield start, end
        if end == length:
            break


class ArabicNER:
    def __init__(self, directory=None):
        self.directory = Path(directory or os.getenv('ARABIC_NER_PATH', ''))
        self.enabled = bool(directory or os.getenv('ARABIC_NER_PATH'))
        self.session = None
        self.lock = Lock()

    def load(self):
        if self.session is not None: return
        import onnxruntime as ort
        from tokenizers import Tokenizer
        options = ort.SessionOptions(); options.intra_op_num_threads = 2; options.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(self.directory / 'model.onnx'), options, providers=['CPUExecutionProvider'])
        self.tokenizer = Tokenizer.from_file(str(self.directory / 'tokenizer.json'))
        self.tokenizer.no_truncation()
        self.tokenizer.no_padding()
        self.cls_id = self.tokenizer.token_to_id('[CLS]')
        self.sep_id = self.tokenizer.token_to_id('[SEP]')
        if self.cls_id is None or self.sep_id is None:
            raise ValueError('Unsupported Arabic tokenizer special tokens')
        self.labels = json.loads((self.directory / 'labels.json').read_text(encoding='utf-8'))

    def scan(self, text):
        if not self.enabled or not re.search(r'[\u0600-\u06ff]', text): return []
        import numpy as np
        matches = []
        with self.lock:
            self.load()
            encoded = self.tokenizer.encode(text, add_special_tokens=False)
            for first, last in token_window_ranges(len(encoded.ids)):
                ids = [self.cls_id] + encoded.ids[first:last] + [self.sep_id]
                offsets = [(0, 0)] + encoded.offsets[first:last] + [(0, 0)]
                inputs = { 'input_ids': np.array([ids], dtype=np.int64),
                           'attention_mask': np.ones((1, len(ids)), dtype=np.int64),
                           'token_type_ids': np.array([[0] + encoded.type_ids[first:last] + [0]], dtype=np.int64) }
                scores = self.session.run(None, inputs)[0][0]
                scores = np.exp(scores - scores.max(axis=-1, keepdims=True)); scores /= scores.sum(axis=-1, keepdims=True)
                active = None
                for offset, row in zip(offsets, scores):
                    start, end = offset; label_id = int(row.argmax()); confidence = float(row[label_id])
                    label = self.labels[str(label_id)]
                    kind = label.split('-')[-1]
                    if end <= start or kind not in ('PER', 'PERS', 'LOC', 'ORG') or confidence < .75:
                        if active: matches.append(active); active = None
                        continue
                    entity_type = {'PER': 'ARABIC_PERSON_NAME', 'PERS': 'ARABIC_PERSON_NAME', 'LOC': 'ARABIC_LOCATION', 'ORG': 'ARABIC_ORGANIZATION'}[kind]
                    if active and active['entity_type'] == entity_type and label.startswith('I-') and start <= active['end'] + 2:
                        active['end'] = end; active['text'] = text[active['start']:end]; active['confidence'] = min(active['confidence'], confidence)
                    else:
                        if active: matches.append(active)
                        active = {'start': start, 'end': end, 'entity_type': entity_type, 'text': text[start:end],
                                  'category': 'PII', 'severity': 'MEDIUM', 'confidence': confidence}
                if active: matches.append(active)
        # Sliding windows overlap; the DLP engine resolves duplicate/overlapping spans.
        return matches
