import logging
import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from services.ai.recognition.similarity_service import calculate_cosine_similarity

logger = logging.getLogger(__name__)

# Default threshold for AdaFace models (similarity score, higher is better)
# Set to 0.40 to reliably separate true matches from false matches in validation datasets.
DEFAULT_THRESHOLD = 0.40

DEFAULT_COMPOSITE_WEIGHTS: Dict[str, float] = {
    "similarity": 0.60,
    "quality": 0.25,
    "recency": 0.15,
}


def _normalize_utc(dt: Optional[Any], fallback: Optional[datetime] = None) -> datetime:
    """Normalize a naive/aware datetime or ISO timestamp string to UTC."""
    if dt is None:
        return fallback if fallback is not None else datetime.now(timezone.utc)
    if isinstance(dt, str):
        parsed = datetime.fromisoformat(dt.replace("Z", "+00:00"))
        dt = parsed
    if not isinstance(dt, datetime):
        raise ValueError(f"Expected datetime or ISO string, got {type(dt).__name__}")
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_weights(weights: Optional[Dict[str, float]] = None) -> Tuple[float, float, float]:
    """
    Validate and normalize composite scoring weights so w1 + w2 + w3 == 1.0.
    Raises ValueError if any weight is negative/non-finite or total sum <= 0.
    """
    if weights is None:
        return (
            DEFAULT_COMPOSITE_WEIGHTS["similarity"],
            DEFAULT_COMPOSITE_WEIGHTS["quality"],
            DEFAULT_COMPOSITE_WEIGHTS["recency"],
        )

    w_sim = float(weights.get("similarity", 0.0))
    w_qual = float(weights.get("quality", 0.0))
    w_rec = float(weights.get("recency", 0.0))

    for name, val in (("similarity", w_sim), ("quality", w_qual), ("recency", w_rec)):
        if not math.isfinite(val) or val < 0.0:
            raise ValueError(f"Weight '{name}' must be a finite non-negative number, got {val}.")

    total = w_sim + w_qual + w_rec
    if total <= 0.0:
        raise ValueError("Sum of composite scoring weights must be greater than zero.")

    return (w_sim / total, w_qual / total, w_rec / total)


