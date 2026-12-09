from .behaviour import FEATURE_ORDER, build_behaviour_features, behaviour_score

# The behaviour features are standard library only and must stay importable without the model stack.
try:
    from .xgboost_risk import XGBoostRiskEngine, FEATURE_NAMES, CLASSES
except Exception:  # pragma: no cover - only when xgboost/shap are not installed
    XGBoostRiskEngine = None
    FEATURE_NAMES = list(FEATURE_ORDER)
    CLASSES = ["ALLOW", "ESCALATE", "BLOCK"]

__all__ = ["XGBoostRiskEngine", "FEATURE_NAMES", "CLASSES", "FEATURE_ORDER",
           "build_behaviour_features", "behaviour_score"]
