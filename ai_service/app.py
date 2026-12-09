"""
EASP AI Microservice - Phase 10 (T-P10-048 / T-P10-049)
Exposes production REST endpoints for:
- /dlp/scan: Sensitive data detection & AES-256 tokenization
- /audio/transcribe: Faster-Whisper speech-to-text
- /audio/analyze-deepfake: RawNet2 voice spoofing detection
- /nlp/classify: mBERT multi-label social engineering detection
- /audio/analyze: Consolidated audio pipeline (audio -> deepfake + transcript + social engineering)
- /risk/evaluate: Rule-based risk fusion calculation
"""

import asyncio
import importlib
import os
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
import sys
import threading
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
import base64

from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from dlp.engine import DLPEngine
from dlp.spoken_numbers import normalise_transcript
from voice_deepfake.detector import apply_xlsr_calibration, score_confidence
from social_engineering.detector import SocialEngineeringDetector
from gemini_engine import GeminiAudioDefenseEngine

SERVICE_NAME = "easp-ai-service"
PHASE = "phase-10-production"

app = FastAPI(
    title="EASP AI Security Microservice",
    description="Enterprise AI Security Platform - NLP, Audio, and Risk Evaluation Microservice",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _init_engine(module_name: str, symbol: str, **kwargs):
    mod = importlib.import_module(module_name)
    factory = getattr(mod, symbol)
    return factory(**kwargs)


# Initialize engines (heavyweight engines loaded via importlib for isolated testability)
dlp_engine = DLPEngine()
audio_processor = _init_engine("audio.processor", "AudioProcessor", target_sr=16000)
voice_detector = _init_engine("voice_deepfake.detector", "create_voice_detector")
speaker_profiler = _init_engine("voice_deepfake.speaker_profiler", "SpeakerFrequencyProfiler")
if speaker_profiler is not None and hasattr(speaker_profiler, "attach_shared_backbone"):
    speaker_profiler.attach_shared_backbone(voice_detector)
transcriber = _init_engine(
    "audio.transcriber",
    "SpeechTranscriber",
    model_size=os.getenv("WHISPER_MODEL_SIZE"),
)
social_detector = SocialEngineeringDetector()
xgb_risk_engine = _init_engine("risk_engine", "XGBoostRiskEngine")
caller_behaviour = importlib.import_module("risk_engine.behaviour")
enrolment_integrity = importlib.import_module("enrollment_integrity")
gemini_engine = GeminiAudioDefenseEngine()

# Prevent concurrent heavy audio inference from starving event loop / OOMing CPU
_audio_inference_lock = threading.Lock()

MIME_MAP = {
    ".mp4": "video/mp4",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".mp3": "audio/mp3",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".webm": "audio/webm",
}


def _detect_audio_mime(filename: Optional[str], raw_bytes: Optional[bytes] = None) -> str:
    if raw_bytes:
        head = raw_bytes[:16]
        if head.startswith(b"RIFF") and head[8:12] == b"WAVE":
            return "audio/wav"
        if head.startswith(b"OggS"):
            return "audio/ogg"
        if head.startswith(b"fLaC"):
            return "audio/flac"
        if head.startswith(b"ID3") or (len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0):
            return "audio/mp3"
        if head.startswith(b"\x1a\x45\xdf\xa3"):
            return "audio/webm"
        if len(head) >= 8 and head[4:8] == b"ftyp":
            return "audio/mp4"
    if filename:
        lower = filename.lower()
        for ext, mime in MIME_MAP.items():
            if lower.endswith(ext):
                return mime
    return "audio/wav"


# ---------------------------------------------------------------------------
# Request / Response Pydantic Models
# ---------------------------------------------------------------------------
class ScanRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=20000)
    user_id: Optional[str] = "anonymous"


class NLPClassifyRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=20000)


class RiskEvaluateRequest(BaseModel):
    voice_score: float = Field(0.0, ge=0.0, le=1.0)
    social_score: float = Field(0.0, ge=0.0, le=1.0)
    dlp_score: float = Field(0.0, ge=0.0, le=1.0)


