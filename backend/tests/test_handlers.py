"""Offline unit tests for DynamoDB repository, SNS notifier, Lambda handlers, and seed script."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
from unittest.mock import MagicMock

import pytest

from backend.scripts.seed_fallbacks import seed_fallbacks
from backend.src.engine import FallbackRoute, RiskState
from backend.src.handlers import (
    FogModeService,
    create_trip_handler,
    evaluate_all_handler,
    get_trip_handler,
    step_trip_handler,
)
from backend.src.notifier import AlertNotifier, format_alert_message
from backend.src.repository import (
    TripRepository,
    from_dynamodb_value,
    to_dynamodb_value,
)
from backend.src.telemetry import ReplayTelemetryProvider

UTC = timezone.utc


class InMemoryDynamoTable:
    """Lightweight DynamoDB Table double enforcing strict no-float storage."""

    def __init__(self, key_fields: tuple[str, ...]) -> None:
        self.key_fields = key_fields
        self.items: dict[tuple[Any, ...], dict[str, Any]] = {}
        self.last_scan_kwargs: dict[str, Any] = {}

    @staticmethod
    def _assert_no_floats(obj: Any) -> None:
        if isinstance(obj, float):
            raise TypeError("Float types are not supported. Use Decimal types instead.")
        if isinstance(obj, dict):
            for v in obj.values():
                InMemoryDynamoTable._assert_no_floats(v)
        elif isinstance(obj, list):
            for v in obj:
                InMemoryDynamoTable._assert_no_floats(v)

    def _key(self, mapping: dict[str, Any]) -> tuple[Any, ...]:
        return tuple(mapping[k] for k in self.key_fields)

    def put_item(self, Item: dict[str, Any]) -> dict[str, Any]:
        self._assert_no_floats(Item)
        self.items[self._key(Item)] = Item
        return {"ResponseMetadata": {"HTTPStatusCode": 200}}

    def get_item(self, Key: dict[str, Any]) -> dict[str, Any]:
        item = self.items.get(self._key(Key))
        return {"Item": item} if item is not None else {}

    def scan(self, **kwargs: Any) -> dict[str, Any]:
        self.last_scan_kwargs = kwargs
        # Emulate FilterExpression=Attr("active").eq(True)
        items = [v for v in self.items.values() if v.get("active") is True]
        return {"Items": items}

    def query(self, **kwargs: Any) -> dict[str, Any]:
        # Match by route_key if present in stored items
        expr = kwargs.get("KeyConditionExpression")
        target = getattr(expr, "_values", (None, None))[1] if expr is not None else None
        matched = [
            v for v in self.items.values() if target is None or v.get("route_key") == target
        ]
        return {"Items": matched}


# ---------------------------------------------------------------------------
# 1. DynamoDB Float <-> Decimal Conversion & Repository
# ---------------------------------------------------------------------------


def test_dynamodb_float_decimal_roundtrip():
    raw = {
        "trip_id": "trip-1",
        "margin_mins": 18.25,
        "replay_step": 2,
        "active": True,
        "last_notified_at": None,
        "nested": {"penalty": 7.5, "flags": [False, 1.5, 3]},
    }
    encoded = to_dynamodb_value(raw)
    assert isinstance(encoded["margin_mins"], Decimal)
    assert isinstance(encoded["nested"]["penalty"], Decimal)
    assert encoded["active"] is True
    assert encoded["last_notified_at"] is None

    decoded = from_dynamodb_value(encoded)
    assert decoded == raw
    assert isinstance(decoded["replay_step"], int)
    assert isinstance(decoded["margin_mins"], float)


def test_dynamodb_rejects_nan_float():
    with pytest.raises(ValueError, match="non-finite"):
        to_dynamodb_value({"margin": float("nan")})


def test_repository_active_scan_and_fallback_seed_lookup():
    trips_tbl = InMemoryDynamoTable(("trip_id",))
    fallbacks_tbl = InMemoryDynamoTable(("route_key", "departure_time"))
    repo = TripRepository(trips_table=trips_tbl, fallbacks_table=fallbacks_tbl)

    repo.put_trip({"trip_id": "t-active", "active": True, "margin_mins": 12.5})
    repo.put_trip({"trip_id": "t-inactive", "active": False, "margin_mins": -5.0})

    active = repo.list_active_trips()
    assert [t["trip_id"] for t in active] == ["t-active"]
    assert "FilterExpression" in trips_tbl.last_scan_kwargs

    # Empty fallbacks table transparently falls back to backend/data/fallback_routes.json
    routes = repo.get_fallbacks_for_route("CNB#BSB")
    assert len(routes) >= 2
    assert all(isinstance(r, FallbackRoute) for r in routes)


# ---------------------------------------------------------------------------
# 2. SNS Alert Notifier (DRY_RUN + Mocked AWS SNS)
# ---------------------------------------------------------------------------


def test_notifier_dry_run_and_live_publish(monkeypatch):
    monkeypatch.delenv("SNS_TOPIC_ARN", raising=False)

    trips_tbl = InMemoryDynamoTable(("trip_id",))
    fallbacks_tbl = InMemoryDynamoTable(("route_key", "departure_time"))
    repo = TripRepository(trips_table=trips_tbl, fallbacks_table=fallbacks_tbl)
    dry_notifier = AlertNotifier()
    assert dry_notifier.dry_run is True

    svc = FogModeService(repository=repo, notifier=dry_notifier)
    fixed_now = datetime(2026, 12, 18, 8, 0, tzinfo=UTC)
    created = svc.create_trip(
        {
            "trip_id": "trip-dry",
            "user_email": "demo@example.com",
            "leg1_train": "12302",
            "leg2_train": "22436",
            "leg1_scheduled_arrival": "2026-12-18T07:30:00Z",
            "leg2_scheduled_departure": "2026-12-18T08:55:00Z",
            "junction_code": "CNB",
            "destination_code": "BSB",
            "transfer_profile": "family_luggage",
        },
        now=fixed_now,
    )
    assert created["subscription"]["dry_run"] is True

    stepped = svc.step_trip("trip-dry", {"scenario": "FOG_SPIKE"}, now=fixed_now)
    assert stepped is not None
    assert stepped["evaluation"]["risk_state"] == RiskState.AT_RISK.value
    assert stepped["alert"]["dry_run"] is True
    msg = stepped["alert"]["message"]
    assert "trip-dry" in msg
    assert "SAFE -> AT_RISK" in msg
    assert "Reported Delay:" in msg
    assert "Staleness Penalty:" in msg
    assert "Transfer Buffer:" in msg
    assert "Next Reachable Fallbacks:" in msg

    # Now test live SNS client invocation via unittest.mock
    mock_sns = MagicMock()
    mock_sns.publish.return_value = {"MessageId": "sns-msg-123"}
    mock_sns.subscribe.return_value = {"SubscriptionArn": "pending confirmation"}
    live_notifier = AlertNotifier(
        topic_arn="arn:aws:sns:ap-south-1:123456789012:FogModeAlerts",
        sns_client=mock_sns,
    )
    assert live_notifier.dry_run is False
    sub = live_notifier.subscribe_email("passenger@example.com")
    assert sub["subscribed"] is True
    mock_sns.subscribe.assert_called_once()


# ---------------------------------------------------------------------------
# 3. Lambda Handlers (POST /trips, GET /trips/{id}, POST /step, evaluate_all)
# ---------------------------------------------------------------------------


def _build_test_service():
    trips_tbl = InMemoryDynamoTable(("trip_id",))
    fallbacks_tbl = InMemoryDynamoTable(("route_key", "departure_time"))
    seed_fallbacks(table_name="FogModeFallbacks", fallbacks_table=fallbacks_tbl)

    mock_sns = MagicMock()
    mock_sns.publish.return_value = {"MessageId": "msg-001"}
    mock_sns.subscribe.return_value = {"SubscriptionArn": "arn:sub:1"}

    repo = TripRepository(trips_table=trips_tbl, fallbacks_table=fallbacks_tbl)
    notifier = AlertNotifier(
        topic_arn="arn:aws:sns:ap-south-1:123456789012:FogModeAlerts",
        sns_client=mock_sns,
    )
    svc = FogModeService(
        repository=repo,
        notifier=notifier,
        replay_provider=ReplayTelemetryProvider(),
    )
    return svc, trips_tbl, mock_sns


def test_full_api_lifecycle_and_hysteresis():
    svc, _, mock_sns = _build_test_service()

    # 1. POST /trips (valid)
    create_event = {
        "body": json.dumps(
            {
                "trip_id": "trip-fog-1",
                "user_email": "rider@example.com",
                "leg1_train": "12302",
                "leg2_train": "22436",
                "leg1_scheduled_arrival": "2026-12-18T07:30:00Z",
                "leg2_scheduled_departure": "2026-12-18T08:55:00Z",
                "junction_code": "CNB",
                "destination_code": "BSB",
                "transfer_profile": "family_luggage",
            }
        )
    }
    resp = create_trip_handler(create_event, service=svc)
    assert resp["statusCode"] == 201
    assert resp["headers"]["Access-Control-Allow-Origin"] == "*"
    body = json.loads(resp["body"])
    assert body["evaluation"]["risk_state"] == "SAFE"
    assert mock_sns.publish.call_count == 0
    assert mock_sns.subscribe.call_count == 1

    # 2. GET /trips/{trip_id}
    get_resp = get_trip_handler({"pathParameters": {"trip_id": "trip-fog-1"}}, service=svc)
    assert get_resp["statusCode"] == 200
    assert json.loads(get_resp["body"])["trip"]["trip_id"] == "trip-fog-1"

    # GET missing trip -> 404
    missing_resp = get_trip_handler({"pathParameters": {"trip_id": "nope"}}, service=svc)
    assert missing_resp["statusCode"] == 404

    # 3. POST /trips/{trip_id}/step (advance +1 -> FOG_SPIKE -> AT_RISK)
    step1 = step_trip_handler(
        {"pathParameters": {"trip_id": "trip-fog-1"}, "body": "{}"},
        service=svc,
    )
    assert step1["statusCode"] == 200
    step1_body = json.loads(step1["body"])
    assert step1_body["evaluation"]["risk_state"] == "AT_RISK"
    assert len(step1_body["evaluation"]["fallbacks"]) == 2
    assert mock_sns.publish.call_count == 1

    # 4. Jump to TELEMETRY_DROPOUT -> MISSED (STALE) -> fires 2nd SNS alert
    step2 = step_trip_handler(
        {
            "pathParameters": {"trip_id": "trip-fog-1"},
            "body": json.dumps({"scenario": "TELEMETRY_DROPOUT"}),
        },
        service=svc,
    )
    step2_body = json.loads(step2["body"])
    assert step2_body["evaluation"]["risk_state"] == "MISSED"
    assert step2_body["evaluation"]["telemetry_confidence"] == "STALE"
    assert mock_sns.publish.call_count == 2

    # 5. Jump to MISSED_CONNECTION -> still MISSED -> NO duplicate SNS alert
    step3 = step_trip_handler(
        {
            "pathParameters": {"trip_id": "trip-fog-1"},
            "body": json.dumps({"scenario": "MISSED_CONNECTION"}),
        },
        service=svc,
    )
    assert json.loads(step3["body"])["evaluation"]["risk_state"] == "MISSED"
    assert mock_sns.publish.call_count == 2

    # 6. Jump to RECOVERED -> SAFE (>= +25 min) -> fires 3rd SNS alert
    step4 = step_trip_handler(
        {
            "pathParameters": {"trip_id": "trip-fog-1"},
            "body": json.dumps({"scenario": "RECOVERED"}),
        },
        service=svc,
    )
    assert json.loads(step4["body"])["evaluation"]["risk_state"] == "SAFE"
    assert mock_sns.publish.call_count == 3


def test_create_trip_validation_error():
    svc, _, _ = _build_test_service()
    resp = create_trip_handler({"body": json.dumps({"leg1_train": "12302"})}, service=svc)
    assert resp["statusCode"] == 400
    assert "Missing required field" in json.loads(resp["body"])["error"]


def test_evaluate_all_handler_only_scans_active_trips(monkeypatch):
    from datetime import timedelta

    svc, trips_tbl, mock_sns = _build_test_service()
    monkeypatch.setenv("LIVE_POLLING_ENABLED", "true")
    future_arr = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    future_dep = (datetime.now(UTC) + timedelta(hours=2, minutes=30)).isoformat()

    # Create 1 active LIVE trip and 1 inactive LIVE trip
    for tid, is_active in (("trip-active", True), ("trip-archived", False)):
        svc.repo.put_trip(
            {
                "trip_id": tid,
                "leg1_train": "12302",
                "leg2_train": "22436",
                "leg1_scheduled_arrival": future_arr,
                "leg2_scheduled_departure": future_dep,
                "junction_code": "CNB",
                "destination_code": "BSB",
                "transfer_profile": "family_luggage",
                "telemetry_mode": "LIVE",
                "active": is_active,
                "last_notified_state": "SAFE",
            }
        )

    # EventBridge scheduled event payload
    eb_event = {"source": "aws.events", "detail-type": "Scheduled Event"}
    resp = evaluate_all_handler(eb_event, service=svc)
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["evaluated_count"] == 1
    assert [r["trip_id"] for r in body["results"]] == ["trip-active"]
    assert body["notified_count"] == 0
    assert mock_sns.publish.call_count == 0


def test_seed_fallbacks_script_idempotent_and_dry_run():
    tbl = InMemoryDynamoTable(("route_key", "departure_time"))
    count1 = seed_fallbacks(table_name="FogModeFallbacks", fallbacks_table=tbl)
    count2 = seed_fallbacks(table_name="FogModeFallbacks", fallbacks_table=tbl)
    dry_count = seed_fallbacks(table_name="FogModeFallbacks", dry_run=True)
    assert count1 == count2 == dry_count
    assert len(tbl.items) == count1
