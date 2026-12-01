"""
Google Gemini 3.5 Flash Audio Defense & Forensics Engine
Provides Native Multimodal Voice Deepfake Analysis and Superhuman Arabic Dialect Transcription.
"""

import os
import json
import time
import base64
import socket
import urllib.error
import urllib.request
from typing import Dict, Any, Optional

# Resilient DNS Resolver for Google Generative Language APIs
# Prevents [Errno 11001] getaddrinfo failed caused by broken local IPv6 router DNS (e.g. fe80::1)
_ORIG_GETADDRINFO = socket.getaddrinfo
_RESOLVED_GOOGLE_IPS = ['172.217.113.4', '172.217.112.4', '172.217.114.4', '172.217.116.4', '172.217.117.4', '172.217.118.4', '172.217.119.4', '172.217.115.4']

def _resilient_getaddrinfo(host, port, *args, **kwargs):
    try:
        return _ORIG_GETADDRINFO(host, port, *args, **kwargs)
    except socket.gaierror:
        if 'googleapis.com' in str(host):
            try:
                doh_url = f"https://1.1.1.1/dns-query?name={host}&type=A"
                req = urllib.request.Request(doh_url, headers={"accept": "application/dns-json"})
                with urllib.request.urlopen(req, timeout=3) as resp:
                    d = json.loads(resp.read().decode("utf-8"))
                    ips = [ans["data"] for ans in d.get("Answer", []) if ans.get("type") == 1]
                    if ips:
                        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ips[0], port))]
            except Exception:
                pass
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (_RESOLVED_GOOGLE_IPS[0], port))]
        raise

socket.getaddrinfo = _resilient_getaddrinfo

def _load_local_gemini_key() -> str:
    env_val = os.getenv("GEMINI_API_KEY", "").strip()
    if env_val:
        return env_val
    base_dir = os.path.dirname(os.path.abspath(__file__))
    for candidate in (os.path.join(base_dir, ".env"), os.path.join(os.path.dirname(base_dir), ".env")):
        if os.path.exists(candidate):
            try:
                with open(candidate, "r", encoding="utf-8") as fh:
                    for raw in fh:
                        line = raw.strip()
                        if not line or line.startswith("#") or "=" not in line:
                            continue
                        k, v = line.split("=", 1)
                        if k.strip() == "GEMINI_API_KEY" and v.strip():
                            return v.strip().strip('"').strip("'")
            except OSError:
                pass
    return ""


DEFAULT_GEMINI_KEY = _load_local_gemini_key()


class GeminiAudioDefenseEngine:
    def __init__(self, api_key: Optional[str] = None):
        self.api_key = (api_key or DEFAULT_GEMINI_KEY or "").strip()
        self.models_priority = [
            "gemini-flash-lite-latest",
            "gemini-3.5-flash-lite",
            "gemini-flash-latest",
            "gemini-3-flash-preview",
        ]
        self.timeout_seconds = float(os.getenv("GEMINI_AUDIO_TIMEOUT", "8.0"))
        self._cooldown_until: Dict[str, float] = {}

    def analyze_audio(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        filename: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Sends raw audio waveform directly to Gemini 3.5 Flash for native multimodal inspection:
        - Superhuman Egyptian/Arabic dialect transcription.
        - Acoustic vocoder artifacts & synthetic speech detection.
        - Social engineering & coercion detection.
        """
        if not audio_bytes or len(audio_bytes) == 0:
            return {
                "success": False,
                "error": "Empty audio bytes provided",
                "transcript": "",
                "is_deepfake": False,
                "spoof_score": 0.0
            }

        audio_b64 = base64.b64encode(audio_bytes).decode("utf-8")

        prompt = (
            "You are an expert Cyber-Security Audio Defense and Forensic Speech AI. "
            "Listen closely to the raw acoustics, room reverberation, vocal tract resonances, breathing patterns, "
            "and phonetics in this audio recording. "
            "Identify: 1) Exact spoken transcript (understanding Egyptian and Arabic dialects and names), "
            "2) Whether the voice is Authentic Natural Human or Synthetic AI Deepfake (vocoded, cloned, ElevenLabs, VITS, HiFi-GAN), "
            "3) Technical explanation in Arabic for your verdict, "
            "4) Social engineering or threat coercion.\n"
            "Return a STRICT JSON object with this exact structure:\n"
            "{\n"
            '  "transcript": "Exact Arabic speech text spoken in the audio",\n'
            '  "is_deepfake": false,\n'
            '  "spoof_score": 0.05,\n'
            '  "confidence": "HIGH",\n'
            '  "verdict": "AUTHENTIC_HUMAN",\n'
            '  "speech_naturalness": 96,\n'
            '  "explanation_ar": "شرح علمي دقيق باللغة العربية لطبيعة الصوت ونبرته ووجود رنين الحنجرة والتنفس الطبيعي من عدمه",\n'
            '  "threat_level": "LOW",\n'
            '  "detected_language": "ar-EG"\n'
            "}"
        )

        payload = {
            "contents": [{
                "parts": [
                    {"text": prompt},
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": audio_b64
                        }
                    }
                ]
            }],
            "generationConfig": {
                "response_mime_type": "application/json",
                "temperature": 0.1
            }
        }

        data_bytes = json.dumps(payload).encode("utf-8")
        now = time.monotonic()
        deadline = now + max(2.0, self.timeout_seconds)

        for model in self.models_priority:
            if self._cooldown_until.get(model, 0.0) > time.monotonic():
                continue
            remaining = deadline - time.monotonic()
            if remaining <= 0.4:
                break
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={self.api_key}"
            req = urllib.request.Request(
                url,
                data=data_bytes,
                headers={"Content-Type": "application/json"},
            )
            try:
                with urllib.request.urlopen(req, timeout=min(self.timeout_seconds, remaining)) as resp:
                    if resp.status == 200:
                        res = json.loads(resp.read().decode("utf-8"))
                        text = (res["candidates"][0]["content"]["parts"][0]["text"] or "").strip()
                        if text.startswith("```"):
                            text = text.strip("`").lstrip()
                            if text.lower().startswith("json"):
                                text = text[4:].lstrip()
                        parsed = json.loads(text)
                        parsed["success"] = True
                        parsed["model_used"] = f"Google {model} (Native Multimodal)"
                        return parsed
            except urllib.error.HTTPError as http_err:
                print(f"[GeminiEngine] Error calling {model}: {http_err}")
                if http_err.code == 404:
                    self._cooldown_until[model] = time.monotonic() + 300.0
                if http_err.code == 400:
                    break
            except Exception as e:
                print(f"[GeminiEngine] Error calling {model}: {e}")
                continue

        return {
            "success": False,
            "error": "Gemini API call failed across all priority models",
            "transcript": "",
            "is_deepfake": False,
            "spoof_score": 0.0,
            "verdict": "UNKNOWN",
            "explanation_ar": "تعذر الاتصال بمحرك Gemini السحابي؛ يرجى التحقق من اتصال الإنترنت أو استخدام المحرك المحلي."
        }
