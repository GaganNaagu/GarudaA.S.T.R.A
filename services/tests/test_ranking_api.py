import math
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from database.models.ai_events import DetectionEvent
from database.models.infrastructure import CameraFeed, Location
from database.models.registry import MissingPerson
from database.models.system import SightingEvidence
from services.ai.recognition.ranking_service import compute_composite_scores
from services.backend.api import deps
from services.backend.api.v1.endpoints.ranking import router as ranking_router

_ranking_test_app = FastAPI()
_ranking_test_app.include_router(ranking_router, prefix="/api/v1/ranking")

mock_db = AsyncMock()
_ranking_test_app.dependency_overrides[deps.get_db] = lambda: mock_db
client = TestClient(_ranking_test_app)


# ---------------------------------------------------------------------------
# Direct NumPy Composite Scoring Engine Tests
# ---------------------------------------------------------------------------


def test_compute_composite_scores_default_weights_math():
    candidates = [
        {"id": "cand-1", "similarity": 0.90, "quality": 0.80, "age_hours": 24.0},
        {"id": "cand-2", "similarity": 0.50, "quality": 0.20, "age_hours": 48.0},
    ]
    res = compute_composite_scores(candidates)
    assert len(res) == 2
    assert res[0]["id"] == "cand-1"
    assert res[0]["rank"] == 1
    assert res[1]["id"] == "cand-2"
    assert res[1]["rank"] == 2

    expected_rec_1 = math.exp(-24.0 / 24.0)
    expected_score_1 = (0.60 * 0.90 + 0.25 * 0.80 + 0.15 * expected_rec_1) * 100.0
    assert res[0]["composite_score"] == pytest.approx(expected_score_1, abs=0.01)

    expected_rec_2 = math.exp(-48.0 / 24.0)
    expected_score_2 = (0.60 * 0.50 + 0.25 * 0.20 + 0.15 * expected_rec_2) * 100.0
    assert res[1]["composite_score"] == pytest.approx(expected_score_2, abs=0.01)

    bd = res[0]["breakdown"]
    assert bd["similarity"]["weight"] == pytest.approx(0.60, abs=1e-4)
    assert bd["quality"]["weight"] == pytest.approx(0.25, abs=1e-4)
    assert bd["recency"]["weight"] == pytest.approx(0.15, abs=1e-4)
    total_contrib = (
        bd["similarity"]["weighted_contribution"]
        + bd["quality"]["weighted_contribution"]
        + bd["recency"]["weighted_contribution"]
    )
    assert total_contrib == pytest.approx(res[0]["composite_score"], abs=0.02)


def test_compute_composite_scores_scale_normalization_and_clamping():
    unit_scale = [{"id": "u", "similarity": 0.85, "quality": 0.72, "age_hours": 0.0}]
    pct_scale = [{"id": "p", "similarity": 85.0, "quality": 72.0, "age_hours": 0.0}]

    res_u = compute_composite_scores(unit_scale)
    res_p = compute_composite_scores(pct_scale)
    assert res_u[0]["composite_score"] == pytest.approx(res_p[0]["composite_score"], abs=1e-4)
    assert res_u[0]["composite_score"] == pytest.approx(84.0, abs=1e-4)

    clamped = compute_composite_scores([
        {"id": "over", "similarity": 140.0, "quality": 220.0, "age_hours": -5.0},
        {"id": "under", "similarity": -0.4, "quality": -10.0, "age_hours": 0.0},
    ])
    assert clamped[0]["id"] == "over"
    assert clamped[0]["composite_score"] == pytest.approx(100.0, abs=1e-4)
    assert clamped[1]["id"] == "under"
    assert clamped[1]["composite_score"] == pytest.approx(15.0, abs=1e-4)


