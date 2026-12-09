"""Voice enrolment integrity: does a profile survive the telephone?

An enrolment profile is only useful if it still recognises its own speaker after the audio has been
through a phone line. This module measures that: it takes the acoustic features extracted from the
clean enrolment samples and from the same samples after telephone compression, and reports how far
the profile's centre moved, whether it is still closer to its own speaker than to the rest of the
cohort, and therefore whether the profile should be kept, flagged as degraded, or abstained from.

It also carries the compression itself so a caller can produce the compressed set with the same
channel model the robustness evaluation uses.
"""

import numpy as np

from telephony_robustness import apply_condition

DEFAULT_MIN_SAMPLES = 3
DEFAULT_MIN_DURATION_SEC = 20.0
DEFAULT_MAX_DRIFT = 1.0        # one clean standard deviation of movement is the most a profile may take
DEFAULT_MIN_MARGIN = 0.0       # the profile must stay closer to its own speaker than to any other

ENROLL_OK = "ENROLL_OK"
DEGRADED = "DEGRADED"
ABSTAIN = "ABSTAIN"


def telephone_roundtrip(samples, sr=16000):
    """The compressed copy of an enrolment clip: 8 kHz mu-law, back at the original rate."""
    return apply_condition(samples, sr, "g711_ulaw")[0]


def feature_keys(features):
    """The numeric features in a stable order, so two profiles can be compared."""
    if not isinstance(features, dict):
        raise ValueError("Features must be a mapping of name to number")
    keys = sorted(name for name, value in features.items() if isinstance(value, (int, float)) and not isinstance(value, bool))
    if not keys:
        raise ValueError("No numeric features to compare")
    return keys


def vectorise(features, keys):
    return np.array([float(features[key]) for key in keys], dtype=np.float64)


def _as_vectors(group):
    """Accept either feature mappings or plain vectors."""
    group = list(group)
    if not group:
        raise ValueError("No samples were supplied")
    if isinstance(group[0], dict):
        keys = feature_keys(group[0])
        return [vectorise(entry, keys) for entry in group]
    return [np.asarray(entry, dtype=np.float64) for entry in group]


def within_spread(vectors):
    """Typical distance of an enrolment sample from the profile centre."""
    vectors = np.asarray(_as_vectors(vectors), dtype=np.float64)
    if len(vectors) < 2:
        return 0.0
    centre = vectors.mean(axis=0)
    return float(np.sqrt(np.mean(np.sum((vectors - centre) ** 2, axis=1))))


def centroid_drift(clean_vectors, compressed_vectors):
    """Distance between the clean and the compressed centre, in clean spreads."""
    clean = np.asarray(_as_vectors(clean_vectors), dtype=np.float64)
    compressed = np.asarray(_as_vectors(compressed_vectors), dtype=np.float64)
    spread = within_spread(clean)
    distance = float(np.sqrt(np.sum((compressed.mean(axis=0) - clean.mean(axis=0)) ** 2)))
    if spread <= 0:
        return {"distance": round(distance, 6), "spread": 0.0, "drift": None}
    return {"distance": round(distance, 6), "spread": round(spread, 6), "drift": round(distance / spread, 4)}


def margin(centre, cohort):
    """How much closer the profile is to its own speaker than to the nearest other profile."""
    if not cohort:
        return None
    centre = np.asarray(centre, dtype=np.float64)
    nearest = min(float(np.sqrt(np.sum((np.asarray(other, dtype=np.float64) - centre) ** 2))) for other in cohort)
    return round(nearest, 6)


def assess(clean, compressed, cohort=None, samples=None, duration_seconds=None,
           min_samples=DEFAULT_MIN_SAMPLES, min_duration=DEFAULT_MIN_DURATION_SEC,
           max_drift=DEFAULT_MAX_DRIFT, min_margin=DEFAULT_MIN_MARGIN):
    """Decide whether an enrolled profile is usable, degraded, or should be abstained from.

    clean and compressed are lists of feature mappings (one per enrolment sample).
    cohort is a list of feature mappings from other speakers, used for the identity margin.
    """
    if not clean:
        return {"status": ABSTAIN, "reasons": ["No clean enrolment samples were supplied"], "drift": None, "margin": None}
    if not compressed:
        return {"status": ABSTAIN, "reasons": ["No compressed enrolment samples were supplied"], "drift": None, "margin": None}
    keys = feature_keys(clean[0])
    for group, name in ((clean, "clean"), (compressed, "compressed")):
        for entry in group:
            if sorted(name for name, value in entry.items() if isinstance(value, (int, float)) and not isinstance(value, bool)) != keys:
                raise ValueError(f"The {name} samples do not share the same numeric features")
    sample_count = samples if samples is not None else len(clean)
    reasons = []
    drift = centroid_drift([vectorise(entry, keys) for entry in clean], [vectorise(entry, keys) for entry in compressed])
    if sample_count < min_samples:
        reasons.append(f"Only {sample_count} enrolment samples; at least {min_samples} are needed")
    if duration_seconds is not None and duration_seconds < min_duration:
        reasons.append(f"Only {duration_seconds:.1f}s of enrolment audio; at least {min_duration:.0f}s is needed")

    clean_centre = np.asarray([vectorise(entry, keys) for entry in clean]).mean(axis=0)
    compressed_centre = np.asarray([vectorise(entry, keys) for entry in compressed]).mean(axis=0)
    cohort_vectors = [vectorise(entry, keys) for entry in (cohort or [])]
    own = float(np.sqrt(np.sum((compressed_centre - clean_centre) ** 2)))
    identity = {"clean": margin(clean_centre, cohort_vectors), "compressed": margin(compressed_centre, cohort_vectors),
                "own": round(own, 6)}

    if reasons:
        return {"status": ABSTAIN, "reasons": reasons, "drift": drift, "margin": identity}

    if drift["drift"] is not None and drift["drift"] > max_drift:
        reasons.append(f"The profile centre moved {drift['drift']:.2f} clean spreads under telephone compression; "
                       f"at most {max_drift:.1f} is allowed")
    if identity["compressed"] is not None and identity["compressed"] - own <= min_margin:
        reasons.append("After compression the profile is no closer to its own speaker than to another enrolled profile")
        return {"status": ABSTAIN, "reasons": reasons, "drift": drift, "margin": identity}
    if reasons:
        return {"status": DEGRADED, "reasons": reasons, "drift": drift, "margin": identity}
    return {"status": ENROLL_OK,
            "reasons": ["The profile still recognises its speaker after telephone compression"],
            "drift": drift, "margin": identity}
