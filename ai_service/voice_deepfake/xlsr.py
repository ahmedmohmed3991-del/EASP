"""Local XLS-R classifier. Model scores are experimental, not proof of identity."""
import hashlib
import json
import os
import warnings
from pathlib import Path

import numpy as np
import torch

CHECKPOINT_SHA256 = "8bff7244579a5c0f22f9994848c7eee2e038a07358bfebfbe75b38bd11d39b90"
MODEL_NAME = "Wav2Vec2-XLSR-Large"
SAMPLE_RATE = 16000
WINDOW = 5 * SAMPLE_RATE
MAX_SECONDS = 120


def fake_label_index(config):
    labels = {int(key): str(value).lower() for key, value in config.items()}
    if len(labels) != 2 or set(labels) != {0, 1} or set(labels.values()) != {"real", "fake"}:
        raise ValueError("Voice model must explicitly identify real and fake labels")
    return next(key for key, value in labels.items() if value == "fake")


def windows(audio):
    """Cover every sample, including a final overlapping window for the tail."""
    if len(audio) <= WINDOW:
        yield audio
        return
    for start in range(0, len(audio) - WINDOW + 1, WINDOW):
        yield audio[start:start + WINDOW]
    if len(audio) % WINDOW:
        yield audio[-WINDOW:]


class XLSRVoiceDetector:
    def __init__(self, model_dir=None):
        self.model_loaded = False
        self.init_error = None
        self.inference_engine = MODEL_NAME
        self.device = "cpu"
        folder = Path(model_dir or Path(__file__).resolve().parents[1] / "models/wav2vec2_large_xlsr")
        try:
            with (folder / "model.safetensors").open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != CHECKPOINT_SHA256:
                    raise ValueError("XLS-R checkpoint identity does not match the verified model")
            config = json.loads((folder / "config.json").read_text(encoding="utf-8"))
            self.fake_index = fake_label_index(config["id2label"])
            # This checkpoint's upstream class mapping is real=0, fake=1.
            if self.fake_index != 1 or config.get("model_type") != "wav2vec2":
                raise ValueError("XLS-R configuration does not match its checkpoint")
            from transformers import AutoFeatureExtractor, AutoModelForAudioClassification
            torch.set_num_threads(max(1, min(12, int(os.getenv("VOICE_CPU_THREADS", "8")))))
            self.extractor = AutoFeatureExtractor.from_pretrained(
                folder, local_files_only=True, trust_remote_code=False)
            if self.extractor.sampling_rate != SAMPLE_RATE or not self.extractor.do_normalize:
                raise ValueError("XLS-R preprocessing configuration is incompatible")
            self.model = AutoModelForAudioClassification.from_pretrained(
                folder, local_files_only=True, trust_remote_code=False,
                use_safetensors=True).to(self.device).eval()
            self.quantized = "fp32"
            if self.device == "cpu" and os.getenv("EASP_QUANTIZE_XLSR", "true").lower() != "false":
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", DeprecationWarning)
                    warnings.simplefilter("ignore", UserWarning)
                    self.model = torch.ao.quantization.quantize_dynamic(
                        self.model, {torch.nn.Linear}, dtype=torch.qint8
                    )
                self.quantized = "int8"
            self.model_loaded = True
        except Exception as error:
            self.init_error = f"XLS-R unavailable ({type(error).__name__})"

    def analyze_audio(self, audio_data, sample_rate=SAMPLE_RATE, return_embedding: bool = False):
        if not self.model_loaded:
            return {"success": False, "model_loaded": False, "error": self.init_error}
        audio = np.asarray(audio_data, dtype=np.float32)
        if (sample_rate != SAMPLE_RATE or audio.ndim != 1 or
                len(audio) < SAMPLE_RATE // 2 or len(audio) > SAMPLE_RATE * MAX_SECONDS or
                not np.isfinite(audio).all() or float(np.std(audio)) < 1e-5):
            return {"success": False, "error_type": "invalid_audio",
                    "error": "Provide non-silent mono audio, 0.5–120 seconds at 16 kHz"}
        scores = []
        chunk_embeddings = []
        try:
            with torch.inference_mode():
                for chunk in windows(audio):
                    inputs = self.extractor(chunk, sampling_rate=SAMPLE_RATE, return_tensors="pt")
                    model_kwargs = {key: value.to(self.device) for key, value in inputs.items()}
                    if return_embedding:
                        model_kwargs["output_hidden_states"] = True
                    outputs = self.model(**model_kwargs)
                    logits = outputs.logits
                    if logits.shape != (1, 2) or not torch.isfinite(logits).all():
                        raise ValueError("Invalid voice logits")
                    scores.append(float(torch.softmax(logits, dim=-1)[0, self.fake_index]))
                    if return_embedding:
                        hidden_states = getattr(outputs, "hidden_states", None)
                        if hidden_states and len(hidden_states) > 0:
                            pooled = torch.mean(hidden_states[-1], dim=1).squeeze(0).cpu().numpy()
                            chunk_embeddings.append(pooled)
        except Exception:
            return {"success": False, "error": "XLS-R inference failed"}
        # Preserve evidence from a synthetic segment in an otherwise genuine clip.
        # This aggregation and threshold still require local calibration.
        score = max(scores)
        res = {
            "success": True, "model_loaded": True, "spoof_score": round(score, 4),
            "is_deepfake": score >= 0.5, "inference_engine": MODEL_NAME,
            "checkpoint_sha256": CHECKPOINT_SHA256, "calibration_status": "unverified",
            "sample_rate": SAMPLE_RATE, "analyzed_seconds": round(len(audio) / SAMPLE_RATE, 3),
            "window_count": len(scores), "aggregation": "maximum-window-score",
            "window_scores": [round(value, 4) for value in scores],
        }
        if return_embedding and chunk_embeddings:
            emb = np.mean(chunk_embeddings, axis=0).astype(np.float32)
            norm = float(np.linalg.norm(emb))
            if norm > 1e-8:
                res["_deep_embedding"] = (emb / (norm + 1e-8)).astype(np.float32)
        return res
