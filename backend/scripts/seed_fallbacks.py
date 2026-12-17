"""Idempotent script to seed backend/data/fallback_routes.json into FogModeFallbacks."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Optional

import boto3

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT.parent) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT.parent))

from backend.src.engine import FallbackRoute  # noqa: E402
from backend.src.repository import (  # noqa: E402
    DEFAULT_FALLBACK_SEED_PATH,
    DEFAULT_FALLBACKS_TABLE,
    TripRepository,
)


def seed_fallbacks(
    *,
    table_name: str,
    seed_file: Path = DEFAULT_FALLBACK_SEED_PATH,
    region: Optional[str] = None,
    dry_run: bool = False,
    fallbacks_table=None,
) -> int:
    """Upsert all fallback routes from JSON into DynamoDB (idempotent)."""
    with seed_file.open("r", encoding="utf-8") as fh:
        records = json.load(fh)

    routes = [FallbackRoute.from_dict(rec) for rec in records]
    if dry_run:
        return len(routes)

    if fallbacks_table is None:
        dynamodb = boto3.resource("dynamodb", region_name=region)
        fallbacks_table = dynamodb.Table(table_name)

    repo = TripRepository(
        fallbacks_table=fallbacks_table,
        fallbacks_table_name=table_name,
    )
    for route in routes:
        repo.put_fallback(route)
    return len(routes)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Seed curated fallback routes into FogModeFallbacks DynamoDB table."
    )
    parser.add_argument(
        "--table-name",
        default=os.environ.get("FALLBACKS_TABLE_NAME", DEFAULT_FALLBACKS_TABLE),
        help="Target DynamoDB table name (default: FALLBACKS_TABLE_NAME or FogModeFallbacks)",
    )
    parser.add_argument(
        "--seed-file",
        type=Path,
        default=DEFAULT_FALLBACK_SEED_PATH,
        help="Path to fallback_routes.json",
    )
    parser.add_argument(
        "--region",
        default=os.environ.get("AWS_REGION"),
        help="AWS region override",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and count records without writing to AWS",
    )
    args = parser.parse_args()

    count = seed_fallbacks(
        table_name=args.table_name,
        seed_file=args.seed_file,
        region=args.region,
        dry_run=args.dry_run,
    )
    prefix = "[DRY RUN] Validated" if args.dry_run else "Seeded"
    print(f"{prefix} {count} fallback routes for table '{args.table_name}'.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
