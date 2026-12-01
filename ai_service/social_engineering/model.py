"""
mBERT Social Engineering Multi-Label Architecture - Phase 9 (T-P09-042)
Mean-Pooling Architecture upgraded from Phase 9 (EASP-SE-Corpus v3).
Uses bert-base-multilingual-cased encoder with Mean-Pooling and a classification head
for detecting 4 social engineering threat categories across English & Egyptian Arabic.
"""

import os
import json
from typing import List, Dict, Any

LABELS = [
    "urgency",
    "authority_impersonation",
    "credential_request",
    "payment_request"
]

# Calibrated decision thresholds per threat category (tuned on EASP-SE-Corpus v3)
DEFAULT_THRESHOLDS = {
    "urgency": 0.90,
    "authority_impersonation": 0.45,
    "credential_request": 0.30,
    "payment_request": 0.90
}

def load_thresholds() -> Dict[str, float]:
    """Loads calibrated thresholds from thresholds.json if present, else fallback to defaults."""
    thresholds_file = os.path.join(os.path.dirname(__file__), "thresholds.json")
    if os.path.exists(thresholds_file):
        try:
            with open(thresholds_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                return {k: float(data.get(k, DEFAULT_THRESHOLDS[k])) for k in LABELS}
        except Exception:
            pass
    return DEFAULT_THRESHOLDS.copy()

LABEL_THRESHOLDS = load_thresholds()

try:
    import torch
    import torch.nn as nn
    from transformers import AutoModel, BertModel
    TORCH_AVAILABLE = True
except ImportError:
    TORCH_AVAILABLE = False
    nn = object


if TORCH_AVAILABLE:
    class SocialEngineeringmBERT(nn.Module):
        """
        Multi-label mBERT classifier with Mean Pooling.
        Encodes bilingual input tokens, averages the token representations across valid attention masks,
        and projects to 4 independent sigmoid logits.
        """
        def __init__(self, model_name: str = "bert-base-multilingual-cased", num_labels: int = len(LABELS), dropout: float = 0.3):
            super().__init__()
            self.model_name = model_name
            self.encoder = AutoModel.from_pretrained(model_name)
            self.dropout = nn.Dropout(dropout)
            self.classifier = nn.Linear(self.encoder.config.hidden_size, num_labels)

        def forward(self, input_ids, attention_mask=None, token_type_ids=None):
            if attention_mask is None:
                attention_mask = torch.ones_like(input_ids)
            
            out = self.encoder(input_ids=input_ids, attention_mask=attention_mask)
            
            # Mean pooling: average token representations across non-padded sequence tokens
            mask = attention_mask.unsqueeze(-1).float()
            summed = (out.last_hidden_state * mask).sum(dim=1)
            pooled = summed / mask.sum(dim=1).clamp(min=1e-9)
            
            logits = self.classifier(self.dropout(pooled))
            return logits
else:
    class SocialEngineeringmBERT:
        def __init__(self, *args, **kwargs):
            pass
