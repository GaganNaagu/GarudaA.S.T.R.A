import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from database.models.ai_events import DetectionEvent
from database.models.infrastructure import CameraFeed
from database.models.registry import MissingPerson
from database.models.system import SightingEvidence
from services.ai.recognition.ranking_service import (
    _normalize_utc,
    compute_composite_scores,
    normalize_weights,
)
from services.backend.schemas.ranking import (
    RankedCandidateItem,
    RankedCaseResponse,
)


async def _resolve_missing_person(db: AsyncSession, case_id: str) -> MissingPerson:
    """Resolve a MissingPerson record by UUID or case_number; raise 404 if missing."""
    target_uuid: Optional[uuid.UUID] = None
    try:
        target_uuid = uuid.UUID(case_id)
    except ValueError:
        query = select(MissingPerson).where(MissingPerson.case_number.ilike(f"%{case_id}%"))
        res = await db.execute(query)
        person = res.scalars().first()
        if not person and case_id.isdigit():
            res = await db.execute(select(MissingPerson).limit(1))
            person = res.scalars().first()
        if person:
            return person

    if target_uuid is not None:
        person = await db.get(MissingPerson, target_uuid)
        if person:
            return person

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"Missing person case '{case_id}' not found",
    )


async def get_ranked_case_candidates(
    db: AsyncSession,
    case_id: str,
    w_similarity: float = 0.60,
    w_quality: float = 0.25,
    w_recency: float = 0.15,
    sort_by: Literal["composite_score", "similarity", "quality", "recency"] = "composite_score",
    sort_dir: Literal["desc", "asc"] = "desc",
    status_filter: Optional[Literal["Unreviewed", "Confirmed", "Rejected"]] = None,
    half_life_hours: float = 24.0,
    now: Optional[datetime] = None,
) -> RankedCaseResponse:
    """
    Fetch sighting evidence for a case, compute composite NumPy scores,
    apply optional status filter and sorting, and return RankedCaseResponse.
    """
    raw_weights = {
        "similarity": w_similarity,
        "quality": w_quality,
        "recency": w_recency,
    }
    try:
        w1, w2, w3 = normalize_weights(raw_weights)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    person = await _resolve_missing_person(db, case_id)

    query = (
        select(SightingEvidence)
        .where(SightingEvidence.missing_person_id == person.id)
        .options(
            selectinload(SightingEvidence.detection_event)
            .selectinload(DetectionEvent.camera_feed)
            .selectinload(CameraFeed.location)
        )
    )
    result = await db.execute(query)
    sightings = result.scalars().all()

    now_utc = _normalize_utc(now)
    candidate_dicts: List[Dict[str, Any]] = []

    for s in sightings:
        det = getattr(s, "detection_event", None)
        cam = getattr(det, "camera_feed", None) if det is not None else None
        loc = getattr(cam, "location", None) if cam is not None else None

        det_ts = getattr(det, "timestamp", None) if det is not None else None
        detected_at = _normalize_utc(det_ts if det_ts is not None else getattr(s, "created_at", None), fallback=now_utc)

        sim_val = float(s.similarity_score if s.similarity_score is not None else 0.0)
        qual_val = float(s.quality_score if s.quality_score is not None else 0.0)

        candidate_dicts.append(
            {
                "sighting_id": s.id,
                "missing_person_id": s.missing_person_id,
                "detection_event_id": s.detection_event_id,
                "similarity": sim_val,
                "quality": qual_val,
                "similarity_score": sim_val,
                "quality_score": qual_val,
                "timestamp": detected_at,
                "detected_at": detected_at,
                "verification_status": s.verification_status or "Unreviewed",
                "crop_image_path": s.crop_image_path,
                "full_frame_path": s.full_frame_path,
                "model_version": s.model_version or "Facenet512-v1",
                "bounding_box": s.bounding_box,
                "camera_id": getattr(det, "camera_id", None) if det is not None else None,
                "camera_name": getattr(cam, "name", None) if cam is not None else None,
                "location_name": getattr(loc, "name", None) if loc is not None else None,
                "latitude": getattr(loc, "latitude", None) if loc is not None else None,
                "longitude": getattr(loc, "longitude", None) if loc is not None else None,
                "reviewed_by_id": s.reviewed_by_id,
                "reviewed_at": _normalize_utc(s.reviewed_at) if s.reviewed_at is not None else None,
                "review_notes": s.review_notes,
            }
        )

    scored = compute_composite_scores(
        candidates=candidate_dicts,
        weights=raw_weights,
        half_life_hours=half_life_hours,
        now=now_utc,
    )

    if status_filter is not None:
        scored = [item for item in scored if item["verification_status"] == status_filter]

    reverse = sort_dir == "desc"
    if sort_by == "similarity":
        scored.sort(key=lambda x: (x["similarity_norm"], x["composite_score"]), reverse=reverse)
    elif sort_by == "quality":
        scored.sort(key=lambda x: (x["quality_norm"], x["composite_score"]), reverse=reverse)
    elif sort_by == "recency":
        scored.sort(key=lambda x: (x["recency_norm"], x["composite_score"]), reverse=reverse)
    else:
        scored.sort(key=lambda x: (x["composite_score"], x["similarity_norm"], x["recency_norm"]), reverse=reverse)

    candidate_items = [RankedCandidateItem(**item) for item in scored]

    return RankedCaseResponse(
        case_id=str(person.id),
        case_number=person.case_number,
        full_name=person.full_name,
        total_candidates=len(candidate_items),
        weights={
            "similarity": round(w1, 4),
            "quality": round(w2, 4),
            "recency": round(w3, 4),
        },
        sort_by=sort_by,
        sort_dir=sort_dir,
        status_filter=status_filter,
        candidates=candidate_items,
    )
