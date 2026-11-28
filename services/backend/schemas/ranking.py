import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict


class ScoreMetricDetail(BaseModel):
    raw: float
    normalized: float
    weight: float
    weighted_contribution: float

    model_config = ConfigDict(from_attributes=True)


class ScoreBreakdown(BaseModel):
    similarity: ScoreMetricDetail
    quality: ScoreMetricDetail
    recency: ScoreMetricDetail

    model_config = ConfigDict(from_attributes=True)


class RankedCandidateItem(BaseModel):
    rank: int
    sighting_id: uuid.UUID
    missing_person_id: uuid.UUID
    detection_event_id: Optional[uuid.UUID] = None
    composite_score: float
    similarity_score: float
    quality_score: float
    similarity_norm: float
    quality_norm: float
    recency_norm: float
    age_hours: float
    verification_status: str
    crop_image_path: str
    full_frame_path: str
    model_version: str = "Facenet512-v1"
    bounding_box: Optional[Dict[str, Any]] = None
    camera_id: Optional[uuid.UUID] = None
    camera_name: Optional[str] = None
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    detected_at: datetime
    reviewed_by_id: Optional[uuid.UUID] = None
    reviewed_at: Optional[datetime] = None
    review_notes: Optional[str] = None
    breakdown: ScoreBreakdown

    model_config = ConfigDict(from_attributes=True)


class RankedCaseResponse(BaseModel):
    case_id: str
    case_number: str
    full_name: str
    total_candidates: int
    weights: Dict[str, float]
    sort_by: str
    sort_dir: str
    status_filter: Optional[str] = None
    candidates: List[RankedCandidateItem]

    model_config = ConfigDict(from_attributes=True)