class MLRiskEvaluateRequest(BaseModel):
    deepfake_score: float = Field(0.0, ge=0.0, le=1.0)
    urgency_score: float = Field(0.0, ge=0.0, le=1.0)
    authority_score: float = Field(0.0, ge=0.0, le=1.0)
    credential_score: float = Field(0.0, ge=0.0, le=1.0)
    payment_score: float = Field(0.0, ge=0.0, le=1.0)
    dlp_entity_count: int = Field(0, ge=0)
    # Caller behaviour: what was asked for, how it was asked, and how far it sits from this caller's history.
    transfer_amount: Optional[float] = Field(None, ge=0.0)
    amount_history: List[float] = Field(default_factory=list)
    payee_known: Optional[bool] = None
    payee_seen_count: int = Field(0, ge=0)
    transcript: str = ""
    deadline_minutes: Optional[float] = Field(None, ge=0.0)
    call_hour: Optional[float] = Field(None, ge=0.0, le=24.0)
    usual_hour_start: float = Field(8.0, ge=0.0, le=24.0)
    usual_hour_end: float = Field(18.0, ge=0.0, le=24.0)


class HealthResponse(BaseModel):
    status: str
    service: str
    phase: str
    timestamp: str
    components: Dict[str, Any]


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/")
def root():
    return {
        "service": SERVICE_NAME,
        "phase": PHASE,
        "status": "operational",
        "endpoints": [
            "/health",
            "/dlp/scan",
            "/audio/transcribe",
            "/audio/transcript/latest",
            "/audio/analyze-deepfake",
            "/nlp/classify",
            "/audio/analyze",
            "/risk/evaluate"
        ]
    }


@app.get("/health", response_model=HealthResponse)
def health():
    voice_ready = bool(voice_detector and getattr(voice_detector, "model_loaded", False))
    whisper_ready = bool(transcriber and getattr(transcriber, "model_loaded", False))
    overall_status = "ok" if (voice_ready and whisper_ready) else "degraded"

    return HealthResponse(
        status=overall_status,
        service=SERVICE_NAME,
        phase=PHASE,
        timestamp=datetime.now(timezone.utc).isoformat(),
        components={
            "dlp": {"status": "ready", "recognizers_loaded": True},
            "voice_deepfake": {
                "status": "ready" if voice_ready else "unavailable",
                "model_loaded": voice_ready,
                "engine": "Wav2Vec2-XLSR-Large" if voice_ready else None,
                "weights_path": getattr(voice_detector, "weights_path", None)
                or getattr(voice_detector, "model_dir", None),
            },
            "whisper": {
                "status": "ready" if whisper_ready else "unavailable",
                "model_loaded": whisper_ready,
                "model_size": getattr(transcriber, "model_size", None),
            },
            "gemini": {
                "status": "configured" if getattr(gemini_engine, "api_key", None) else "unconfigured",
                "models": getattr(gemini_engine, "models_priority", []),
            },
            "social_engineering": {
                "status": "ready",
                "categories": ["urgency", "authority_impersonation", "credential_request", "payment_request"],
            },
        },
    )


@app.post("/dlp/scan")
def dlp_scan(request: ScanRequest):
    """Scans text for credentials and PII, returns redacted text and token mappings."""
    try:
        result = dlp_engine.scan_and_redact(request.text)
        return {
            "status": "success",
            "data": result
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"DLP scan error: {str(e)}")


@app.post("/nlp/classify")
def nlp_classify(request: NLPClassifyRequest):
    """Classifies text for social engineering, coercion, and phishing indicators."""
    try:
        result = social_detector.analyze_text(request.text)
        return {
            "status": "success",
            "data": result
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"NLP classification error: {str(e)}")


