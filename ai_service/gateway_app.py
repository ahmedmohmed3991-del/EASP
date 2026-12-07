"""Lightweight DLP gateway profile; voice models are intentionally not loaded here."""
from fastapi import FastAPI
from pydantic import BaseModel, Field
from boundary import InternalBoundary
from dlp.engine import DLPEngine
from social_engineering.detector import SocialEngineeringDetector
import base64
import json
import subprocess
import sys
from pathlib import Path
from typing import Literal
from fastapi import HTTPException
from threading import BoundedSemaphore
import os
import importlib
voice_app = None
document_slots = BoundedSemaphore(2)

app = FastAPI(title="EASP Gateway inspection service")
app.add_middleware(InternalBoundary)
dlp = DLPEngine()
social = SocialEngineeringDetector()

@app.on_event('startup')
def load_detectors():
    if dlp.arabic_ner.enabled: dlp.arabic_ner.load()
    if os.getenv('EASP_ENABLE_VOICE') == 'true':
        global voice_app
        voice_app = importlib.import_module('app')
        # Reuse the existing full audio pipeline while retaining gateway DLP/OCR endpoints.
        app.router.routes.extend(route for route in voice_app.app.routes if getattr(route, 'path', '').startswith('/audio/'))


class TextRequest(BaseModel):
    text: str = Field(min_length=1, max_length=20000)


@app.get('/health')
def health():
    voice_ready = bool(voice_app and getattr(voice_app.voice_detector, 'model_loaded', False) and getattr(voice_app.transcriber, 'model_loaded', False))
    return {"status": "healthy", "profile": "gateway-with-voice" if voice_app else "gateway-only", "dlp": "regex+arabic-ner" if dlp.arabic_ner.enabled else "regex", "social": "rules", "voice": "ready" if voice_ready else "unavailable" if voice_app else "not-loaded", "voice_model": getattr(getattr(voice_app, "voice_detector", None), "inference_engine", "RawNet2" if voice_ready else None), "ocr": "tesseract-ara-eng"}


@app.post('/dlp/scan')
def scan(request: TextRequest):
    return {"status": "success", "data": dlp.scan_and_redact(request.text)}


@app.post('/nlp/classify')
def classify(request: TextRequest):
    result = social.analyze_text(request.text)
    result['engine'] = 'rule-based-gateway-profile'
    return {"status": "success", "data": result}


@app.post('/similarity/embed')
def similarity_embed(request: TextRequest):
    try:
        from semantic_similarity import embed
        return {'status': 'success', 'data': embed(request.text)}
    except Exception:
        raise HTTPException(503, 'Local similarity model unavailable or input exceeds window limit') from None


class DocumentRequest(BaseModel):
    content: str = Field(min_length=1, max_length=2796204)
    format: Literal['txt', 'csv', 'pdf', 'docx', 'pptx', 'png', 'jpg', 'jpeg']


class PdfRequest(BaseModel):
    content: str = Field(min_length=1, max_length=2796204)
    mode: Literal['inspect', 'render']
    regions: list[dict] = Field(default_factory=list, max_length=1000)


@app.post('/documents/pdf')
def protected_pdf(request: PdfRequest):
    if not document_slots.acquire(blocking=False):
        raise HTTPException(503, 'PDF processing busy')
    try:
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('pdf_protection.py'))],
            input=request.model_dump_json().encode(), capture_output=True, timeout=120, check=True)
        return {'status': 'success', 'data': json.loads(result.stdout)}
    except Exception:
        raise HTTPException(422, 'Complete PDF inspection unavailable') from None
    finally:
        document_slots.release()


class WorkbookRequest(BaseModel):
    mode: Literal['inspect', 'build']
    content: str = Field(default='', max_length=2796204)
    rows: list[list[str | int | float | bool | None]] = Field(default_factory=list, max_length=2001)


@app.post('/documents/workbook')
def workbook(request: WorkbookRequest):
    if not document_slots.acquire(blocking=False):
        raise HTTPException(503, 'Document inspection busy')
    try:
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('university_workbook.py'))],
            input=request.model_dump_json().encode(), capture_output=True, timeout=45, check=True)
        return {'status': 'success', 'data': json.loads(result.stdout)}
    except Exception:
        raise HTTPException(422, 'Complete workbook processing unavailable') from None
    finally:
        document_slots.release()


@app.post('/documents/extract')
def extract_document(request: DocumentRequest):
    if not document_slots.acquire(blocking=False):
        raise HTTPException(503, 'Document inspection busy. Retry shortly.')
    try:
        content = base64.b64decode(request.content, validate=True)
        if len(content) > 2 * 1024 * 1024:
            raise ValueError()
        # A disposable process bounds parser time and isolates malformed files from the service.
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('document_extract.py')), request.format],
                                input=content, capture_output=True, timeout=120, check=True)
        data = json.loads(result.stdout)
        return {'status': 'success', 'data': data}
    except Exception:
        raise HTTPException(422, 'Unable to inspect complete document text. Use a text-only UTF-8 file, PDF or DOCX within the limits.') from None
    finally:
        document_slots.release()
