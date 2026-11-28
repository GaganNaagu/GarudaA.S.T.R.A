from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from services.backend.api import deps
from services.backend.schemas.ranking import RankedCaseResponse
from services.backend.services.ranking_service import get_ranked_case_candidates

router = APIRouter()


@router.get("/case/{case_id}", response_model=RankedCaseResponse)
async def get_ranked_candidates_for_case(
    case_id: str,
    w_similarity: float = Query(0.60, ge=0.0, le=1.0, description="Weight for facial similarity component"),
    w_quality: float = Query(0.25, ge=0.0, le=1.0, description="Weight for face image quality component"),
    w_recency: float = Query(0.15, ge=0.0, le=1.0, description="Weight for temporal recency component"),
    sort_by: Literal["composite_score", "similarity", "quality", "recency"] = Query(
        "composite_score",
        description="Metric field to sort ranked candidates by",
    ),
    sort_dir: Literal["desc", "asc"] = Query(
        "desc",
        description="Sort direction ('desc' or 'asc')",
    ),
    status_filter: Optional[Literal["Unreviewed", "Confirmed", "Rejected"]] = Query(
        None,
        description="Optional filter by sighting verification status",
    ),
    db: AsyncSession = Depends(deps.get_db),
) -> RankedCaseResponse:
    """
    Retrieve composite-ranked candidate sightings for a Missing Person case.
    Accepts UUID or case_number string.
    """
    if (w_similarity + w_quality + w_recency) <= 0.0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Sum of weights (w_similarity + w_quality + w_recency) must be greater than zero.",
        )

    return await get_ranked_case_candidates(
        db=db,
        case_id=case_id,
        w_similarity=w_similarity,
        w_quality=w_quality,
        w_recency=w_recency,
        sort_by=sort_by,
        sort_dir=sort_dir,
        status_filter=status_filter,
    )