def _run_local_deepfake_sync(audio_data, return_embedding: bool = False) -> Dict[str, Any]:
    """Run local deepfake inference fail-closed and calibrate XLSR probabilities."""
    if voice_detector is None or not getattr(voice_detector, "model_loaded", False):
        raise HTTPException(status_code=503, detail="Local voice deepfake detector is unavailable")

    if return_embedding:
        try:
            res = voice_detector.analyze_audio(audio_data, sample_rate=16000, return_embedding=True)
        except TypeError:
            res = voice_detector.analyze_audio(audio_data, sample_rate=16000)
    else:
        res = voice_detector.analyze_audio(audio_data, sample_rate=16000)
    if not isinstance(res, dict) or not res.get("success"):
        err = res.get("error", "Local voice deepfake analysis failed") if isinstance(res, dict) else "Local voice deepfake analysis failed"
        raise HTTPException(status_code=503, detail=err)

    if "XLSR" in str(res.get("inference_engine", "")) or "Wav2Vec2" in str(res.get("inference_engine", "")):
        return apply_xlsr_calibration(res)
    return res


def _run_transcribe_sync(
    trimmed,
    language: Optional[str] = None,
    save_transcript: bool = True,
) -> Dict[str, Any]:
    if transcriber is None or not getattr(transcriber, "model_loaded", False):
        raise HTTPException(status_code=503, detail="Speech transcriber is unavailable")
    try:
        res = transcriber.transcribe(trimmed, language=language, save_transcript=save_transcript)
    except TypeError:
        res = transcriber.transcribe(trimmed, language=language) if language else transcriber.transcribe(trimmed)
    if not isinstance(res, dict) or not res.get("success"):
        err = res.get("error", "Speech transcription failed") if isinstance(res, dict) else "Speech transcription failed"
        raise HTTPException(status_code=503, detail=err)
    # Transcript path only: spoken number words become digits before inspection.
    if isinstance(res.get("transcript"), str):
        res["transcript"] = normalise_transcript(res["transcript"])
    return res


@app.post("/audio/transcribe")
async def audio_transcribe(file: UploadFile = File(...)):
    """Transcribes uploaded audio file to text using Faster-Whisper Medium and saves to transcript.txt."""
    if audio_processor is None:
        raise HTTPException(status_code=503, detail="Audio processor is unavailable")
    if transcriber is None or not getattr(transcriber, "model_loaded", False):
        raise HTTPException(status_code=503, detail="Speech transcriber is unavailable")
    if not _audio_inference_lock.acquire(blocking=False):
        raise HTTPException(status_code=503, detail="Audio inference busy; retry shortly")

    try:
        contents = await file.read()

        def _work():
            audio_data = audio_processor.load_wav_bytes(contents)
            trimmed = audio_processor.trim_silence(audio_data)
            return _run_transcribe_sync(trimmed)

        result = await asyncio.to_thread(_work)
        return {"status": "success", "data": result}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Transcription error: {str(e)}")
    finally:
        _audio_inference_lock.release()


@app.get("/audio/transcript")
@app.get("/audio/transcript/latest")
def get_transcript(download: bool = False):
    """
    Returns or downloads the unified Faster-Whisper transcript.txt text file.
    Contains all accumulated spoken text.
    """
    root_file = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "transcripts", "transcript.txt")
    ai_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "transcripts", "transcript.txt")
    target_file = root_file if os.path.exists(root_file) else ai_file

    content = ""
    if os.path.exists(target_file):
        with open(target_file, "r", encoding="utf-8") as f:
            content = f.read()

    if download:
        from fastapi.responses import Response
        return Response(
            content=content.encode("utf-8"),
            media_type="text/plain; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="transcript.txt"'}
        )
    return {
        "status": "success",
        "transcript": content,
        "file_path": target_file,
        "relative_path": os.path.join("transcripts", "transcript.txt")
    }


@app.delete("/audio/transcript")
def clear_transcript():
    """Clears the accumulated transcript.txt file to start fresh."""
    transcriber.clear_transcript_file()
    return {"status": "success", "message": "Unified transcript.txt cleared successfully."}