def test_compute_composite_scores_custom_unnormalized_weights():
    candidates = [
        {"id": "high-qual", "similarity": 0.60, "quality": 1.00, "age_hours": 0.0},
        {"id": "high-sim", "similarity": 0.90, "quality": 0.20, "age_hours": 0.0},
    ]
    # Unnormalized weights 2, 1, 1 -> normalized 0.50, 0.25, 0.25
    res = compute_composite_scores(
        candidates,
        weights={"similarity": 2.0, "quality": 1.0, "recency": 1.0},
    )
    for item in res:
        bd = item["breakdown"]
        assert bd["similarity"]["weight"] == pytest.approx(0.50, abs=1e-4)
        assert bd["quality"]["weight"] == pytest.approx(0.25, abs=1e-4)
        assert bd["recency"]["weight"] == pytest.approx(0.25, abs=1e-4)

    # high-qual: (0.5*0.6 + 0.25*1.0 + 0.25*1.0)*100 = 80.0
    # high-sim:  (0.5*0.9 + 0.25*0.2 + 0.25*1.0)*100 = 75.0
    assert res[0]["id"] == "high-qual"
    assert res[0]["composite_score"] == pytest.approx(80.0, abs=1e-4)
    assert res[1]["id"] == "high-sim"
    assert res[1]["composite_score"] == pytest.approx(75.0, abs=1e-4)


def test_compute_composite_scores_edge_cases():
    # Empty list
    assert compute_composite_scores([]) == []

    # All-zero weights raise ValueError (even with empty candidates)
    with pytest.raises(ValueError):
        compute_composite_scores(
            [{"id": "a", "similarity": 0.8, "quality": 0.8, "age_hours": 1.0}],
            weights={"similarity": 0.0, "quality": 0.0, "recency": 0.0},
        )
    with pytest.raises(ValueError):
        compute_composite_scores([], weights={"similarity": 0.0, "quality": 0.0, "recency": 0.0})

    # Negative weights or non-positive half-life raise ValueError
    with pytest.raises(ValueError):
        compute_composite_scores(
            [{"id": "a", "similarity": 0.8, "quality": 0.8, "age_hours": 1.0}],
            weights={"similarity": -0.5, "quality": 1.0, "recency": 0.5},
        )
    with pytest.raises(ValueError):
        compute_composite_scores(
            [{"id": "a", "similarity": 0.8, "quality": 0.8, "age_hours": 1.0}],
            half_life_hours=0.0,
        )


def test_compute_composite_scores_mixed_naive_and_utc_datetimes_and_recency_order():
    now_utc = datetime(2026, 11, 28, 12, 0, 0, tzinfo=timezone.utc)
    older_naive = datetime(2026, 11, 27, 12, 0, 0)  # 24h older, naive UTC
    newer_aware = datetime(2026, 11, 28, 11, 0, 0, tzinfo=timezone.utc)  # 1h older, aware UTC
    offset_tz = timezone(timedelta(hours=5, minutes=30))
    middle_offset = (now_utc - timedelta(hours=6)).astimezone(offset_tz)

    candidates = [
        {"id": "older", "similarity": 0.85, "quality": 0.80, "timestamp": older_naive},
        {"id": "middle", "similarity": 0.85, "quality": 0.80, "timestamp": middle_offset},
        {"id": "newer", "similarity": 0.85, "quality": 0.80, "timestamp": newer_aware},
    ]

    # Should not raise TypeError even with naive `now`
    res = compute_composite_scores(candidates, now=now_utc.replace(tzinfo=None))
    assert [item["id"] for item in res] == ["newer", "middle", "older"]
    assert res[0]["age_hours"] == pytest.approx(1.0, abs=0.01)
    assert res[1]["age_hours"] == pytest.approx(6.0, abs=0.01)
    assert res[2]["age_hours"] == pytest.approx(24.0, abs=0.01)
    assert res[0]["composite_score"] > res[1]["composite_score"] > res[2]["composite_score"]


# ---------------------------------------------------------------------------
# FastAPI Endpoint Tests (/api/v1/ranking/case/{case_id})
# ---------------------------------------------------------------------------


