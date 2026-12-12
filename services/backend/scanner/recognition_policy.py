"""Owner-selected automatic-import rule using server-computed match strength.

This score is not a calibrated probability. Never accept it from an API body.
"""

import uuid

AUTO_IMPORT_THRESHOLD = 0.88
AUTO_IMPORT_POLICY = "match-strength-v2"


def close_match(candidates):
    """Scores are rounded to thousandths by the recognizer. Fail closed on bad scores."""
    if len(candidates) < 2:
        return False
    scores = [c.get("match_score") if isinstance(c, dict) else None for c in candidates[:2]]
    if any(type(score) not in (float, int) or not 0 <= score <= 1 for score in scores):
        return True
    return round(scores[0] - scores[1], 6) < 0.04


def may_auto_import(result):
    candidates = result.get("candidates")
    if result.get("status") != "MATCHED" or not isinstance(candidates, list) or not candidates:
        return False
    candidate = candidates[0]
    if not isinstance(candidate, dict):
        return False
    try:
        uuid.UUID(candidate.get("printing_id", ""))
    except (ValueError, TypeError, AttributeError):
        return False
    strength = candidate.get("match_score")
    return bool(
        isinstance(strength, (int, float))
        and not isinstance(strength, bool)
        and AUTO_IMPORT_THRESHOLD < strength <= 1
        and not close_match(candidates)
    )