@app.post("/audio/analyze-deepfake")
async def audio_analyze_deepfake(file: UploadFile = File(...)):
    """Analyzes uploaded audio file for voice deepfake spoof probability with calibrated XLSR-Large."""
    if audio_processor is None:
        raise HTTPException(status_code=503, detail="Audio processor is unavailable")
    if voice_detector is None or not getattr(voice_detector, "model_loaded", False):
        raise HTTPException(status_code=503, detail="Local voice deepfake detector is unavailable")
    if not _audio_inference_lock.acquire(blocking=False):
        raise HTTPException(status_code=503, detail="Audio inference busy; retry shortly")

    try:
        contents = await file.read()

        def _work():
            audio_data = audio_processor.load_wav_bytes(contents)
            return _run_local_deepfake_sync(audio_data)

        result = await asyncio.to_thread(_work)
        return {"status": "success", "data": result}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Deepfake analysis error: {str(e)}")
    finally:
        _audio_inference_lock.release()


@app.get("/audio/speaker-profiles")
def get_speaker_profiles():
    """Returns list of enrolled executive acoustic baseline frequency profiles."""
    return {
        "status": "success",
        "data": speaker_profiler.list_profiles()
    }


@app.post("/audio/enroll-speaker")
async def enroll_speaker_profile(
    profile_id: str = Form(...),
    name: str = Form(...),
    title: str = Form(...),
    file: UploadFile = File(...)
):
    """Enrolls a new VIP speaker acoustic baseline from an audio recording."""
    try:
        contents = await file.read()
        audio_data = audio_processor.load_wav_bytes(contents)
        trimmed = audio_processor.trim_silence(audio_data)
        res = speaker_profiler.enroll_profile(profile_id, name, title, trimmed, sample_rate=16000)
        return {"status": "success" if res.get("success") else "error", "data": res}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Enrollment error: {str(e)}")


