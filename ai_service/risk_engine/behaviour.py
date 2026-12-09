"""Caller behaviour risk features for the XGBoost risk engine.

Four signals about what the caller asked for extend the engine's existing features: the amount, the
urgency of the wording, whether the payee is unfamiliar, and how far the call deviates from the
caller's own history. ``build_feature_vector`` returns the engine's six features in the order it
already uses, so the trained model accepts them without retraining; ``behaviour_score`` gives an
explainable score for the same signals when the model is not available.

Standard library only: this module must stay importable where the model stack is not installed.
"""

from typing import Any, Dict, Iterable, List, Optional, Sequence

FEATURE_ORDER = (
    "deepfake_score",
    "urgency_score",
    "authority_score",
    "credential_score",
    "payment_score",
    "dlp_entity_count",
)

# A transfer this size with no history behind it is already worth a second look.
DEFAULT_LARGE_AMOUNT = 100_000.0

URGENCY_TERMS = (
    "urgent", "immediately", "right now", "act now", "last chance", "within the hour",
    "before it closes", "today only", "no time", "hurry",
    "عاجل", "فورا", "فوراً", "حالا", "حالاً", "بسرعة", "آخر فرصة", "النهاردة بس", "مفيش وقت",
)

AUTHORITY_TERMS = (
    "i am the manager", "on behalf of the director", "the ceo asked", "police", "court",
    "tax authority", "compliance department", "from the bank",
    "النيابة", "المباحث", "جهة رسمية", "المدير بيقول", "بناء على تعليمات", "من البنك",
)


def _clamp(value: float) -> float:
    return max(0.0, min(1.0, float(value)))


def _median(values: Sequence[float]) -> float:
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return float(ordered[middle])
    return (ordered[middle - 1] + ordered[middle]) / 2.0


def _mad(values: Sequence[float], median: float) -> float:
    return _median([abs(value - median) for value in values])


def _numbers(values: Optional[Iterable[Any]]) -> List[float]:
    if not values:
        return []
    return [float(value) for value in values if isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0]


def amount_features(amount: Optional[float], history: Optional[Iterable[Any]] = None) -> Dict[str, Any]:
    """How unusual the requested amount is against the caller's own payments."""
    payments = _numbers(history)
    if amount is None:
        return {"value": None, "median": _median(payments) if payments else None, "ratio": None, "robust_z": None, "risk": 0.0}
    value = max(0.0, float(amount))
    if not payments:
        return {"value": value, "median": None, "ratio": None, "robust_z": None, "risk": _clamp(value / DEFAULT_LARGE_AMOUNT)}
    median = _median(payments)
    spread = _mad(payments, median)
    ratio = value / median if median > 0 else (10.0 if value > 0 else 0.0)
    if spread > 0:
        robust_z = (value - median) / (1.4826 * spread)
    else:
        robust_z = 0.0 if value <= median else 6.0
    return {"value": value, "median": median, "ratio": round(ratio, 4), "robust_z": round(robust_z, 4),
            "risk": _clamp(max(ratio / 10.0, robust_z / 6.0))}


def payee_features(known: Optional[bool], seen_count: int = 0) -> Dict[str, Any]:
    """Whether the money would go somewhere this caller has paid before."""
    if known is False:
        risk = 0.85
    elif known is None:
        risk = 0.5
    elif seen_count <= 1:
        risk = 0.45
    else:
        risk = 0.1
    return {"known": known, "seen_count": int(seen_count or 0), "risk": risk}


def _term_hits(text: str, terms: Sequence[str]) -> List[str]:
    lowered = (text or "").lower()
    return [term for term in terms if term in lowered]


def urgency_features(transcript: str = "", deadline_minutes: Optional[float] = None) -> Dict[str, Any]:
    hits = _term_hits(transcript, URGENCY_TERMS)
    risk = _clamp(len(hits) / 3.0)
    if deadline_minutes is not None and deadline_minutes <= 15:
        risk = _clamp(risk + 0.4)
    return {"terms": hits, "deadline_minutes": deadline_minutes, "risk": round(risk, 4)}


def authority_features(transcript: str = "") -> Dict[str, Any]:
    hits = _term_hits(transcript, AUTHORITY_TERMS)
    return {"terms": hits, "risk": round(_clamp(len(hits) / 2.0), 4)}


def deviation_features(call_hour: Optional[float] = None, usual_start: float = 8.0, usual_end: float = 18.0,
                       amount_risk: float = 0.0) -> Dict[str, Any]:
    """How far the call sits from the hours and amounts this caller normally uses."""
    outside = None
    risk = 0.0
    if call_hour is not None:
        outside = not (usual_start <= float(call_hour) <= usual_end)
        if outside:
            risk = 0.5
    risk = max(risk, 0.6 if amount_risk >= 0.7 else 0.0)
    return {"call_hour": call_hour, "usual_hours": [usual_start, usual_end], "outside_usual_hours": outside, "risk": round(risk, 4)}


def build_behaviour_features(incident: Dict[str, Any]) -> Dict[str, Any]:
    """Turn caller behaviour inputs into the four signals plus the engine's feature vector."""
    incident = incident or {}
    amount = amount_features(incident.get("transfer_amount"), incident.get("amount_history"))
    payee = payee_features(incident.get("payee_known"), incident.get("payee_seen_count", 0))
    urgency = urgency_features(incident.get("transcript", ""), incident.get("deadline_minutes"))
    authority = authority_features(incident.get("transcript", ""))
    deviation = deviation_features(incident.get("call_hour"), incident.get("usual_hour_start", 8.0),
                                   incident.get("usual_hour_end", 18.0), amount["risk"])
    vector = {
        "deepfake_score": _clamp(incident.get("deepfake_score", 0.0) or 0.0),
        "urgency_score": urgency["risk"],
        "authority_score": authority["risk"],
        "credential_score": _clamp(incident.get("credential_score", 0.0) or 0.0),
        "payment_score": round(max(amount["risk"], payee["risk"]), 4),
        "dlp_entity_count": max(0, int(incident.get("dlp_entity_count", 0) or 0)),
    }
    return {"amount": amount, "payee": payee, "urgency": urgency, "authority": authority,
            "deviation": deviation, "feature_vector": vector}


def behaviour_score(features: Dict[str, Any]) -> Dict[str, Any]:
    """Explainable score for the same signals, used when the model is unavailable."""
    vector = (features or {}).get("feature_vector", {})
    deviation = (features or {}).get("deviation", {}).get("risk", 0.0)
    contributions = {
        "payment": round(0.35 * float(vector.get("payment_score", 0.0)), 4),
        "urgency": round(0.20 * float(vector.get("urgency_score", 0.0)), 4),
        "authority": round(0.15 * float(vector.get("authority_score", 0.0)), 4),
        "deviation": round(0.15 * float(deviation or 0.0), 4),
        "deepfake": round(0.10 * float(vector.get("deepfake_score", 0.0)), 4),
        "sensitive_values": round(0.05 * min(1.0, float(vector.get("dlp_entity_count", 0)) / 3.0), 4),
    }
    score = round(_clamp(sum(contributions.values())), 4)
    level = "HIGH" if score >= 0.70 else "MEDIUM" if score >= 0.40 else "LOW"
    return {"score": score, "level": level, "contributions": contributions}