def _make_mock_sighting(
    person_id: uuid.UUID,
    similarity_score: float,
    quality_score: float,
    detected_at: datetime,
    verification_status: str = "Unreviewed",
    camera_name: str = "CAM-01",
    location_name: str = "Sector 18 Metro",
    lat: float = 28.57,
    lng: float = 77.32,
) -> MagicMock:
    loc = MagicMock(spec=Location)
    loc.name = location_name
    loc.latitude = lat
    loc.longitude = lng

    cam = MagicMock(spec=CameraFeed)
    cam.id = uuid.uuid4()
    cam.name = camera_name
    cam.location = loc

    det = MagicMock(spec=DetectionEvent)
    det.id = uuid.uuid4()
    det.camera_id = cam.id
    det.camera_feed = cam
    det.timestamp = detected_at

    s = MagicMock(spec=SightingEvidence)
    s.id = uuid.uuid4()
    s.missing_person_id = person_id
    s.detection_event_id = det.id
    s.detection_event = det
    s.similarity_score = similarity_score
    s.quality_score = quality_score
    s.verification_status = verification_status
    s.crop_image_path = f"uploads/crops/{s.id}.jpg"
    s.full_frame_path = f"uploads/frames/{s.id}.jpg"
    s.model_version = "AdaFace-IR50"
    s.bounding_box = {"x": 10, "y": 20, "w": 80, "h": 95}
    s.reviewed_by_id = None
    s.reviewed_at = None
    s.review_notes = None
    s.created_at = detected_at.replace(tzinfo=None)
    return s


def test_ranking_endpoint_404_unknown_case():
    fake_id = str(uuid.uuid4())
    mock_db.get.return_value = None
    mock_res = MagicMock()
    mock_res.scalars.return_value.first.return_value = None
    mock_db.execute.return_value = mock_res

    res = client.get(f"/api/v1/ranking/case/{fake_id}")
    assert res.status_code == 404
    assert "not found" in str(res.json()["detail"]).lower()

    res_code = client.get("/api/v1/ranking/case/MP-DOES-NOT-EXIST")
    assert res_code.status_code == 404


def test_ranking_endpoint_422_validation_errors():
    case_id = str(uuid.uuid4())

    # Invalid sort_by
    res_sort = client.get(f"/api/v1/ranking/case/{case_id}?sort_by=invalid_col")
    assert res_sort.status_code == 422

    # Invalid sort_dir
    res_dir = client.get(f"/api/v1/ranking/case/{case_id}?sort_dir=sideways")
    assert res_dir.status_code == 422

    # All-zero weights
    res_zero = client.get(
        f"/api/v1/ranking/case/{case_id}?w_similarity=0&w_quality=0&w_recency=0"
    )
    assert res_zero.status_code == 422
    assert "greater than zero" in str(res_zero.json()["detail"]).lower()

    # Out-of-range weight
    res_range = client.get(f"/api/v1/ranking/case/{case_id}?w_similarity=1.5")
    assert res_range.status_code == 422


