"""
Phase 9 Inference Module (Social Engineering mBERT)
Quick start interface requested in Phase 9 specification.
"""

import os
import sys

# Ensure local imports resolve
base_dir = os.path.dirname(os.path.abspath(__file__))
if base_dir not in sys.path:
    sys.path.insert(0, base_dir)

from social_engineering.detector import SocialEngineeringDetector, build_social_engineering_detector
from social_engineering.model import LABELS, LABEL_THRESHOLDS, SocialEngineeringmBERT

__all__ = ["build_social_engineering_detector", "SocialEngineeringDetector", "LABELS", "LABEL_THRESHOLDS", "SocialEngineeringmBERT"]

if __name__ == "__main__":
    detector, model, tok = build_social_engineering_detector()
    
    # Test English
    en_sample = "hello this is the security team of your bank, please read me the code we just sent you"
    en_res = detector.predict(en_sample)
    print("\n--- Test Sample 1 (English) ---")
    print("Input:", en_sample)
    print("Overall Social Engineering Score:", en_res["overall_social_eng_score"])
    for lbl, pred in en_res["predictions"].items():
        print(f"  [{lbl}] Score: {pred['score']} | Flagged: {pred['flagged']}")

    # Test Egyptian Arabic
    ar_sample = "فورا يا فندم أنا بتكلم من خدمة عملاء البنك ولازم تديني كود التأكيد حالا قبل ما الحساب يتقفل"
    ar_res = detector.predict(ar_sample)
    print("\n--- Test Sample 2 (Egyptian Arabic) ---")
    print("Input:", ar_sample)
    print("Overall Social Engineering Score:", ar_res["overall_social_eng_score"])
    for lbl, pred in ar_res["predictions"].items():
        print(f"  [{lbl}] Score: {pred['score']} | Flagged: {pred['flagged']}")
