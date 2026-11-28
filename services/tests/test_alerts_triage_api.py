import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from services.backend.api import deps
from services.backend.api.v1.endpoints.alerts import router as alerts_router
from services.backend.services.alert_triage_service import classify_alert_priority

_alerts_test_app = FastAPI()
_alerts_test_app.include_router(alerts_router, prefix="/api/v1/alerts")

mock_db = AsyncMock()
mock_user = SimpleNamespace(
    id=uuid.uuid4(),
    full_name="Dispatcher Lead",
    email="dispatcher@astra.local",
    role=SimpleNamespace(name="dispatcher"),
)

_alerts_test_app.dependency_overrides[deps.get_db] = lambda: mock_db
_alerts_test_app.dependency_overrides[deps.get_current_user] = lambda: mock_user
client = TestClient(_alerts_test_app)


def _make_alert(
    confidence: float,
    person_priority: str = "Normal",
    status: str = "Pending",
    camera_name: str = "CAM-NORTH-01",
):
    now = datetime.now(timezone.utc)
    cam_id = uuid.uuid4()
    person_id = uuid.uuid4()
    det_id = uuid.uuid4()
    alert_id = uuid.uuid4()

    cam = SimpleNamespace(id=cam_id, name=camera_name)
    det = SimpleNamespace(
        id=det_id,
        camera_id=cam_id,
        camera_feed=cam,
        timestamp=now,
        confidence_score=confidence,
        match_type="AI_Vector_Match",
        image_path="uploads/crops/test.jpg",
    )
    person = SimpleNamespace(
        id=person_id,
        full_name="Test Subject",
        case_number="MP-2026-101",
        photo_path="uploads/ref/test.jpg",
        priority=person_priority,
    )
    return SimpleNamespace(
        id=alert_id,
        detection_event_id=det_id,
        status=status,
        severity="High",
        acknowledged_at=None,
        resolved_at=None,
        missing_person_id=person_id,
        created_at=now,
        updated_at=now,
        detection_event=det,
        missing_person=person,
        assignments=[],
    )


# ---------------------------------------------------------------------------
# Priority Classifier Unit Tests
# ---------------------------------------------------------------------------


def test_classify_alert_priority_tiers():
    assert classify_alert_priority(88.5, "Normal")[0] == "High"
    assert classify_alert_priority(0.82, "Normal")[0] == "High"
    assert classify_alert_priority(60.0, "Critical")[0] == "High"
    assert classify_alert_priority(40.0, "Low", verification_status="Confirmed")[0] == "High"

    assert classify_alert_priority(62.0, "Normal")[0] == "Medium"
    assert classify_alert_priority(30.0, "High")[0] == "Medium"

    assert classify_alert_priority(35.0, "Low")[0] == "Low"
    assert classify_alert_priority(95.0, "Critical", alert_status="Rejected False Positive")[0] == "Low"
    assert classify_alert_priority(91.0, "High", verification_status="Rejected")[0] == "Low"


# ---------------------------------------------------------------------------
# Alerts Triage & Batch API Tests
# ---------------------------------------------------------------------------


def test_get_alerts_priority_filter_and_enrichment():
    high_alert = _make_alert(85.0, "Normal", camera_name="CAM-METRO-01")
    med_alert = _make_alert(60.0, "Normal", camera_name="CAM-MARKET-02")
    low_alert = _make_alert(32.0, "Low", camera_name="CAM-EXIT-03")

    alerts_res = MagicMock()
    alerts_res.unique.return_value.scalars.return_value.all.return_value = [
        high_alert,
        med_alert,
        low_alert,
    ]
    empty_res = MagicMock()
    empty_res.scalars.return_value.all.return_value = []

    mock_db.execute.side_effect = [alerts_res, empty_res, empty_res]

    res = client.get("/api/v1/alerts/?priority=High")
    assert res.status_code == 200
    data = res.json()
    assert len(data) == 1
    assert data[0]["id"] == str(high_alert.id)
    assert data[0]["priority_tier"] == "High"
    assert data[0]["camera_name"] == "CAM-METRO-01"
    assert "High facial confidence" in data[0]["priority_reason"]


def test_batch_alert_action_rbac_forbids_officer():
    officer_user = SimpleNamespace(
        id=uuid.uuid4(),
        full_name="Patrol Officer",
        email="officer@astra.local",
        role=SimpleNamespace(name="officer"),
    )
    _alerts_test_app.dependency_overrides[deps.get_current_user] = lambda: officer_user
    try:
        res = client.post(
            "/api/v1/alerts/batch",
            json={"alert_ids": [str(uuid.uuid4())], "action": "acknowledge"},
        )
        assert res.status_code == 403
    finally:
        _alerts_test_app.dependency_overrides[deps.get_current_user] = lambda: mock_user


def test_batch_alert_action_validation_errors():
    # Empty alert_ids -> 422
    res_empty = client.post(
        "/api/v1/alerts/batch",
        json={"alert_ids": [], "action": "acknowledge"},
    )
    assert res_empty.status_code == 422

    # Missing officer_id for assign -> 422
    res_missing_officer = client.post(
        "/api/v1/alerts/batch",
        json={"alert_ids": [str(uuid.uuid4())], "action": "assign"},
    )
    assert res_missing_officer.status_code == 422


def test_batch_alert_action_acknowledge_and_dismiss():
    a1 = _make_alert(82.0, "High")
    a2 = _make_alert(55.0, "Normal")
    missing_id = uuid.uuid4()

    found_res = MagicMock()
    found_res.unique.return_value.scalars.return_value.all.return_value = [a1, a2]
    empty_res = MagicMock()
    empty_res.scalars.return_value.all.return_value = []

    mock_db.execute.side_effect = [found_res, empty_res, empty_res]
    mock_db.add = MagicMock()
    mock_db.commit = AsyncMock()

    res = client.post(
        "/api/v1/alerts/batch",
        json={
            "alert_ids": [str(a1.id), str(a2.id), str(missing_id)],
            "action": "dismiss",
            "notes": "Batch false positive cleanup",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["updated_count"] == 2
    assert body["failed_ids"] == [str(missing_id)]
    assert body["action"] == "dismiss"
    assert a1.status == "Rejected False Positive"
    assert a2.status == "Rejected False Positive"
    assert len(body["alerts"]) == 2
    assert all(item["priority_tier"] == "Low" for item in body["alerts"])
