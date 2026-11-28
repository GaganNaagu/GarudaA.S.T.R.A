import math
import uuid
from datetime import datetime
from typing import Any, Dict, Optional, Tuple

from database.models.ai_events import Alert
from database.models.infrastructure import CameraFeed
from database.models.system import SightingEvidence
from services.ai.recognition.ranking_service import compute_composite_scores


def _normalize_confidence(confidence_score: Optional[float]) -> float:
    """Normalize confidence scores from [0, 1] or [0, 100] scales into [0.0, 100.0]."""
    if confidence_score is None or isinstance(confidence_score, bool):
        return 0.0
    try:
        val = float(confidence_score)
    except (TypeError, ValueError):
        return 0.0
    if not math.isfinite(val):
        return 0.0
    if 0.0 < val <= 1.0:
        val *= 100.0
    return max(0.0, min(100.0, val))


def classify_alert_priority(
    confidence_score: Optional[float],
    person_priority: Optional[str],
    verification_status: Optional[str] = None,
    alert_status: Optional[str] = None,
) -> Tuple[str, str]:
    """
    Deterministically classify an alert into ('High' | 'Medium' | 'Low', reason).

    Precedence:
    1. Dismissed alerts ('Rejected False Positive', 'FALSE ALARM') or Rejected sightings -> Low
    2. Confirmed sighting OR confidence >= 75% OR (Critical/URGENT/High case & >= 55%) -> High
    3. Moderate confidence (50-74.9%) OR Critical/URGENT/High/Normal case -> Medium
    4. Everything else (< 50% and Low/unspecified case priority) -> Low
    """
    confidence = _normalize_confidence(confidence_score)
    verif_norm = verification_status.strip().lower() if isinstance(verification_status, str) else ""
    alert_norm = alert_status.strip().lower() if isinstance(alert_status, str) else ""
    prio_clean = person_priority.strip() if isinstance(person_priority, str) else ""
    prio_norm = prio_clean.lower()

    if alert_norm in {"rejected false positive", "false alarm"} or verif_norm == "rejected":
        return ("Low", "Dismissed or rejected false positive")

    if verif_norm == "confirmed":
        return ("High", "Confirmed sighting evidence by investigator")

    if confidence >= 75.0:
        return ("High", f"High facial confidence ({confidence:.1f}%)")

    if prio_norm in {"critical", "urgent", "high"} and confidence >= 55.0:
        return ("High", f"{prio_clean} case priority with {confidence:.1f}% match confidence")

    if 50.0 <= confidence < 75.0:
        return ("Medium", f"Moderate match confidence ({confidence:.1f}%) requiring triage")

    if prio_norm in {"critical", "urgent", "high", "normal"}:
        return (
            "Medium",
            f"{prio_clean} case priority requiring operator review ({confidence:.1f}% confidence)",
        )

    return ("Low", f"Low match confidence ({confidence:.1f}%) and low/unspecified case priority")


def enrich_alert_triage(
    alert: Alert,
    sighting_map: Dict[uuid.UUID, SightingEvidence],
    camera_map: Dict[uuid.UUID, CameraFeed],
) -> Dict[str, Any]:
    """
    Compute non-mutating triage enrichment attributes for an Alert ORM object.
    Returns fields compatible with AlertRead without dirtying the SQLAlchemy session.
    """
    det = getattr(alert, "detection_event", None)
    person = getattr(alert, "missing_person", None)
    det_id = getattr(alert, "detection_event_id", None)

    sighting = (sighting_map or {}).get(det_id) if det_id is not None else None

    camera_id = getattr(det, "camera_id", None) if det is not None else None
    camera = (camera_map or {}).get(camera_id) if camera_id is not None else None
    if camera is None and det is not None:
        camera = getattr(det, "camera_feed", None)

    raw_cam_name = getattr(camera, "name", None) if camera is not None else None
    camera_name = raw_cam_name if isinstance(raw_cam_name, str) else None

    raw_verif = getattr(sighting, "verification_status", None) if sighting is not None else None
    verification_status = raw_verif if isinstance(raw_verif, str) else None

    det_conf = getattr(det, "confidence_score", None) if det is not None else None
    sighting_sim = getattr(sighting, "similarity_score", None) if sighting is not None else None

    if isinstance(det_conf, (int, float)) and not isinstance(det_conf, bool):
        confidence_score: Optional[float] = float(det_conf)
    elif isinstance(sighting_sim, (int, float)) and not isinstance(sighting_sim, bool):
        confidence_score = float(sighting_sim)
    else:
        confidence_score = None

    raw_prio = getattr(person, "priority", None) if person is not None else None
    person_priority = raw_prio if isinstance(raw_prio, str) else None

    raw_alert_status = getattr(alert, "status", None)
    alert_status = raw_alert_status if isinstance(raw_alert_status, str) else None

    priority_tier, priority_reason = classify_alert_priority(
        confidence_score=confidence_score,
        person_priority=person_priority,
        verification_status=verification_status,
        alert_status=alert_status,
    )

    composite_score: Optional[float] = None
    if sighting is not None:
        sim_val = (
            float(sighting_sim)
            if isinstance(sighting_sim, (int, float)) and not isinstance(sighting_sim, bool)
            else (confidence_score or 0.0)
        )
        raw_qual = getattr(sighting, "quality_score", None)
        qual_val = (
            float(raw_qual)
            if isinstance(raw_qual, (int, float)) and not isinstance(raw_qual, bool)
            else 0.0
        )
        det_ts = getattr(det, "timestamp", None) if det is not None else None
        s_ts = getattr(sighting, "created_at", None)
        a_ts = getattr(alert, "created_at", None)
        ts = next((t for t in (det_ts, s_ts, a_ts) if isinstance(t, (datetime, str))), None)

        scored = compute_composite_scores(
            [
                {
                    "id": str(getattr(sighting, "id", getattr(alert, "id", ""))),
                    "similarity": sim_val,
                    "quality": qual_val,
                    "timestamp": ts,
                }
            ]
        )
        if scored:
            composite_score = scored[0]["composite_score"]

    return {
        "priority_tier": priority_tier,
        "priority_reason": priority_reason,
        "camera_name": camera_name,
        "verification_status": verification_status,
        "composite_score": composite_score,
    }
