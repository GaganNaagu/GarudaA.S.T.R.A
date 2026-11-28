from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import joinedload
import json
import uuid
from typing import Dict, List, Literal, Optional
from datetime import datetime, timezone

from services.backend.api import deps
from database.models.auth import User
from database.models.ai_events import Alert, DetectionEvent
from database.models.infrastructure import CameraFeed
from database.models.system import ActivityLog, SightingEvidence
from services.backend.schemas.alert import (
    AlertBatchActionRequest,
    AlertBatchActionResponse,
    AlertRead,
    AlertStatusUpdate,
)
from services.backend.services.alert_triage_service import enrich_alert_triage
from services.backend.services.dispatch_service import dispatch_service
from database.models.registry import MissingPerson
from database.models.operations import Assignment
from database.models.personnel import Officer
from services.backend.core.websocket_manager import manager

router = APIRouter()

@router.get("/stats")
async def get_stats(
    db: AsyncSession = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """Return aggregated statistics for the dashboard."""
    from sqlalchemy import func as sa_func

    # Alert counts
    alert_result = await db.execute(select(sa_func.count(Alert.id)))
    total_alerts = alert_result.scalar() or 0

    pending_result = await db.execute(
        select(sa_func.count(Alert.id)).where(Alert.status.in_(["pending", "Pending"]))
    )
    pending_alerts = pending_result.scalar() or 0

    verified_result = await db.execute(
        select(sa_func.count(Alert.id)).where(Alert.status == "Verified")
    )
    verified_alerts = verified_result.scalar() or 0

    rejected_result = await db.execute(
        select(sa_func.count(Alert.id)).where(Alert.status == "Rejected False Positive")
    )
    rejected_alerts = rejected_result.scalar() or 0

    # Missing persons counts
    persons_result = await db.execute(select(sa_func.count(MissingPerson.id)))
    total_persons = persons_result.scalar() or 0

    found_result = await db.execute(
        select(sa_func.count(MissingPerson.id)).where(MissingPerson.status == "Found")
    )
    found_persons = found_result.scalar() or 0

    # Detection events count
    events_result = await db.execute(select(sa_func.count(DetectionEvent.id)))
    total_events = events_result.scalar() or 0

    return {
        "total_alerts": total_alerts,
        "pending_alerts": pending_alerts,
        "verified_alerts": verified_alerts,
        "rejected_alerts": rejected_alerts,
        "total_missing_persons": total_persons,
        "found_persons": found_persons,
        "total_detection_events": total_events,
    }

async def _enrich_alerts_list(
    db: AsyncSession,
    alerts: List[Alert],
) -> List[AlertRead]:
    """Attach computed triage fields (priority_tier, camera_name, composite_score) to AlertRead items."""
    if not alerts:
        return []

    det_ids = [a.detection_event_id for a in alerts if getattr(a, "detection_event_id", None) is not None]
    cam_ids = [
        a.detection_event.camera_id
        for a in alerts
        if getattr(a, "detection_event", None) is not None and getattr(a.detection_event, "camera_id", None) is not None
    ]

    sighting_map: Dict[uuid.UUID, SightingEvidence] = {}
    if det_ids:
        try:
            s_res = await db.execute(
                select(SightingEvidence).where(SightingEvidence.detection_event_id.in_(det_ids))
            )
            for s in s_res.scalars().all():
                if s.detection_event_id is not None and s.detection_event_id not in sighting_map:
                    sighting_map[s.detection_event_id] = s
        except Exception:
            sighting_map = {}

    camera_map: Dict[uuid.UUID, CameraFeed] = {}
    if cam_ids:
        try:
            c_res = await db.execute(select(CameraFeed).where(CameraFeed.id.in_(cam_ids)))
            for c in c_res.scalars().all():
                camera_map[c.id] = c
        except Exception:
            camera_map = {}

    enriched: List[AlertRead] = []
    for alert in alerts:
        item = AlertRead.model_validate(alert)
        triage = enrich_alert_triage(alert, sighting_map, camera_map)
        item = item.model_copy(update=triage)
        enriched.append(item)
    return enriched


@router.get("/", response_model=List[AlertRead])
async def read_alerts(
    db: AsyncSession = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
    skip: int = 0,
    limit: int = 100,
    priority: Optional[Literal["High", "Medium", "Low"]] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    camera_id: Optional[uuid.UUID] = Query(None),
    missing_person_id: Optional[uuid.UUID] = Query(None),
    date_from: Optional[datetime] = Query(None),
    date_to: Optional[datetime] = Query(None),
) -> List[AlertRead]:
    """Retrieve all alerts with detection event, person details, and computed priority triage."""
    from sqlalchemy import case, desc
    
    query = select(Alert).options(
        joinedload(Alert.detection_event),
        joinedload(Alert.missing_person),
        joinedload(Alert.assignments).joinedload(Assignment.officer).joinedload(Officer.user)
    )
    
    if current_user.role.name in ["officer", "patrol"]:
        # Only show Verified alerts to patrol officers on their mobile app
        query = query.where(Alert.status == "Verified").order_by(Alert.created_at.desc())
    else:
        # Sort criteria for admin/dispatcher dashboard:
        # 1. "Pending" / "pending" status first
        # 2. Missing Person Priority (Critical -> High -> Normal -> Low)
        # 3. Confidence score of matched cropface descending
        # 4. Creation date descending
        status_order = case(
            (Alert.status.in_(["Pending", "pending"]), 0),
            else_=1
        )
        priority_order = case(
            (MissingPerson.priority.in_(["Critical", "critical"]), 0),
            (MissingPerson.priority.in_(["High", "high"]), 1),
            (MissingPerson.priority.in_(["Normal", "normal"]), 2),
            (MissingPerson.priority.in_(["Low", "low"]), 3),
            else_=4
        )
        
        query = (
            query.outerjoin(DetectionEvent, Alert.detection_event_id == DetectionEvent.id)
            .outerjoin(MissingPerson, Alert.missing_person_id == MissingPerson.id)
        )
        if status_filter:
            if status_filter.lower() == "pending":
                query = query.where(Alert.status.in_(["Pending", "pending"]))
            elif status_filter.lower() in {"rejected", "rejected false positive"}:
                query = query.where(Alert.status.in_(["Rejected False Positive", "Rejected", "FALSE ALARM"]))
            else:
                query = query.where(Alert.status == status_filter)
        if camera_id is not None:
            query = query.where(DetectionEvent.camera_id == camera_id)
        if missing_person_id is not None:
            query = query.where(Alert.missing_person_id == missing_person_id)
        if date_from is not None:
            query = query.where(Alert.created_at >= date_from)
        if date_to is not None:
            query = query.where(Alert.created_at <= date_to)

        query = query.order_by(
            status_order,
            priority_order,
            desc(DetectionEvent.confidence_score),
            desc(Alert.created_at)
        )
        
    result = await db.execute(
        query.offset(skip).limit(limit)
    )
    alerts = result.unique().scalars().all()
    enriched = await _enrich_alerts_list(db, alerts)
    if priority is not None:
        enriched = [item for item in enriched if item.priority_tier == priority]
    return enriched


@router.post("/batch", response_model=AlertBatchActionResponse)
async def batch_alert_action(
    payload: AlertBatchActionRequest,
    db: AsyncSession = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
) -> AlertBatchActionResponse:
    """Execute batch triage action (acknowledge, verify, dismiss, assign) across multiple alerts."""
    if current_user.role.name not in ["admin", "dispatcher"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admin or dispatcher roles can perform batch alert actions.",
        )

    officer: Optional[Officer] = None
    if payload.action == "assign":
        if payload.officer_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="officer_id is required when action is 'assign'.",
            )
        officer_res = await db.execute(select(Officer).where(Officer.id == payload.officer_id))
        officer = officer_res.scalars().first()
        if not officer:
            raise HTTPException(status_code=404, detail="Target patrol officer not found.")

    result = await db.execute(
        select(Alert)
        .options(
            joinedload(Alert.detection_event),
            joinedload(Alert.missing_person),
            joinedload(Alert.assignments).joinedload(Assignment.officer).joinedload(Officer.user),
        )
        .where(Alert.id.in_(payload.alert_ids))
    )
    found_alerts = result.unique().scalars().all()
    found_map = {a.id: a for a in found_alerts}
    failed_ids = [aid for aid in payload.alert_ids if aid not in found_map]

    now_utc = datetime.now(timezone.utc)
    updated_alerts: List[Alert] = []
    for alert in found_alerts:
        if payload.action == "acknowledge":
            alert.status = "Acknowledged"
            alert.acknowledged_at = now_utc
        elif payload.action == "verify":
            alert.status = "Verified"
            alert.acknowledged_at = alert.acknowledged_at or now_utc
            await dispatch_service.assign_nearest_patrol(
                db=db,
                alert=alert,
                event_lat=12.9716,
                event_lng=77.5946,
            )
        elif payload.action == "dismiss":
            alert.status = "Rejected False Positive"
            alert.resolved_at = now_utc
        elif payload.action == "assign" and officer is not None:
            alert.status = "Verified"
            alert.acknowledged_at = alert.acknowledged_at or now_utc
            existing = next((asgn for asgn in (alert.assignments or []) if asgn.officer_id == officer.id), None)
            if not existing:
                db.add(
                    Assignment(
                        officer_id=officer.id,
                        dispatch_unit_id=officer.dispatch_unit_id,
                        alert_id=alert.id,
                        status="Assigned",
                    )
                )
        updated_alerts.append(alert)

    db.add(
        ActivityLog(
            user_id=current_user.id,
            action=f"BATCH_ALERT_{payload.action.upper()}",
            entity_type="Alert",
            entity_id=updated_alerts[0].id if updated_alerts else None,
            details=json.dumps({
                "action": payload.action,
                "updated_ids": [str(a.id) for a in updated_alerts],
                "failed_ids": [str(fid) for fid in failed_ids],
                "officer_id": str(payload.officer_id) if payload.officer_id else None,
                "notes": payload.notes,
            }),
        )
    )

    await db.commit()

    enriched = await _enrich_alerts_list(db, updated_alerts)
    try:
        await manager.broadcast_global_alert({
            "event": "alerts_batch_updated",
            "data": {
                "action": payload.action,
                "updated_ids": [str(a.id) for a in updated_alerts],
            },
        })
    except Exception as e:
        print(f"WS Broadcast error: {e}")

    return AlertBatchActionResponse(
        updated_count=len(updated_alerts),
        failed_ids=failed_ids,
        action=payload.action,
        alerts=enriched,
    )

