"""Shared TTL cache backed by DynamoDB (FogModeCache) with in-memory fallback.

Key prefixes used by Fog Mode:
  - BETWEEN#{from}#{to} -> 86400s (24h)
  - STN_LIVE#{station_code} -> 900s (15m)

Note: FARE# is intentionally omitted because /v1/trains/{n}/fare is not on the free tier.
"""

from __future__ import annotations

import json
import os
import time
from abc import ABC, abstractmethod
from typing import Any, Callable, Optional

import boto3

BETWEEN_CACHE_TTL_SECS = 86400  # 24 hours
STATION_LIVE_CACHE_TTL_SECS = 900  # 15 minutes


class CacheBackend(ABC):
    """Abstract TTL JSON cache interface."""

    @abstractmethod
    def get_json(self, key: str) -> Optional[Any]:
        """Return cached JSON value if present and not expired, else None."""

    @abstractmethod
    def put_json(self, key: str, payload: Any, ttl_seconds: int) -> None:
        """Store JSON value under `key` with TTL expiration in seconds."""


class InMemoryCache(CacheBackend):
    """Process-local TTL cache for tests and offline local development."""

    def __init__(self, clock: Optional[Callable[[], float]] = None) -> None:
        self._clock = clock or time.time
        self._store: dict[str, tuple[float, str]] = {}

    def get_json(self, key: str) -> Optional[Any]:
        entry = self._store.get(key)
        if entry is None:
            return None
        expires_at, raw_json = entry
        if self._clock() >= expires_at:
            self._store.pop(key, None)
            return None
        return json.loads(raw_json)

    def put_json(self, key: str, payload: Any, ttl_seconds: int) -> None:
        if ttl_seconds <= 0:
            self._store.pop(key, None)
            return
        expires_at = self._clock() + float(ttl_seconds)
        self._store[key] = (expires_at, json.dumps(payload, default=str))

    def clear(self) -> None:
        self._store.clear()


class DynamoCache(CacheBackend):
    """DynamoDB-backed TTL cache using `cache_key` (PK) and `expires_at` (epoch TTL)."""

    def __init__(
        self,
        *,
        table_name: Optional[str] = None,
        table: Any = None,
        clock: Optional[Callable[[], float]] = None,
    ) -> None:
        self._table_name = table_name or os.environ.get("CACHE_TABLE_NAME", "").strip()
        self._table = table
        self._clock = clock or time.time

    @property
    def table(self) -> Any:
        if self._table is None:
            dynamodb = boto3.resource("dynamodb")
            self._table = dynamodb.Table(self._table_name)
        return self._table

    def get_json(self, key: str) -> Optional[Any]:
        try:
            resp = self.table.get_item(Key={"cache_key": key})
            item = resp.get("Item")
            if not item:
                return None
            expires_at = int(item.get("expires_at", 0))
            if self._clock() >= expires_at:
                return None
            raw = item.get("payload_json")
            if not raw:
                return None
            return json.loads(str(raw))
        except Exception:
            return None

    def put_json(self, key: str, payload: Any, ttl_seconds: int) -> None:
        if ttl_seconds <= 0:
            return
        now_ts = int(self._clock())
        expires_at = now_ts + int(ttl_seconds)
        try:
            self.table.put_item(
                Item={
                    "cache_key": key,
                    "payload_json": json.dumps(payload, default=str),
                    "cached_at": now_ts,
                    "expires_at": expires_at,
                }
            )
        except Exception:
            # Caching is best-effort and must never break rescue responses.
            return


def build_default_cache() -> CacheBackend:
    """Return DynamoCache when CACHE_TABLE_NAME is configured, else InMemoryCache."""
    table_name = os.environ.get("CACHE_TABLE_NAME", "").strip()
    if table_name:
        return DynamoCache(table_name=table_name)
    return InMemoryCache()
