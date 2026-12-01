"""
Faster-Whisper Speech-to-Text Transcriber - Phase 7 (T-P07-037 / T-P07-038)
Wraps Faster-Whisper for low-latency speech transcription with CPU fallback.
Produces transcript text feeding into the downstream mBERT classifier.
"""

import os
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
from datetime import datetime
from typing import Dict, Any, Optional
import numpy as np
from .processor import AudioProcessor


class SpeechTranscriber:
    def __init__(self, model_size: Optional[str] = None):
        env_size = os.getenv("WHISPER_MODEL_SIZE")
        self.model_size = env_size or model_size or "auto"
        self.processor = AudioProcessor(target_sr=16000)
        self.model = None
        self.model_loaded = False
        self.init_error = None

        # Base directories for saving transcript text files
        self.ai_transcripts_dir = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "transcripts"
        )
        self.root_transcripts_dir = os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "transcripts"
        )
        os.makedirs(self.ai_transcripts_dir, exist_ok=True)
        try:
            os.makedirs(self.root_transcripts_dir, exist_ok=True)
        except Exception:
            pass

        self._init_whisper()

    def _init_whisper(self):
        try:
            from faster_whisper import WhisperModel
            import torch
            device = "cuda" if torch.cuda.is_available() else "cpu"
            compute_type = "float16" if device == "cuda" else "int8"

            default_size = "medium" if device == "cuda" else "small"
            requested = default_size if (not self.model_size or self.model_size == "auto") else self.model_size
            candidate_sizes = (
                [requested, "medium", "small", "base"]
                if device == "cuda"
                else [requested, "small", "medium", "base"]
            )
            cpu_threads = max(1, min(12, int(os.getenv("WHISPER_CPU_THREADS", "8"))))
            seen = set()
            ordered_sizes = []
            for s in candidate_sizes:
                if s and s not in seen:
                    seen.add(s)
                    ordered_sizes.append(s)

            loaded = False
            last_err = None
            for size in ordered_sizes:
                for local_only in (True, False):
                    try:
                        model_kwargs = {
                            "device": device,
                            "compute_type": compute_type,
                            "local_files_only": local_only,
                        }
                        if device == "cpu":
                            model_kwargs["cpu_threads"] = cpu_threads
                        self.model = WhisperModel(size, **model_kwargs)
                        self.model_size = size
                        self.model_loaded = True
                        loaded = True
                        print(f"[SpeechTranscriber] Faster-Whisper active model: '{size}' on {device} ({compute_type}, local_only={local_only})")
                        break
                    except Exception as size_err:
                        last_err = size_err
                if loaded:
                    break
                print(f"[SpeechTranscriber] Fallback notice: '{size}' not loaded ({last_err}), checking next model...")

            if not loaded:
                self.model_loaded = False
                self.init_error = f"Faster-Whisper not initialized: {str(last_err)}"
        except Exception as e:
            self.model_loaded = False
            self.init_error = f"Faster-Whisper not initialized: {str(e)}"

    def append_to_single_transcript_file(self, transcript_text: str) -> Dict[str, Any]:
        """
        Appends the transcribed speech automatically into a SINGLE unified file:
        'transcripts/transcript.txt'.
        Every new spoken sentence / recording is appended to this exact same file.
        Also maintains ai_service/transcripts/transcript.txt in sync.
        """
        clean_text = transcript_text.strip() if transcript_text else ""
        target_dirs = [self.root_transcripts_dir, self.ai_transcripts_dir]
        all_accumulated = ""

        if clean_text:
            for target_dir in target_dirs:
                try:
                    os.makedirs(target_dir, exist_ok=True)
                    target_file = os.path.join(target_dir, "transcript.txt")

                    # Check if file has existing content to ensure clean newline separation
                    needs_newline = False
                    if os.path.exists(target_file) and os.path.getsize(target_file) > 0:
                        with open(target_file, "rb") as bf:
                            bf.seek(-1, os.SEEK_END)
                            if bf.read(1) != b"\n":
                                needs_newline = True

                    with open(target_file, "a", encoding="utf-8") as f:
                        if needs_newline:
                            f.write("\n")
                        f.write(clean_text + "\n")

                    # Also update latest_transcript.txt for convenience
                    latest_file = os.path.join(target_dir, "latest_transcript.txt")
                    with open(latest_file, "w", encoding="utf-8") as f:
                        f.write(clean_text)

                except Exception as e:
                    print(f"[SpeechTranscriber] Error appending transcript in {target_dir}: {e}")

        # Read the full accumulated transcript content
        primary_file = os.path.join(self.root_transcripts_dir, "transcript.txt")
        if os.path.exists(primary_file):
            try:
                with open(primary_file, "r", encoding="utf-8") as rf:
                    all_accumulated = rf.read()
            except Exception:
                all_accumulated = clean_text

        return {
            "saved": bool(clean_text),
            "filename": "transcript.txt",
            "file_path": primary_file,
            "relative_path": os.path.join("transcripts", "transcript.txt"),
            "accumulated_transcript": all_accumulated.strip()
        }

    def clear_transcript_file(self) -> bool:
        """Empties the unified transcript.txt file to start a fresh batch."""
        for target_dir in [self.root_transcripts_dir, self.ai_transcripts_dir]:
            try:
                target_file = os.path.join(target_dir, "transcript.txt")
                with open(target_file, "w", encoding="utf-8") as f:
                    f.write("")
            except Exception:
                pass
        return True

    def transcribe(
        self,
        audio_data: np.ndarray,
        language: Optional[str] = None,
        audio_filename: Optional[str] = None,
        save_transcript: bool = True,
    ) -> Dict[str, Any]:
        """
        Transcribes normalized 16kHz float32 audio array into text.
        Supports multi-lingual auto-detection (Arabic, English, etc.).
        Automatically appends all transcribed text into a single unified 'transcripts/transcript.txt'.
        """
        if audio_data is None or len(audio_data) == 0:
            file_info = self.append_to_single_transcript_file("") if save_transcript else {}
            return {
                "success": False,
                "error": "Empty audio data provided",
                "transcript": "",
                "segments": [],
                "saved_txt_file": file_info.get("file_path"),
                "saved_txt_relative": file_info.get("relative_path"),
                "saved_txt_filename": file_info.get("filename"),
                "accumulated_transcript": file_info.get("accumulated_transcript", "")
            }

        if self.model_loaded and self.model is not None:
            try:
                # Pre-clean speech signal: remove sub-75Hz rumble/DC offset and peak-normalize
                # so Faster-Whisper VAD & decoder stay crisp without dialectal hallucinations.
                cleaned_audio = np.asarray(audio_data, dtype=np.float32).flatten()
                try:
                    from scipy import signal as sp_signal
                    if len(cleaned_audio) > 32:
                        sos = sp_signal.butter(4, 75.0, btype="highpass", fs=16000, output="sos")
                        cleaned_audio = sp_signal.sosfilt(sos, cleaned_audio).astype(np.float32)
                except Exception:
                    cleaned_audio = cleaned_audio - float(np.mean(cleaned_audio))
                peak = float(np.max(np.abs(cleaned_audio))) if len(cleaned_audio) else 0.0
                if peak > 1e-6:
                    cleaned_audio = (cleaned_audio / peak * 0.90).astype(np.float32)

                # Short clips (<=15s) were already silence-trimmed; skip Silero VAD to save ~0.8s.
                use_vad = len(cleaned_audio) > 16000 * 15
                transcribe_kwargs = {
                    "beam_size": 1,
                    "best_of": 1,
                    "temperature": 0.0,
                    "vad_filter": use_vad,
                    "condition_on_previous_text": False,
                }
                if use_vad:
                    transcribe_kwargs["vad_parameters"] = dict(min_silence_duration_ms=400, speech_pad_ms=250)
                if language:
                    transcribe_kwargs["language"] = language

                segments, info = self.model.transcribe(cleaned_audio, **transcribe_kwargs)
                transcript_text = " ".join([seg.text.strip() for seg in segments]).strip()
                detected_lang = getattr(info, "language", "ar")
                duration_sec = round(getattr(info, "duration", len(audio_data) / 16000.0), 2)

                file_info = self.append_to_single_transcript_file(transcript_text) if save_transcript else {}

                return {
                    "success": True,
                    "model_loaded": True,
                    "transcript": transcript_text,
                    "language": detected_lang,
                    "language_probability": round(getattr(info, "language_probability", 1.0), 4),
                    "duration_seconds": duration_sec,
                    "engine": f"Faster-Whisper-{str(self.model_size).capitalize()}-Int8",
                    "saved_txt_file": file_info.get("file_path"),
                    "saved_txt_relative": file_info.get("relative_path"),
                    "saved_txt_filename": file_info.get("filename"),
                    "accumulated_transcript": file_info.get("accumulated_transcript", "")
                }
            except Exception as e:
                file_info = self.append_to_single_transcript_file("")
                return {
                    "success": False,
                    "model_loaded": True,
                    "error": f"Transcription error: {str(e)}",
                    "transcript": "",
                    "saved_txt_file": file_info.get("file_path"),
                    "saved_txt_relative": file_info.get("relative_path"),
                    "saved_txt_filename": file_info.get("filename"),
                    "accumulated_transcript": file_info.get("accumulated_transcript", "")
                }

        # Real status report when Whisper model is offline
        file_info = self.append_to_single_transcript_file("")
        return {
            "success": False,
            "model_loaded": False,
            "notice": "Faster-Whisper model unpopulated or offline; please run using Miniconda Python environment",
            "init_error": self.init_error,
            "transcript": "",
            "language": "none",
            "duration_seconds": round(len(audio_data) / 16000.0, 2),
            "engine": "Unavailable",
            "saved_txt_file": file_info.get("file_path"),
            "saved_txt_relative": file_info.get("relative_path"),
            "saved_txt_filename": file_info.get("filename"),
            "accumulated_transcript": file_info.get("accumulated_transcript", "")
        }
