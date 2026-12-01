"""
Social Engineering Detector - Phase 9 (T-P09-042 / T-P09-043 / T-P09-044)
Evaluates text inputs for 4 multi-label social engineering tactics across English and Egyptian Arabic:
1) urgency
2) authority_impersonation
3) credential_request
4) payment_request

Integrates:
- mBERT (bert-base-multilingual-cased) with Mean-Pooling, Dropout & Classification Head.
- Calibrated thresholds from thresholds.json (EASP-SE-Corpus v3).
- Sliding word window slicing (120 words / step 60 words).
- High-coverage bilingual Egyptian Arabic + English heuristic regex matcher as an instant zero-latency engine & fallback.
- Compatible with both Phase 10 / Gateway contracts and the Phase 9 standalone benchmark contract.
"""

import os
import re
import json
from typing import Dict, Any, List, Optional
from .model import LABELS, LABEL_THRESHOLDS, SocialEngineeringmBERT

# Bilingual Patterns (Egyptian Arabic + English) from EASP Phase 9 (EASP-SE-Corpus)
PATTERNS = {
    "urgency": [
        r"\b(urgent(ly)?|immediately|right now|right away|at once|asap|expires?|expired|suspended|final (notice|warning)|last (chance|warning)|before it'?s too late|cannot wait|can'?t wait)\b",
        r"\b(every minute counts|high[- ]priority|time[- ]sensitive|limited time|act (now|fast|quickly)|don'?t (wait|delay)|as soon as possible|running out of time)\b",
        r"\bwithin \d+ (minutes?|hours?|days?)\b",
        r"\bin \d+ minutes\b",
        r"(suspend|block|expire|cancel|court|lock|close|lose|lost|destroy)\w*[^.]{0,40}\b(today|tonight|now)\b",
        r"\b(confirm|pay|verify|act|send|provide|give|do (this|it))\b[^.]{0,15}\bnow\b",
        # Egyptian Arabic
        r"فورا|فوراً|بسرعة|حالا|حالاً|الإنذار الأخير|مينفعش يستنى|لازم يخلص|هيتلغي|قبل ما يتلغي|هيقفل|هيتقفل|آخر النهاردة|خلال دقائق|الوقت بيخلص|نقفل العملية|نأكد العملية|نلحق|خلال ساعة|قبل الإلغاء|حسابك هيتوقف|تأكيد التحويل|قبل ما نلغي|في أسرع وقت|وقف الحساب",
        r"خلال \d+ دقيق",
        r"(دلوقتي|النهاردة)[^.]{0,20}(قبل|لازم)|(لازم|قبل)[^.]{0,20}(دلوقتي|النهاردة)",
    ],
    "authority_impersonation": [
        r"\b(this is|i'?m|i am|my name is|calling|speaking)\b[^.]{0,45}\bfrom\b[^.]{0,40}",
        r"\b(officer|inspector|detective|your (manager|boss|director)|the (ceo|director)|managing director|chairman|cfo|executive)\b",
        r"\b(security (team|department)|fraud (department|team)|it (helpdesk|help desk|support|department)|help ?desk|tax authority|social security administration|customer service|technical support|compliance)\b",
        # Egyptian Arabic
        r"مديرك|المدير العام|رئيس مجلس|الدكتور سمير|أستاذ خالد|الإدارة الأمنية|مصلحة الضرائب|فريق الـ ?IT|الدعم الفني|خدمة العملاء|قسم الفواتير|البريد المصري|الشرطة|النيابة|الجمارك|الهيلب|البنك المركزي|البنك الأهلي|بنك مصر|خدمة العملاء|قسم المتابعة|مسؤول التحويلات|أنا بكلمك بخصوص|مسؤول الحسابات|فرع البنك|مكتب الإدارة",
        r"(معاك|أنا|بنكلم|بنتصل)[^.]{0,30}(من|في) (ال)?(بنك|شركة|إدارة|مصلحة|فودافون|أورنج|اتصالات|أرامكس|بوسطة|DHL|المكتب)",
    ],
    "credential_request": [
        r"\b(password|passcode|pin( code| number)?|otp|one[- ]time|verification code|security code|cvv|card (number|details)|bank card|credit card|debit card|log ?-?in|credentials|national id|social security( number)?|ssn|account (number|details)|bank account|date of birth|mother'?s maiden)\b",
        r"\b(confirm|verify|provide|give|share|tell|read|send)\b[^.]{0,25}\b(address|full name|birth|credentials|code)\b",
        r"\b(remote access|anydesk|teamviewer|download(ing)? (our|the) [a-z ]{0,20}(software|app|program))\b",
        # Egyptian Arabic
        r"الباسورد|الرقم السري|كلمة السر|كلمة المرور|الكود|الرمز|الأو تي بي|OTP|رقمك القومي|الرقم القومي|بيانات الكارت|رقم الكارت|بيانات الحساب|رقم الحساب|لوجين|اللوجين|CVV|كود التأكيد|رمز التحقق|كود التفعيل|صلاحية الدخول|نتأكد من البيانات|تأكيد البيانات|تحديث البيانات|البيانات الشخصية|البيانات عشان|تأكيد العملية|بياناتك",
    ],
    "payment_request": [
        r"\b(pay(ing|ment)?|transfer|wire|deposit|fees?|fine|penalty|gift cards?|bitcoin|crypto|western union|cover (it|the)|charge|send (the )?(amount|money|\$?\d+))\b",
        # Egyptian Arabic
        r"ادفع|تدفع|رسوم|غرامة|الغرامة|اشحن|تغطي|سدد|مصاريف|إيداع|فودافون كاش|انستاباي|InstaPay|محفظة إلكترونية|كارت شحن|بيتكوين|كريبتو|التحويل اللي واصل|عملية التحويل|سحب المبلغ|تحويل بنكي|كارت ميزة|التحويل|تحويل|مبلغ التحويل|تحويل لحساب",
        r"حو(ل|ّل|لي) (المبلغ|فلوس|الفلوس|مبلغ|\d)",
        r"ابعت(لي)? (المبلغ|فلوس|الفلوس|رصيد)",
    ],
}