def compute_composite_scores(
    candidates: List[Dict[str, Any]],
    weights: Optional[Dict[str, float]] = None,
    half_life_hours: float = 24.0,
    now: Optional[datetime] = None,
) -> List[Dict[str, Any]]:
    """
    Compute vectorized composite match scores using NumPy:
        composite_score = (w1 * similarity_norm + w2 * quality_norm + w3 * recency_norm) * 100.0

    - similarity is normalized to [0.0, 1.0] (values > 1.0 are divided by 100.0).
    - quality is normalized to [0.0, 1.0] (supports both [0, 1] and [0, 100+] scales).
    - recency uses exponential decay exp(-age_hours / half_life_hours) clipped to [0.0, 1.0].
    - Returns candidates sorted descending by (composite_score, similarity_norm, recency_norm)
      with 1-based rank and full metric breakdown.
    """
    if not math.isfinite(half_life_hours) or half_life_hours <= 0.0:
        raise ValueError("half_life_hours must be a finite positive number.")

    w1, w2, w3 = normalize_weights(weights)

    if not candidates:
        return []

    now_utc = _normalize_utc(now)

    raw_sims: List[float] = []
    raw_quals: List[float] = []
    age_hours_list: List[float] = []

    for cand in candidates:
        sim_val = cand.get("similarity")
        if sim_val is None:
            sim_val = cand.get("similarity_score", 0.0)
        raw_sims.append(float(sim_val if sim_val is not None else 0.0))

        qual_val = cand.get("quality")
        if qual_val is None:
            qual_val = cand.get("quality_score", 0.0)
        raw_quals.append(float(qual_val if qual_val is not None else 0.0))

        if cand.get("age_hours") is not None:
            age_hrs = max(0.0, float(cand["age_hours"]))
        else:
            ts_val = cand.get("timestamp")
            if ts_val is None:
                ts_val = cand.get("detected_at")
            if ts_val is None:
                ts_val = cand.get("created_at")
            if ts_val is not None:
                ts_utc = _normalize_utc(ts_val, fallback=now_utc)
                age_hrs = max(0.0, (now_utc - ts_utc).total_seconds() / 3600.0)
            else:
                age_hrs = 0.0
        age_hours_list.append(age_hrs)

    sim_arr = np.nan_to_num(np.asarray(raw_sims, dtype=np.float64), nan=0.0, posinf=100.0, neginf=0.0)
    sim_norm = np.clip(np.where(sim_arr > 1.0, sim_arr / 100.0, sim_arr), 0.0, 1.0)

    qual_arr = np.nan_to_num(np.asarray(raw_quals, dtype=np.float64), nan=0.0, posinf=100.0, neginf=0.0)
    qual_norm = np.clip(np.where(qual_arr > 1.0, qual_arr / 100.0, qual_arr), 0.0, 1.0)

    age_arr = np.maximum(
        np.nan_to_num(np.asarray(age_hours_list, dtype=np.float64), nan=0.0, posinf=1e6, neginf=0.0),
        0.0,
    )
    rec_norm = np.clip(np.exp(-age_arr / float(half_life_hours)), 0.0, 1.0)

    sim_contrib_vec = w1 * sim_norm * 100.0
    qual_contrib_vec = w2 * qual_norm * 100.0
    rec_contrib_vec = w3 * rec_norm * 100.0
    composite_vec = sim_contrib_vec + qual_contrib_vec + rec_contrib_vec

    scored: List[Dict[str, Any]] = []
    for idx, cand in enumerate(candidates):
        item = dict(cand)
        s_norm = float(sim_norm[idx])
        q_norm = float(qual_norm[idx])
        r_norm = float(rec_norm[idx])
        a_hrs = float(age_arr[idx])
        comp_score = round(float(composite_vec[idx]), 2)

        item["similarity_norm"] = round(s_norm, 4)
        item["quality_norm"] = round(q_norm, 4)
        item["recency_norm"] = round(r_norm, 4)
        item["age_hours"] = round(a_hrs, 2)
        item["composite_score"] = comp_score
        item["breakdown"] = {
            "similarity": {
                "raw": round(float(sim_arr[idx]), 4),
                "normalized": round(s_norm, 4),
                "weight": round(w1, 4),
                "weighted_contribution": round(float(sim_contrib_vec[idx]), 2),
            },
            "quality": {
                "raw": round(float(qual_arr[idx]), 4),
                "normalized": round(q_norm, 4),
                "weight": round(w2, 4),
                "weighted_contribution": round(float(qual_contrib_vec[idx]), 2),
            },
            "recency": {
                "raw": round(a_hrs, 2),
                "normalized": round(r_norm, 4),
                "weight": round(w3, 4),
                "weighted_contribution": round(float(rec_contrib_vec[idx]), 2),
            },
        }
        scored.append(item)

    scored.sort(
        key=lambda x: (x["composite_score"], x["similarity_norm"], x["recency_norm"]),
        reverse=True,
    )

    for rank_idx, item in enumerate(scored, start=1):
        item["rank"] = rank_idx

    return scored

def rank_matches(target_embedding: List[float], database: List[Dict], top_k: int = 5) -> List[Dict]:
    """
    Ranks the database records against the target embedding.
    
    Args:
        target_embedding: The 512-dim embedding of the detected face.
        database: List of records [{"id": "uuid", "embedding": [...]}]
        top_k: Number of top matches to return.
        
    Returns:
        A list of dicts sorted by similarity descending: [{"id": "uuid", "similarity": 0.85}]
    """
    results = []
    
    for record in database:
        db_embedding = record.get("embedding")
        person_id = record.get("id")
        
        if not db_embedding or not person_id:
            continue
            
        similarity = calculate_cosine_similarity(target_embedding, db_embedding)
        logger.info(f"AdaFace Matching Diagnostics: Target vs Person {person_id} - Cosine Similarity: {similarity:.4f}")
        results.append({
            "id": person_id,
            "similarity": similarity
        })
        
    # Sort descending (highest similarity first)
    results.sort(key=lambda x: x["similarity"], reverse=True)
    return results[:top_k]

def get_best_match(target_embedding: List[float], database: List[Dict], threshold: float = DEFAULT_THRESHOLD) -> Tuple[bool, Optional[str], Optional[float]]:
    """
    Finds the absolute best match that exceeds the threshold.
    """
    ranked = rank_matches(target_embedding, database, top_k=1)
    
    if ranked and len(ranked) > 0:
        best = ranked[0]
        if best["similarity"] >= threshold:
            return True, best["id"], best["similarity"]
            
    return False, None, None
