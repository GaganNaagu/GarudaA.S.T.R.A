"""
Standalone AI Composite Match Ranking CLI Inspector for Garuda A.S.T.R.A
----------------------------------------------------------------------
Tests and inspects the NumPy composite scoring formula:
    Score = w1 * Similarity + w2 * Quality + w3 * Recency
directly without requiring FastAPI, PostgreSQL, or the Next.js web dashboard.

Usage:
  python -m services.ai.test_ranking --demo
  python -m services.ai.test_ranking --demo --weights 0.6 0.25 0.15
  python -m services.ai.test_ranking --input path/to/candidates.json --weights 0.5 0.3 0.2
"""

import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List

# Ensure repo root is on sys.path when invoked directly
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from services.ai.recognition.ranking_service import compute_composite_scores


def build_demo_candidates(now: datetime) -> List[Dict[str, Any]]:
    """Build realistic synthetic candidate sightings covering edge cases."""
    return [
        {
            "id": "sight-001",
            "camera": "CAM-METRO-GATE-A",
            "similarity": 91.4,
            "quality": 88.0,
            "timestamp": now - timedelta(minutes=35),
            "status": "Unreviewed",
        },
        {
            "id": "sight-002",
            "camera": "CAM-BUS-BAY-04",
            "similarity": 0.935,
            "quality": 0.42,
            "timestamp": (now - timedelta(hours=36)).replace(tzinfo=None),  # naive UTC test
            "status": "Confirmed",
        },
        {
            "id": "sight-003",
            "camera": "CAM-MARKET-NORTH",
            "similarity": 79.0,
            "quality": 95.0,
            "timestamp": now - timedelta(hours=2),
            "status": "Unreviewed",
        },
        {
            "id": "sight-004",
            "camera": "CAM-RAILWAY-EXIT",
            "similarity": 64.5,
            "quality": 38.0,
            "age_hours": 14.5,
            "status": "Rejected",
        },
        {
            "id": "sight-005",
            "camera": "CAM-HIGHWAY-TOLL",
            "similarity": 86.2,
            "quality": 76.5,
            "timestamp": now - timedelta(hours=6),
            "status": "Unreviewed",
        },
    ]


def _format_table(scored: List[Dict[str, Any]]) -> str:
    if not scored:
        return "No candidates to rank."

    w = scored[0]["breakdown"]
    header_weights = (
        f"Normalized Weights -> "
        f"Similarity: {w['similarity']['weight']:.2f}, "
        f"Quality: {w['quality']['weight']:.2f}, "
        f"Recency: {w['recency']['weight']:.2f}"
    )
    divider = "=" * 106
    subdivider = "-" * 106
    lines = [
        divider,
        "GARUDA A.S.T.R.A — Standalone Smart Match Composite Ranking Inspector",
        header_weights,
        divider,
        f"{'Rank':<5} {'ID':<12} {'Score %':>8}  {'Sim (norm -> +pts)':>20}  {'Qual (norm -> +pts)':>21}  {'Rec (age -> +pts)':>21}  {'Camera'}",
        subdivider,
    ]
    for item in scored:
        bd = item["breakdown"]
        sim_str = f"{bd['similarity']['normalized']:.3f} -> +{bd['similarity']['weighted_contribution']:5.2f}"
        qual_str = f"{bd['quality']['normalized']:.3f} -> +{bd['quality']['weighted_contribution']:5.2f}"
        rec_str = f"{bd['recency']['raw']:5.1f}h -> +{bd['recency']['weighted_contribution']:5.2f}"
        cam = item.get("camera") or item.get("camera_name") or "-"
        lines.append(
            f"#{item['rank']:<4} {str(item.get('id', item.get('sighting_id', '-')))[:12]:<12} "
            f"{item['composite_score']:>7.2f}%  {sim_str:>20}  {qual_str:>21}  {rec_str:>21}  {cam}"
        )
    lines.append(divider)
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Standalone Garuda A.S.T.R.A Smart Match Composite Ranking CLI"
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--demo", action="store_true", help="Run with built-in synthetic demo sightings")
    mode.add_argument("--input", help="Path to JSON file containing candidate sightings list")
    parser.add_argument(
        "--weights",
        nargs=3,
        type=float,
        metavar=("W_SIM", "W_QUAL", "W_REC"),
        default=[0.60, 0.25, 0.15],
        help="Composite weights for similarity, quality, recency (default: 0.60 0.25 0.15)",
    )
    parser.add_argument(
        "--half-life",
        type=float,
        default=24.0,
        help="Recency exponential decay half-life in hours (default: 24.0)",
    )
    parser.add_argument("--json", action="store_true", help="Also emit raw JSON payload")
    args = parser.parse_args()

    now_utc = datetime.now(timezone.utc)
    if args.demo:
        candidates = build_demo_candidates(now_utc)
    else:
        in_path = Path(args.input)
        if not in_path.exists():
            print(f"ERROR: Input JSON file not found: {in_path}", file=sys.stderr)
            return 1
        raw_payload = json.loads(in_path.read_text(encoding="utf-8"))
        if isinstance(raw_payload, dict) and "candidates" in raw_payload:
            candidates = raw_payload["candidates"]
        elif isinstance(raw_payload, list):
            candidates = raw_payload
        else:
            print("ERROR: Input JSON must be a list of candidate objects or {'candidates': [...]}", file=sys.stderr)
            return 1

    weights = {
        "similarity": args.weights[0],
        "quality": args.weights[1],
        "recency": args.weights[2],
    }

    try:
        scored = compute_composite_scores(
            candidates=candidates,
            weights=weights,
            half_life_hours=args.half_life,
            now=now_utc,
        )
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    print(_format_table(scored))
    if args.json:
        print(json.dumps(scored, indent=2, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