@app.post("/audio/sync-voices")
def sync_voices():
    """Scans the voices/ folder and synchronizes all audio recordings as enrolled speaker profiles."""
    try:
        enrolled = speaker_profiler.sync_voices_folder()
        profiles = speaker_profiler.list_profiles()
        payload = {
            "success": True,
            "enrolled_count": len(enrolled),
            "profiles": profiles,
        }
        return {
            "status": "success",
            "enrolled_count": len(enrolled),
            "profiles": profiles,
            "data": payload,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Sync voices error: {str(e)}")


@app.post("/audio/identify-speaker")
async def identify_speaker_endpoint(file: UploadFile = File(...)):
    """Performs 1-to-N biometric speaker identification against enrolled voice database."""
    try:
        contents = await file.read()
        audio_data = audio_processor.load_wav_bytes(contents)
        trimmed = audio_processor.trim_silence(audio_data)
        res = speaker_profiler.identify_speaker(trimmed, sample_rate=16000)
        return {"status": "success", "data": res}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Identification error: {str(e)}")


@app.post("/audio/analyze")
async def audio_analyze_pipeline(
    file: UploadFile = File(...),
    speaker_profile_id: Optional[str] = Form(None),
    engine: Optional[str] = Form("hybrid"),
    language: Optional[str] = Form(None),
):
    """
    Consolidated Audio Security Pipeline:
    - 'hybrid': Fuses Best Local Model (Wav2Vec2-XLSR-Large) + Gemini 3.5 Flash + Acoustic Speaker Frequencies.
    - 'gemini': Google Gemini 3.5 Flash Multimodal + Acoustic Speaker Frequencies.
    - 'local': 100% On-Premise Wav2Vec2-XLSR-Large + Faster-Whisper Medium + Acoustic Speaker Frequencies.
    """
    if audio_processor is None:
        raise HTTPException(status_code=503, detail="Audio processor is unavailable")

    resolved_engine = engine if isinstance(engine, str) and engine in ("hybrid", "gemini", "local") else "hybrid"
    resolved_language = language if isinstance(language, str) and language.strip() else None
    resolved_profile_id = speaker_profile_id if isinstance(speaker_profile_id, str) and speaker_profile_id.strip() else None

    if resolved_engine in ("hybrid", "local") and (
        voice_detector is None or not getattr(voice_detector, "model_loaded", False)
    ):
        raise HTTPException(status_code=503, detail="Local voice deepfake detector is unavailable")

    if not _audio_inference_lock.acquire(blocking=False):
        raise HTTPException(status_code=503, detail="Audio inference busy; retry shortly")

    try:
        contents = await file.read()
        filename = getattr(file, "filename", None)
        mime_type = _detect_audio_mime(filename, contents)

        def _pipeline_work():
            audio_data = audio_processor.load_wav_bytes(contents)
            trimmed = audio_processor.trim_silence(audio_data)

            # Overlap Gemini network I/O, Whisper transcription, and local XLSR + Acoustic profiling from t=0
            from concurrent.futures import ThreadPoolExecutor
            gemini_future = None
            whisper_future = None
            pool = ThreadPoolExecutor(max_workers=2)

            try:
                if resolved_engine in ("gemini", "hybrid"):
                    gemini_future = pool.submit(
                        gemini_engine.analyze_audio,
                        contents,
                        mime_type=mime_type,
                        filename=filename,
                    )

                if resolved_engine in ("local", "hybrid") and transcriber is not None and getattr(transcriber, "model_loaded", False):
                    whisper_future = pool.submit(
                        _run_transcribe_sync,
                        trimmed,
                        resolved_language,
                        resolved_engine == "local",
                    )

                # 1. Single Best Local Deepfake Detector (Wav2Vec2-XLSR-Large)
                local_voice_result = (
                    _run_local_deepfake_sync(audio_data)
                    if resolved_engine in ("local", "hybrid")
                    else None
                )

                # 2. Run Acoustic Speaker Profiling & aligned shared-backbone RAW embedding (concurrently with Whisper)
                frequency_profile_result = None
                if local_voice_result is not None and speaker_profiler is not None:
                    frequency_profile_result = speaker_profiler.verify_against_profile(
                        audio_data,
                        profile_id=resolved_profile_id,
                        sample_rate=16000,
                        rawnet2_spoof_score=local_voice_result.get("spoof_score"),
                    )

                # 3. Collect Gemini Cloud result if requested (already running concurrently)
                gemini_result = None
                if gemini_future is not None:
                    try:
                        gemini_result = gemini_future.result()
                    except Exception as ge:
                        print(f"[AudioPipeline] Gemini analysis warning: {ge}")
                        gemini_result = None

                gemini_success = bool(gemini_result and gemini_result.get("success"))
                if resolved_engine == "gemini" and not gemini_success:
                    raise HTTPException(
                        status_code=503,
                        detail="Gemini cloud model is currently unreachable; switch to Hybrid or Local mode.",
                    )

                # In pure Gemini mode, run Acoustic Speaker Profiling now using Gemini's spoof score
                if frequency_profile_result is None and speaker_profiler is not None:
                    deepfake_hint_score = gemini_result.get("spoof_score") if gemini_success else None
                    frequency_profile_result = speaker_profiler.verify_against_profile(
                        audio_data,
                        profile_id=resolved_profile_id,
                        sample_rate=16000,
                        rawnet2_spoof_score=deepfake_hint_score,
                    )

                actual_engine_mode = resolved_engine
                gemini_model_label = (
                    gemini_result.get("model_used", "Google gemini-3-flash-preview (Native Multimodal)")
                    if gemini_success
                    else None
                )

                # 4. Build unified Voice Verdict + Best Transcript
                if gemini_success and resolved_engine in ("gemini", "hybrid"):
                    gemini_transcript = (gemini_result.get("transcript") or "").strip()
                    if gemini_transcript:
                        file_info = (
                            transcriber.append_to_single_transcript_file(gemini_transcript)
                            if transcriber is not None
                            else {}
                        )
                        transcribe_result = {
                            "success": True,
                            "model_loaded": True,
                            "transcript": gemini_transcript,
                            "language": gemini_result.get("detected_language", "ar"),
                            "duration_seconds": round(len(audio_data) / 16000.0, 2),
                            "engine": gemini_model_label,
                            "saved_txt_file": file_info.get("file_path"),
                            "saved_txt_relative": file_info.get("relative_path"),
                            "saved_txt_filename": file_info.get("filename"),
                            "accumulated_transcript": file_info.get("accumulated_transcript", ""),
                        }
                    elif whisper_future is not None:
                        transcribe_result = whisper_future.result()
                        if transcriber is not None:
                            file_info = transcriber.append_to_single_transcript_file(transcribe_result.get("transcript", ""))
                            transcribe_result.update({
                                "saved_txt_file": file_info.get("file_path"),
                                "saved_txt_relative": file_info.get("relative_path"),
                                "saved_txt_filename": file_info.get("filename"),
                                "accumulated_transcript": file_info.get("accumulated_transcript", ""),
                            })
                    elif transcriber is not None and getattr(transcriber, "model_loaded", False):
                        transcribe_result = _run_transcribe_sync(trimmed, language=resolved_language)
                    else:
                        transcribe_result = {
                            "success": True,
                            "model_loaded": True,
                            "transcript": "",
                            "language": gemini_result.get("detected_language", "ar"),
                            "duration_seconds": round(len(audio_data) / 16000.0, 2),
                            "engine": gemini_model_label,
                        }

                    gemini_spoof = round(float(gemini_result.get("spoof_score", 0.05)), 4)
                    if resolved_engine == "hybrid" and local_voice_result is not None:
                        local_spoof = float(local_voice_result.get("spoof_score", 0.05))
                        weighted = 0.55 * gemini_spoof + 0.45 * local_spoof
                        # Never let cloud generative heuristic downgrade a high-confidence calibrated XLSR spoof detection
                        if local_spoof >= 0.85:
                            fused_spoof = round(max(weighted, 0.75 * local_spoof), 4)
                        elif gemini_spoof >= 0.88 and local_spoof >= 0.25:
                            fused_spoof = round(max(weighted, 0.75 * gemini_spoof), 4)
                        else:
                            fused_spoof = round(weighted, 4)
                        local_meta = dict(local_voice_result.get("local_model") or {})
                        local_meta["weight"] = 0.45
                        voice_result = {
                            **local_voice_result,
                            "success": True,
                            "model_loaded": True,
                            "spoof_score": fused_spoof,
                            "is_deepfake": fused_spoof >= 0.50,
                            "verdict": "AI_DEEPFAKE" if fused_spoof >= 0.50 else "AUTHENTIC_HUMAN",
                            "confidence": score_confidence(fused_spoof),
                            "inference_engine": f"Hybrid (Wav2Vec2-XLSR-Large + {gemini_model_label})",
                            "decision_policy": "HYBRID_XLSR_GEMINI",
                            "local_model": local_meta,
                            "gemini_forensics": gemini_result,
                            "gemini_explanation_ar": gemini_result.get("explanation_ar", ""),
                        }
                    else:
                        voice_result = {
                            "success": True,
                            "model_loaded": True,
                            "spoof_score": gemini_spoof,
                            "raw_spoof_score": gemini_spoof,
                            "is_deepfake": bool(gemini_result.get("is_deepfake", gemini_spoof >= 0.50)),
                            "verdict": gemini_result.get("verdict", "AI_DEEPFAKE" if gemini_spoof >= 0.50 else "AUTHENTIC_HUMAN"),
                            "confidence": gemini_result.get("confidence", score_confidence(gemini_spoof)),
                            "inference_engine": gemini_model_label,
                            "decision_policy": "GEMINI_MULTIMODAL",
                            "local_model": None,
                            "gemini_forensics": gemini_result,
                            "gemini_explanation_ar": gemini_result.get("explanation_ar", ""),
                        }
                else:
                    # Pure Local Mode or Hybrid offline fallback (Whisper already ran concurrently from t=0!)
                    if resolved_engine == "hybrid":
                        actual_engine_mode = "local_fallback"
                    if whisper_future is not None:
                        transcribe_result = whisper_future.result()
                        if resolved_engine != "local" and transcriber is not None:
                            file_info = transcriber.append_to_single_transcript_file(transcribe_result.get("transcript", ""))
                            transcribe_result.update({
                                "saved_txt_file": file_info.get("file_path"),
                                "saved_txt_relative": file_info.get("relative_path"),
                                "saved_txt_filename": file_info.get("filename"),
                                "accumulated_transcript": file_info.get("accumulated_transcript", ""),
                            })
                    else:
                        transcribe_result = _run_transcribe_sync(trimmed, language=resolved_language)
                    voice_result = local_voice_result
            finally:
                pool.shutdown(wait=False)

            transcript_text = transcribe_result.get("transcript", "")
            social_result = social_detector.analyze_text(transcript_text)
            dlp_result = dlp_engine.scan_and_redact(transcript_text)

            return {
                "status": "success",
                "data": {
                    "engine_mode": actual_engine_mode,
                    "gemini_forensics": gemini_result if gemini_success else None,
                    "gemini_explanation_ar": gemini_result.get("explanation_ar", "") if gemini_success else None,
                    "voice_deepfake": voice_result,
                    "speaker_frequency_profile": frequency_profile_result,
                    "transcription": transcribe_result,
                    "social_engineering": social_result,
                    "dlp": dlp_result,
                },
            }

        return await asyncio.to_thread(_pipeline_work)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Audio pipeline error: {str(e)}")
    finally:
        _audio_inference_lock.release()


@app.post("/audio/analyze-gemini")
async def audio_analyze_gemini(file: UploadFile = File(...)):
    """Directly analyzes audio with Google Gemini 3.5 Flash."""
    try:
        contents = await file.read()
        mime_type = _detect_audio_mime(getattr(file, "filename", None), contents)
        gemini_res = await asyncio.to_thread(
            gemini_engine.analyze_audio, contents, mime_type=mime_type, filename=file.filename
        )
        if gemini_res.get("transcript") and transcriber is not None:
            file_info = transcriber.append_to_single_transcript_file(gemini_res["transcript"])
            gemini_res["saved_txt_relative"] = file_info.get("relative_path")
            gemini_res["accumulated_transcript"] = file_info.get("accumulated_transcript")
        return {"status": "success", "data": gemini_res}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Gemini analysis error: {str(e)}")


@app.post("/risk/evaluate")
def risk_evaluate(request: RiskEvaluateRequest):
    """
    Computes Phase 1 deterministic rule-based fused risk score:
    Risk = 0.40 * Voice + 0.35 * Social + 0.25 * DLP
    """
    voice = request.voice_score
    social = request.social_score
    dlp = request.dlp_score

    fused = round(0.40 * voice + 0.35 * social + 0.25 * dlp, 4)

    level = "LOW"
    if fused >= 0.70:
        level = "HIGH"
    elif fused >= 0.40:
        level = "MEDIUM"

    return {
        "status": "success",
        "data": {
            "fused_risk": fused,
            "level": level,
            "weights": {
                "voice_deepfake": 0.40,
                "social_engineering": 0.35,
                "dlp_sensitivity": 0.25
            },
            "contributing_factors": {
                "voice_score": voice,
                "social_score": social,
                "dlp_score": dlp
            }
        }
    }


@app.post("/risk/evaluate-ml")
def risk_evaluate_ml(request: MLRiskEvaluateRequest):
    """
    Computes Phase 2 Machine Learning risk decision using XGBoost multi-class classifier
    and generates local SHAP feature attribution vectors for complete explainability.
    """
    try:
        # The caller's behaviour fills the urgency, authority and payment features before inference.
        features = caller_behaviour.build_behaviour_features(request.dict())
        payload = {**request.dict(), **features["feature_vector"]}
        result = xgb_risk_engine.predict_and_explain(payload)
        return {
            "status": "success",
            "data": {**result, "behaviour": features,
                     "behaviour_score": caller_behaviour.behaviour_score(features)}
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"XGBoost risk inference failed: {str(e)}")


class EnrollmentIntegrityRequest(BaseModel):
    clean: List[Dict[str, float]] = Field(default_factory=list)
    compressed: List[Dict[str, float]] = Field(default_factory=list)
    cohort: List[Dict[str, float]] = Field(default_factory=list)
    samples: Optional[int] = None
    duration_seconds: Optional[float] = Field(None, ge=0.0)


@app.post("/enrollment/integrity")
def enrollment_integrity(request: EnrollmentIntegrityRequest):
    """
    Reports whether an enrolled voice profile survives telephone compression, or must be abstained from.
    """
    try:
        result = enrolment_integrity.assess(clean=request.clean, compressed=request.compressed,
                                            cohort=request.cohort, samples=request.samples,
                                            duration_seconds=request.duration_seconds)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))
    return {"status": "success", "data": result}