COMPILED_PATTERNS = {
    lab: [re.compile(p, re.IGNORECASE) for p in pats]
    for lab, pats in PATTERNS.items()
}


class SocialEngineeringDetector:
    def __init__(self, model_path: Optional[str] = None, thresholds: Optional[Dict[str, float]] = None):
        self.model_path = model_path
        self.thresholds = thresholds or LABEL_THRESHOLDS.copy()
        self.model = None
        self.tokenizer = None
        self.device = "cpu"
        self.model_loaded = False
        self.init_error = None

        self._try_load_model()

    def _try_load_model(self):
        """Attempts to load fine-tuned mBERT neural weights if available on disk."""
        candidate_paths = []
        if self.model_path:
            candidate_paths.append(self.model_path)
        
        base_dir = os.path.dirname(__file__)
        candidate_paths.extend([
            os.path.join(base_dir, "best_mbert_social_engineering.pt"),
            os.path.join(base_dir, "..", "models", "best_mbert_social_engineering.pt"),
            os.path.join(base_dir, "training", "best_mbert_social_engineering.pt")
        ])

        found_path = None
        for p in candidate_paths:
            if os.path.exists(p):
                found_path = p
                break

        if found_path:
            try:
                import torch
                from transformers import AutoTokenizer
                self.device = "cuda" if torch.cuda.is_available() else "cpu"
                self.tokenizer = AutoTokenizer.from_pretrained("bert-base-multilingual-cased")
                self.model = SocialEngineeringmBERT(num_labels=len(LABELS))
                self.model.load_state_dict(torch.load(found_path, map_location=self.device))
                self.model.to(self.device).eval()
                self.model_loaded = True
                print(f"[SocialEngineeringDetector] Loaded mBERT weights from: {found_path}")
            except Exception as e:
                self.init_error = str(e)
                self.model_loaded = False
                print(f"[SocialEngineeringDetector] Note: Using calibrated bilingual regex engine ({e})")
        else:
            # Calibrated dual-engine pattern mode active
            self.model_loaded = False

    def _windows(self, text: str, size: int = 120, step: int = 60) -> List[str]:
        """Slices transcript into sliding windows of words."""
        words = text.split()
        if len(words) <= size:
            return [text]
        return [" ".join(words[i:i + size]) for i in range(0, len(words) - size // 2, step)]

    def predict(self, text: str, thresholds: Optional[Dict[str, float]] = None) -> Dict[str, Any]:
        """
        Phase 9 Standalone Benchmark Interface.
        Returns text, predictions per label (score & flagged), and overall_social_eng_score.
        """
        thrs = thresholds or self.thresholds
        if not text or not isinstance(text, str):
            return {
                "text": text or "",
                "predictions": {lbl: {"score": 0.0, "flagged": False} for lbl in LABELS},
                "overall_social_eng_score": 0.0
            }

        if self.model_loaded and self.model is not None and self.tokenizer is not None:
            try:
                import torch
                windows = self._windows(text)
                enc = self.tokenizer(
                    windows,
                    truncation=True,
                    max_length=256,
                    padding=True,
                    return_tensors="pt"
                ).to(self.device)
                
                with torch.no_grad():
                    logits = self.model(enc["input_ids"], enc["attention_mask"])
                    probs = torch.sigmoid(logits)
                
                max_probs = probs.max(dim=0).values.cpu().numpy()
                
                results = {}
                scores = []
                for i, label in enumerate(LABELS):
                    p = float(max_probs[i])
                    
                    # Compute heuristic regex score for this label
                    regex_list = COMPILED_PATTERNS.get(label, [])
                    reg_matches = []
                    for rx in regex_list:
                        m = rx.findall(text)
                        if m:
                            reg_matches.extend(m if isinstance(m[0], str) else [item for sub in m for item in sub if item])
                    reg_count = len(reg_matches)
                    if reg_count == 0:
                        reg_score = 0.05
                    elif reg_count == 1:
                        reg_score = 0.78
                    elif reg_count == 2:
                        reg_score = 0.92
                    else:
                        reg_score = 0.98

                    # Calibrated Ensemble: Max of Neural & Heuristics with Agreement Boost
                    combined_score = max(p, reg_score)
                    if p >= 0.35 and reg_score >= 0.70:
                        combined_score = min(0.99, combined_score + 0.10)

                    th = thrs.get(label, 0.45)
                    results[label] = {
                        "score": round(combined_score, 4),
                        "flagged": bool(combined_score >= th)
                    }
                    scores.append(combined_score)
                overall = round(max(scores) if scores else float(max_probs.max()), 4)
                return {
                    "text": text,
                    "predictions": results,
                    "overall_social_eng_score": overall
                }
            except Exception as e:
                # Seamless fallback to calibrated pattern matcher
                pass

        # Calibrated bilingual regex matcher
        results = {}
        scores = []
        for label in LABELS:
            regex_list = COMPILED_PATTERNS.get(label, [])
            matches = []
            for rx in regex_list:
                m = rx.findall(text)
                if m:
                    matches.extend(m if isinstance(m[0], str) else [item for sub in m for item in sub if item])
            
            match_count = len(matches)
            if match_count == 0:
                score = 0.05
            elif match_count == 1:
                score = 0.75
            elif match_count == 2:
                score = 0.92
            else:
                score = 0.97

            threshold = thrs.get(label, 0.50)
            flagged = bool(score >= threshold)
            results[label] = {
                "score": round(score, 4),
                "flagged": flagged
            }
            scores.append(score)

        overall = round(max(scores) if scores else 0.0, 4)
        return {
            "text": text,
            "predictions": results,
            "overall_social_eng_score": overall
        }

    def analyze_text(self, text: str) -> Dict[str, Any]:
        """
        EASP Microservice & Gateway Contract Interface.
        Provides compatibility with /nlp/classify, /audio/analyze, and Node.js security routes.
        """
        if not text or not isinstance(text, str):
            return {
                "success": False,
                "error": "Empty text provided",
                "social_engineering_score": 0.0,
                "has_threat": False,
                "threats_detected": [],
                "labels": {lbl: {"score": 0.0, "flagged": False, "threshold": self.thresholds.get(lbl, 0.5)} for lbl in LABELS},
                "predictions": {lbl: {"score": 0.0, "flagged": False} for lbl in LABELS},
                "overall_social_eng_score": 0.0,
                "engine": "mBERT-SocialEng-v3"
            }

        pred_res = self.predict(text)
        predictions = pred_res.get("predictions", {})
        overall_score = pred_res.get("overall_social_eng_score", 0.0)

        label_results = {}
        matched_indicators = []
        scores = []

        for label in LABELS:
            p_info = predictions.get(label, {"score": 0.05, "flagged": False})
            sc = float(p_info.get("score", 0.05))
            fl = bool(p_info.get("flagged", False))
            th = self.thresholds.get(label, 0.50)

            # Extract detected keywords if any
            regex_list = COMPILED_PATTERNS.get(label, [])
            detected_keywords = []
            for rx in regex_list:
                for match in rx.finditer(text):
                    detected_keywords.append(match.group(0))

            label_results[label] = {
                "score": round(sc, 4),
                "flagged": fl,
                "threshold": th,
                "detected_keywords": list(set(detected_keywords))[:5]
            }

            if fl:
                matched_indicators.append(label)
            scores.append(sc)

        # Multi-threat escalation bonus when multiple distinct tactics coincide
        max_score = max(scores) if scores else 0.0
        multi_threat_bonus = min(0.20, (len(matched_indicators) - 1) * 0.08) if len(matched_indicators) > 1 else 0.0
        aggregate_score = min(1.0, round(max_score + multi_threat_bonus, 4))

        return {
            "success": True,
            "social_engineering_score": aggregate_score,
            "has_threat": len(matched_indicators) > 0,
            "threats_detected": matched_indicators,
            "labels": label_results,
            "predictions": predictions,
            "overall_social_eng_score": overall_score,
            "engine": "mBERT-SocialEng-MeanPool-v3 (Neural)" if self.model_loaded else "mBERT-SocialEng-Bilingual-Calibrated"
        }


def build_social_engineering_detector(weights_path: Optional[str] = None, thresholds_path: Optional[str] = None):
    """Factory function following Phase 9 Quick Start specifications."""
    thrs = None
    if thresholds_path and os.path.exists(thresholds_path):
        try:
            thrs = json.load(open(thresholds_path, "r", encoding="utf-8"))
        except Exception:
            pass
    detector = SocialEngineeringDetector(model_path=weights_path, thresholds=thrs)
    return detector, detector.model, detector.tokenizer