def test_ranking_endpoint_200_ranked_breakdown_and_filters():
    case_uuid = uuid.uuid4()
    person = MagicMock(spec=MissingPerson)
    person.id = case_uuid
    person.case_number = "MP-2026-0891"
    person.full_name = "Kavita Verma"

    now = datetime.now(timezone.utc)
    s_best = _make_mock_sighting(
        person_id=case_uuid,
        similarity_score=94.0,
        quality_score=90.0,
        detected_at=now - timedelta(minutes=15),
        verification_status="Confirmed",
        camera_name="CAM-GATE-1",
    )
    s_mid = _make_mock_sighting(
        person_id=case_uuid,
        similarity_score=80.0,
        quality_score=96.0,
        detected_at=now - timedelta(hours=3),
        verification_status="Unreviewed",
        camera_name="CAM-PLAZA-2",
    )
    s_low = _make_mock_sighting(
        person_id=case_uuid,
        similarity_score=55.0,
        quality_score=40.0,
        detected_at=now - timedelta(hours=40),
        verification_status="Rejected",
        camera_name="CAM-BACK-3",
    )

    mock_db.get.return_value = person
    mock_res = MagicMock()
    mock_res.scalars.return_value.all.return_value = [s_low, s_best, s_mid]
    mock_res.scalars.return_value.first.return_value = person
    mock_db.execute.return_value = mock_res

    # 1. Default composite ranking
    res = client.get(f"/api/v1/ranking/case/{case_uuid}")
    assert res.status_code == 200
    data = res.json()
    assert data["case_id"] == str(case_uuid)
    assert data["case_number"] == "MP-2026-0891"
    assert data["full_name"] == "Kavita Verma"
    assert data["total_candidates"] == 3
    assert sum(data["weights"].values()) == pytest.approx(1.0, abs=1e-3)

    candidates = data["candidates"]
    assert [c["sighting_id"] for c in candidates] == [
        str(s_best.id),
        str(s_mid.id),
        str(s_low.id),
    ]
    assert [c["rank"] for c in candidates] == [1, 2, 3]
    assert candidates[0]["camera_name"] == "CAM-GATE-1"
    assert candidates[0]["location_name"] == "Sector 18 Metro"

    for c in candidates:
        bd = c["breakdown"]
        contrib_sum = (
            bd["similarity"]["weighted_contribution"]
            + bd["quality"]["weighted_contribution"]
            + bd["recency"]["weighted_contribution"]
        )
        assert contrib_sum == pytest.approx(c["composite_score"], abs=0.02)

    # 2. Status filter
    res_confirmed = client.get(f"/api/v1/ranking/case/{case_uuid}?status_filter=Confirmed")
    assert res_confirmed.status_code == 200
    conf_data = res_confirmed.json()
    assert conf_data["total_candidates"] == 1
    assert conf_data["candidates"][0]["sighting_id"] == str(s_best.id)
    assert conf_data["candidates"][0]["verification_status"] == "Confirmed"

    # 3. Sort by quality descending (s_mid has quality 96.0 > s_best 90.0)
    res_qual = client.get(f"/api/v1/ranking/case/{case_uuid}?sort_by=quality&sort_dir=desc")
    assert res_qual.status_code == 200
    qual_cands = res_qual.json()["candidates"]
    assert qual_cands[0]["sighting_id"] == str(s_mid.id)
    assert qual_cands[0]["rank"] == 2  # preserves composite rank #2

    # 4. Custom weights emphasizing quality -> s_mid becomes rank #1
    res_wqual = client.get(
        f"/api/v1/ranking/case/{case_uuid}?w_similarity=0&w_quality=1&w_recency=0"
    )
    assert res_wqual.status_code == 200
    wqual_cands = res_wqual.json()["candidates"]
    assert wqual_cands[0]["sighting_id"] == str(s_mid.id)
    assert wqual_cands[0]["rank"] == 1
    assert wqual_cands[0]["composite_score"] == pytest.approx(96.0, abs=0.01)

    # 5. Case number lookup works
    res_by_num = client.get("/api/v1/ranking/case/MP-2026-0891")
    assert res_by_num.status_code == 200
    assert res_by_num.json()["case_id"] == str(case_uuid)


def test_ranking_endpoint_empty_sightings():
    case_uuid = uuid.uuid4()
    person = MagicMock(spec=MissingPerson)
    person.id = case_uuid
    person.case_number = "MP-2026-0000"
    person.full_name = "Empty Case"

    mock_db.get.return_value = person
    mock_res = MagicMock()
    mock_res.scalars.return_value.all.return_value = []
    mock_db.execute.return_value = mock_res

    res = client.get(f"/api/v1/ranking/case/{case_uuid}")
    assert res.status_code == 200
    data = res.json()
    assert data["total_candidates"] == 0
    assert data["candidates"] == []