@app.post("/risk/behaviour")
def risk_behaviour(request: MLRiskEvaluateRequest):
    """
    Returns the caller-behaviour signals and their explainable score without loading the model,
    so the same numbers are available when the ML engine is not running.
    """
    features = caller_behaviour.build_behaviour_features(request.dict())
    return {
        "status": "success",
        "data": {**features, "behaviour_score": caller_behaviour.behaviour_score(features),
                 "engine": "CALLER_BEHAVIOUR"}
    }


if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("app:app", host="0.0.0.0", port=port, reload=False)

# -------------------------------------------------------------
# Document & Semantic Similarity Endpoints (Unified Gateway)
# -------------------------------------------------------------
from typing import Literal
from threading import BoundedSemaphore
import subprocess
from pathlib import Path
import json

_doc_slots = BoundedSemaphore(2)

class TextEmbedRequest(BaseModel):
    text: str = Field(min_length=1, max_length=100000)

@app.post('/similarity/embed')
def similarity_embed(request: TextEmbedRequest):
    try:
        from semantic_similarity import embed
        return {'status': 'success', 'data': embed(request.text)}
    except Exception:
        raise HTTPException(503, 'Local similarity model unavailable or input exceeds window limit') from None

class DocumentRequest(BaseModel):
    content: str = Field(min_length=1, max_length=2796204)
    format: Literal['txt', 'csv', 'pdf', 'docx', 'png', 'jpg', 'jpeg']

