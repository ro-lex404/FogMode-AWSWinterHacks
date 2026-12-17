"""DynamoDB access layer for Fog Mode trips and fallback routes.

Handles explicit Python float <-> Decimal conversion so boto3 never raises
TypeError('Float types are not supported. Use Decimal types instead.').
"""

from __future__ import annotations

import json
import math
import os
from decimal import Decimal
from pathlib import Path
from typing import Any, Mapping, Optional

import boto3
from boto3.dynamodb.conditions import Attr, Key

try:
    from .engine import FallbackRoute
except ImportError:  # pragma: no cover - Lambda flat-directory import support
    from engine import FallbackRoute  # type: ignore[no-redef]

DEFAULT_TRIPS_TABLE = "FogModeTrips"
DEFAULT_FALLBACKS_TABLE = "FogModeFallbacks"
DEFAULT_FALLBACK_SEED_PATH = (
    Path(__file__).resolve().parent.parent / "data" / "fallback_routes.json"
)


def to_dynamodb_value(value: Any) -> Any:
    """Recursively convert Python floats into Decimal for DynamoDB compatibility."""
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            raise ValueError(f"DynamoDB does not support non-finite float: {value}")
        return Decimal(str(value))
    if isinstance(value, Decimal):
        return value
    if isinstance(value, Mapping):
        return {str(k): to_dynamodb_value(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_dynamodb_value(item) for item in value]
    return value


def from_dynamodb_value(value: Any) -> Any:
    """Recursively convert DynamoDB Decimals back into Python int/float."""
    if isinstance(value, Decimal):
        if value == value.to_integral_value():
            return int(value)
        return float(value)
    if isinstance(value, Mapping):
        return {k: from_dynamodb_value(v) for k, v in value.items()}
    if isinstance(value, list):
        return [from_dynamodb_value(item) for item in value]
    return value


class TripRepository:
    """Repository wrapping FogModeTrips and FogModeFallbacks DynamoDB tables."""

    def __init__(
        self,
        *,
        trips_table: Any = None,
        fallbacks_table: Any = None,
        trips_table_name: Optional[str] = None,
        fallbacks_table_name: Optional[str] = None,
        seed_fallbacks_path: Path = DEFAULT_FALLBACK_SEED_PATH,
        fallback_to_seed_json: bool = True,
    ) -> None:
        self._trips_table_name = trips_table_name or os.environ.get(
            "TRIPS_TABLE_NAME", DEFAULT_TRIPS_TABLE
        )
        self._fallbacks_table_name = fallbacks_table_name or os.environ.get(
            "FALLBACKS_TABLE_NAME", DEFAULT_FALLBACKS_TABLE
        )
        self._trips_table = trips_table
        self._fallbacks_table = fallbacks_table
        self._seed_fallbacks_path = seed_fallbacks_path
        self._fallback_to_seed_json = fallback_to_seed_json

    @property
    def trips_table(self) -> Any:
        if self._trips_table is None:
            dynamodb = boto3.resource("dynamodb")
            self._trips_table = dynamodb.Table(self._trips_table_name)
        return self._trips_table

    @property
    def fallbacks_table(self) -> Any:
        if self._fallbacks_table is None:
            dynamodb = boto3.resource("dynamodb")
            self._fallbacks_table = dynamodb.Table(self._fallbacks_table_name)
        return self._fallbacks_table

    def put_trip(self, trip_item: Mapping[str, Any]) -> dict[str, Any]:
        """Persist a trip record with safe float -> Decimal conversion."""
        encoded = to_dynamodb_value(dict(trip_item))
        self.trips_table.put_item(Item=encoded)
        return from_dynamodb_value(encoded)

    def get_trip(self, trip_id: str) -> Optional[dict[str, Any]]:
        """Fetch a single trip by trip_id."""
        resp = self.trips_table.get_item(Key={"trip_id": str(trip_id)})
        item = resp.get("Item")
        if not item:
            return None
        return from_dynamodb_value(item)

    def list_active_trips(self) -> list[dict[str, Any]]:
        """Scan only active trips (active == True) with pagination."""
        items: list[dict[str, Any]] = []
        scan_kwargs: dict[str, Any] = {
            "FilterExpression": Attr("active").eq(True),
        }
        while True:
            resp = self.trips_table.scan(**scan_kwargs)
            for raw_item in resp.get("Items", []):
                items.append(from_dynamodb_value(raw_item))
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            scan_kwargs["ExclusiveStartKey"] = last_key
        return items

    def get_fallbacks_for_route(self, route_key: str) -> list[FallbackRoute]:
        """Query curated fallback routes for JUNCTION#DEST."""
        normalized_key = route_key.strip().upper()
        resp = self.fallbacks_table.query(
            KeyConditionExpression=Key("route_key").eq(normalized_key)
        )
        raw_items = resp.get("Items", [])
        if raw_items:
            return [
                FallbackRoute.from_dict(from_dynamodb_value(item))
                for item in raw_items
            ]

        if self._fallback_to_seed_json and self._seed_fallbacks_path.exists():
            with self._seed_fallbacks_path.open("r", encoding="utf-8") as fh:
                seeded = json.load(fh)
            return [
                FallbackRoute.from_dict(item)
                for item in seeded
                if str(item.get("route_key", "")).strip().upper() == normalized_key
            ]
        return []

    def put_fallback(self, route: FallbackRoute) -> None:
        """Idempotently upsert a fallback route into FogModeFallbacks."""
        self.fallbacks_table.put_item(Item=to_dynamodb_value(route.to_dict()))