@router.patch("/{alert_id}/status", response_model=AlertRead)
async def update_alert_status(
    alert_id: uuid.UUID,
    status_update: AlertStatusUpdate,
    db: AsyncSession = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """
    Centralized endpoint to update alert status from any client.
    Handles dispatching if 'Verified' and auto-resolving Missing Person if 'FOUND'.
    """
    if current_user.role.name not in ["admin", "dispatcher", "officer", "patrol"]:
        raise HTTPException(status_code=403, detail="Not authorized")

    result = await db.execute(
        select(Alert)
        .options(
            joinedload(Alert.detection_event),
            joinedload(Alert.missing_person),
            joinedload(Alert.assignments).joinedload(Assignment.officer).joinedload(Officer.user)
        )
        .where(Alert.id == alert_id)
    )
    alert = result.unique().scalar_one_or_none()

    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")

    new_status = status_update.status
    alert.status = new_status
    
    # Common timestamps based on status type
    if new_status in ["Verified", "EN-ROUTE", "INVESTIGATING"]:
        alert.acknowledged_at = datetime.utcnow()
    elif new_status in ["Rejected False Positive", "FALSE ALARM", "TARGET LOST", "FOUND", "Completed"]:
        alert.resolved_at = datetime.utcnow()

    # Specialized logic for specific status transitions
    if new_status == "Verified":
        # Dispatch nearest patrol
        await dispatch_service.assign_nearest_patrol(
            db=db, 
            alert=alert, 
            event_lat=12.9716, # Placeholder coordinates, could be fetched from detection_event
            event_lng=77.5946
        )
    elif new_status in ["EN-ROUTE", "INVESTIGATING", "TARGET LOST", "FALSE ALARM", "Rejected False Positive", "FOUND"]:
        # The officer is updating the assignment
        if current_user.role.name in ["officer", "patrol"]:
            # Find the officer record for this user
            officer_result = await db.execute(
                select(Officer).where(Officer.user_id == current_user.id)
            )
            officer = officer_result.scalars().first()
            if officer:
                # Determine assignment status mapping
                assignment_status = "Accepted"
                if new_status == "INVESTIGATING": assignment_status = "Investigating"
                elif new_status == "TARGET LOST": assignment_status = "Target Lost"
                elif new_status == "FOUND": assignment_status = "Found"
                elif new_status in ["FALSE ALARM", "Rejected False Positive"]: assignment_status = "False Alarm"

                # Check if this officer is already assigned
                existing_assignment = next((a for a in alert.assignments if a.officer_id == officer.id), None)
                if existing_assignment:
                    existing_assignment.status = assignment_status
                elif new_status in ["EN-ROUTE", "INVESTIGATING", "TARGET LOST", "FOUND", "FALSE ALARM", "Rejected False Positive"]:
                    # Check if ANY assignment already exists (since it's 1 officer max)
                    if len(alert.assignments) > 0:
                        from fastapi import HTTPException
                        raise HTTPException(status_code=400, detail="Alert is already assigned to another officer.")
                    
                    # Auto-create assignment with mapped status
                    new_assignment = Assignment(
                        officer_id=officer.id,
                        dispatch_unit_id=officer.dispatch_unit_id,
                        alert_id=alert.id,
                        status=assignment_status
                    )
                    db.add(new_assignment)
    elif new_status in ["FOUND", "Completed", "completed", "Found"]:
        # Auto-resolve missing person
        if getattr(alert, "missing_person", None):
            alert.missing_person.status = "Found"
            
    await db.commit()

    # Re-fetch with all relations eagerly loaded for serialization
    result = await db.execute(
        select(Alert)
        .options(
            joinedload(Alert.detection_event),
            joinedload(Alert.missing_person),
            joinedload(Alert.assignments).joinedload(Assignment.officer).joinedload(Officer.user)
        )
        .where(Alert.id == alert_id)
    )
    updated_alert = result.unique().scalar_one()

    # Broadcast to all connected clients
    try:
        from services.backend.schemas.alert import AlertRead
        alert_data = AlertRead.model_validate(updated_alert).model_dump(mode="json")
        await manager.broadcast_global_alert({
            "event": "alert_status_updated",
            "data": alert_data
        })
    except Exception as e:
        print(f"WS Broadcast error: {e}")

    return updated_alert