class PdfRequest(BaseModel):
    content: str = Field(min_length=1, max_length=2796204)
    mode: Literal['inspect', 'render']
    regions: list[dict] = Field(default_factory=list, max_length=1000)

@app.post('/documents/pdf')
def protected_pdf(request: PdfRequest):
    if not _doc_slots.acquire(blocking=False):
        raise HTTPException(503, 'PDF processing busy')
    try:
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('pdf_protection.py'))],
            input=request.model_dump_json().encode(), capture_output=True, timeout=120, check=True)
        return {'status': 'success', 'data': json.loads(result.stdout)}
    except Exception:
        raise HTTPException(422, 'Complete PDF inspection unavailable') from None
    finally:
        _doc_slots.release()

@app.post('/documents/extract')
def extract_document(request: DocumentRequest):
    if not _doc_slots.acquire(blocking=False):
        raise HTTPException(503, 'Document inspection busy. Retry shortly.')
    try:
        content = base64.b64decode(request.content, validate=True)
        if len(content) > 2 * 1024 * 1024:
            raise ValueError()
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('document_extract.py')), request.format],
                                input=content, capture_output=True, timeout=120, check=True)
        data = json.loads(result.stdout)
        return {'status': 'success', 'data': data}
    except Exception:
        raise HTTPException(422, 'Unable to inspect complete document text. Use a text-only UTF-8 file, PDF or DOCX within the limits.') from None
    finally:
        _doc_slots.release()
