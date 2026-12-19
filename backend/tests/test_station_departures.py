"""Unit tests for RailRadar live station departures and pan-India backup ranking."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from backend.src.engine import FallbackRoute, RiskState, rank_backup_routes
from backend.src.handlers import (
    FogModeService,
    _station_departure_to_fallback,
    create_trip_handler,
    evaluate_all_handler,
    get_station_departures_handler,
    step_trip_handler,
)
from backend.src.notifier import AlertNotifier
from backend.src.repository import TripRepository
from backend.src.telemetry import (
    IST,
    StationDepartureCache,
    fetch_station_departures,
)
from backend.tests.test_handlers import InMemoryDynamoTable

FIXTURE_PATH = Path(__file__).resolve().parent / "fixtures" / "railradar_sbc_sample.json"


def _load_sbc_fixture() -> dict:
    return json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))


def _ist(hour: int, minute: int, day: int = 17) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=IST)


def test_fetch_station_departures_filters_terminating_and_departed_trains():
    payload = _load_sbc_fixture()
    captured = {}

    def fetcher(method, url, headers, json_body, timeout):
        captured.update(method=method, url=url, headers=headers, timeout=timeout)
        return payload

    cache = StationDepartureCache(ttl_secs=900)
    departures = fetch_station_departures(
        "sbc",
        now=_ist(22, 35),
        railradar_api_key="test-rr-key",
        cache=cache,
        http_fetcher=fetcher,
    )

    assert captured["method"] == "GET"
    assert captured["url"] == "https://api.railradar.in/v1/stations/SBC/live"
    assert captured["headers"] == {"Authorization": "Bearer test-rr-key"}
    assert captured["timeout"] == 4.0

    numbers = {d.train_number for d in departures}
    # Terminating trains (stop.departure is null) must be filtered out
    for terminating in ("56520", "26652", "16521", "66598", "16533"):
        assert terminating not in numbers
    # Already departed train (20688) must be filtered out
    assert "20688" not in numbers
    # Active/upcoming/not-started departing trains remain (17 total - 5 terminating - 1 departed = 11)
    assert len(departures) == 11


def test_negative_delay_and_cross_midnight_ist_parsing():
    payload = _load_sbc_fixture()
    departures = fetch_station_departures(
        "SBC",
        now=_ist(22, 35),
        railradar_api_key="test-rr-key",
        cache=StationDepartureCache(),
        http_fetcher=lambda *args: payload,
    )
    by_num = {d.train_number: d for d in departures}

    # Train 16210 has negative delayMinutes (-22) -> 23:28 IST
    t16210 = by_num["16210"]
    assert t16210.delay_minutes == -22
    assert t16210.expected_departure_time == _ist(23, 28, day=17)
    assert t16210.expected_departure_time.utcoffset() == timedelta(hours=5, minutes=30)
    assert t16210.terminus == "AII"
    assert t16210.platform == "8"

    # Train 56232 crosses midnight -> 2026-12-18T00:10:00+05:30
    t56232 = by_num["56232"]
    assert t56232.expected_departure_time == _ist(0, 10, day=18)
    assert t56232.terminus == "MYS"
    assert t56232.status == "not-started"


def test_exact_buffer_cutoff_on_train_16022():
    payload = _load_sbc_fixture()
    departures = fetch_station_departures(
        "SBC",
        now=_ist(23, 15),
        railradar_api_key="test-rr-key",
        cache=StationDepartureCache(),
        http_fetcher=lambda *args: payload,
    )
    live_routes = [_station_departure_to_fallback(d, "SBC#MAS") for d in departures]

    # Train 26652 arrives 23:20 IST + 10m solo buffer = 23:30 IST -> 16022 (23:51 IST, MAS) IS catchable
    solo_ranked = rank_backup_routes(
        risk_state=RiskState.MISSED,
        earliest_reachable_departure=_ist(23, 30, day=17),
        final_destination="MAS",
        live_departures=live_routes,
        route_key="SBC#MAS",
        exclude_train_numbers=("26652", "12658"),
        limit=2,
    )
    assert len(solo_ranked) >= 1
    first = solo_ranked[0]
    assert first.service_name.startswith("16022 ")
    assert first.source == "LIVE_DEPARTURE"
    assert first.terminus == "MAS"
    assert first.terminus_mismatch is False
    assert first.platform == "5"
    assert first.delay_minutes == 1
    assert first.status == "upcoming"

    # Train 26652 arrives 23:20 IST + 35m family buffer = 23:55 IST -> 16022 (23:51 IST) IS excluded
    family_ranked = rank_backup_routes(
        risk_state=RiskState.MISSED,
        earliest_reachable_departure=_ist(23, 55, day=17),
        final_destination="MAS",
        live_departures=live_routes,
        route_key="SBC#MAS",
        exclude_train_numbers=("26652", "12658"),
        limit=2,
    )
    assert all(not r.service_name.startswith("16022 ") for r in family_ranked)
    # Cross-midnight departures (56232 at 00:10, 66579 at 00:30) are flagged terminus_mismatch=True
    assert len(family_ranked) == 2
    assert family_ranked[0].service_name.startswith("56232 ")
    assert family_ranked[0].terminus == "MYS"
    assert family_ranked[0].terminus_mismatch is True


def test_terminus_mismatch_flagging_never_disguises_destination():
    payload = _load_sbc_fixture()
    departures = fetch_station_departures(
        "SBC",
        now=_ist(23, 55),
        railradar_api_key="test-rr-key",
        cache=StationDepartureCache(),
        http_fetcher=lambda *args: payload,
    )
    live_routes = [_station_departure_to_fallback(d, "SBC#BZA") for d in departures]

    ranked = rank_backup_routes(
        risk_state=RiskState.AT_RISK,
        earliest_reachable_departure=_ist(0, 0, day=18),
        final_destination="BZA",
        live_departures=live_routes,
        curated_fallbacks=(),
        route_key="SBC#BZA",
        limit=2,
    )
    assert len(ranked) == 2
    for item in ranked:
        assert item.source == "LIVE_DEPARTURE"
        assert item.terminus != "BZA"
        assert item.terminus_mismatch is True
        assert f"Terminates at {item.terminus}" in item.station_note


def test_ttl_cache_prevents_duplicate_http_calls():
    payload = _load_sbc_fixture()
    calls = {"count": 0}

    def counting_fetcher(*args):
        calls["count"] += 1
        return payload

    cache = StationDepartureCache(ttl_secs=900)  # 15 minutes
    t0 = _ist(22, 35)

    r1 = fetch_station_departures(
        "SBC", now=t0, railradar_api_key="k", cache=cache, http_fetcher=counting_fetcher
    )
    # 10 minutes later -> served from cache, no HTTP call
    r2 = fetch_station_departures(
        "sbc",
        now=t0 + timedelta(minutes=10),
        railradar_api_key="k",
        cache=cache,
        http_fetcher=counting_fetcher,
    )
    assert calls["count"] == 1
    assert len(r1) == len(r2) == 11

    # 16 minutes later -> cache expired, triggers fresh HTTP call
    fetch_station_departures(
        "SBC",
        now=t0 + timedelta(minutes=16),
        railradar_api_key="k",
        cache=cache,
        http_fetcher=counting_fetcher,
    )
    assert calls["count"] == 2


def test_graceful_fallback_when_key_unset_or_api_returns_false():
    curated = [
        FallbackRoute(
            route_key="CNB#BSB",
            departure_time="10:15",
            service_name="15004 Chauri Chaura Express",
            mode="TRAIN",
            duration_mins=345,
            station_note="PF 4",
        )
    ]

    # 1. Key unset -> returns [] without HTTP call
    called = {"count": 0}

    def should_not_call(*args):
        called["count"] += 1
        return {}

    assert (
        fetch_station_departures(
            "CNB",
            now=_ist(9, 0),
            railradar_api_key="",
            cache=StationDepartureCache(),
            http_fetcher=should_not_call,
        )
        == []
    )
    assert called["count"] == 0

    # 2. API returns success=false -> returns [] safely
    assert (
        fetch_station_departures(
            "CNB",
            now=_ist(9, 0),
            railradar_api_key="k",
            cache=StationDepartureCache(),
            http_fetcher=lambda *args: {"success": False, "error": "rate_limited"},
        )
        == []
    )

    # 3. Ranking gracefully falls back to curated routes
    ranked = rank_backup_routes(
        risk_state=RiskState.AT_RISK,
        earliest_reachable_departure=datetime(2026, 12, 18, 9, 30, tzinfo=timezone.utc),
        final_destination="BSB",
        live_departures=(),
        curated_fallbacks=curated,
        route_key="CNB#BSB",
        limit=2,
    )
    assert len(ranked) == 1
    assert ranked[0].source == "CURATED_FALLBACK"
    assert ranked[0].service_name == "15004 Chauri Chaura Express"


def test_eventbridge_evaluate_all_never_calls_live_station_lookup():
    trips_tbl = InMemoryDynamoTable(("trip_id",))
    fallbacks_tbl = InMemoryDynamoTable(("route_key", "departure_time"))
    repo = TripRepository(trips_table=trips_tbl, fallbacks_table=fallbacks_tbl)
    notifier = AlertNotifier(topic_arn="")

    station_calls = {"count": 0}

    def spy_station_fetcher(*args, **kwargs):
        station_calls["count"] += 1
        return []

    svc = FogModeService(
        repository=repo,
        notifier=notifier,
        station_departures_fetcher=spy_station_fetcher,
    )

    # Create a LIVE trip that starts MISSED (on-demand lookup IS allowed on LIVE create)
    create_trip_handler(
        {
            "body": json.dumps(
                {
                    "trip_id": "trip-eb-guard",
                    "leg1_train": "26652",
                    "leg2_train": "12658",
                    "leg1_scheduled_arrival": "2026-12-17T23:00:00+05:30",
                    "leg2_scheduled_departure": "2026-12-17T23:10:00+05:30",
                    "junction_code": "SBC",
                    "destination_code": "MAS",
                    "transfer_profile": "family_luggage",
                    "telemetry_mode": "LIVE",
                }
            )
        },
        service=svc,
    )
    assert station_calls["count"] == 1

    # EventBridge 5-min poll MUST NOT call live station departures
    evaluate_all_handler({"source": "aws.events"}, service=svc)
    assert station_calls["count"] == 1


def test_step_trip_in_replay_mode_never_calls_live_station_lookup():
    trips_tbl = InMemoryDynamoTable(("trip_id",))
    fallbacks_tbl = InMemoryDynamoTable(("route_key", "departure_time"))
    repo = TripRepository(trips_table=trips_tbl, fallbacks_table=fallbacks_tbl)
    notifier = AlertNotifier(topic_arn="")

    station_calls = {"count": 0}

    def spy_station_fetcher(*args, **kwargs):
        station_calls["count"] += 1
        return []

    svc = FogModeService(
        repository=repo,
        notifier=notifier,
        station_departures_fetcher=spy_station_fetcher,
    )

    create_trip_handler(
        {
            "body": json.dumps(
                {
                    "trip_id": "trip-replay-guard",
                    "leg1_train": "12302",
                    "leg2_train": "22436",
                    "leg1_scheduled_arrival": "2026-12-18T08:30:00+05:30",
                    "leg2_scheduled_departure": "2026-12-18T09:55:00+05:30",
                    "junction_code": "CNB",
                    "destination_code": "BSB",
                    "transfer_profile": "family_luggage",
                    "telemetry_mode": "REPLAY",
                }
            )
        },
        service=svc,
    )
    step_trip_handler(
        {
            "pathParameters": {"trip_id": "trip-replay-guard"},
            "body": json.dumps({"scenario": "MISSED_CONNECTION"}),
        },
        service=svc,
    )
    assert station_calls["count"] == 0


def test_get_station_departures_handler_validation_cache_and_missing_key(monkeypatch):
    # 1. Invalid station code -> 400
    svc_default = FogModeService(
        repository=TripRepository(
            trips_table=InMemoryDynamoTable(("trip_id",)),
            fallbacks_table=InMemoryDynamoTable(("route_key", "departure_time")),
        ),
        notifier=AlertNotifier(topic_arn=""),
    )
    bad_resp = get_station_departures_handler(
        {"pathParameters": {"station_code": "INVALID-CODE!"}},
        service=svc_default,
    )
    assert bad_resp["statusCode"] == 400

    # 2. Missing RAILRADAR_API_KEY -> 200 with available=False
    monkeypatch.delenv("RAILRADAR_API_KEY", raising=False)
    no_key_resp = get_station_departures_handler(
        {"pathParameters": {"station_code": "SBC"}},
        service=svc_default,
    )
    assert no_key_resp["statusCode"] == 200
    no_key_body = json.loads(no_key_resp["body"])
    assert no_key_body["available"] is False
    assert no_key_body["departures"] == []

    # 3. Valid key + TTL cache honored across repeated calls
    payload = _load_sbc_fixture()
    http_calls = {"count": 0}

    def counting_fetcher(*args):
        http_calls["count"] += 1
        return payload

    cache = StationDepartureCache(ttl_secs=900)
    svc_live = FogModeService(
        repository=TripRepository(
            trips_table=InMemoryDynamoTable(("trip_id",)),
            fallbacks_table=InMemoryDynamoTable(("route_key", "departure_time")),
        ),
        notifier=AlertNotifier(topic_arn=""),
        station_cache=cache,
        station_departures_fetcher=lambda code, **kw: fetch_station_departures(
            code,
            railradar_api_key="test-key",
            http_fetcher=counting_fetcher,
            **kw,
        ),
    )

    r1 = get_station_departures_handler(
        {"pathParameters": {"station_code": "sbc"}},
        service=svc_live,
    )
    r2 = get_station_departures_handler(
        {"pathParameters": {"station_code": "SBC"}},
        service=svc_live,
    )
    assert r1["statusCode"] == 200
    assert r2["statusCode"] == 200
    body1 = json.loads(r1["body"])
    assert body1["available"] is True
    assert body1["source"] == "LIVE_DEPARTURE"
    assert body1["count"] == 11
    assert http_calls["count"] == 1


def test_sbc_replay_uses_south_india_corridor_copy():
    svc = FogModeService(
        repository=TripRepository(
            trips_table=InMemoryDynamoTable(("trip_id",)),
            fallbacks_table=InMemoryDynamoTable(("route_key", "departure_time")),
        ),
        notifier=AlertNotifier(topic_arn=""),
    )
    resp = create_trip_handler(
        {
            "body": json.dumps(
                {
                    "trip_id": "trip-sbc-replay",
                    "leg1_train": "26652",
                    "leg2_train": "16022",
                    "leg1_scheduled_arrival": "2026-12-17T23:00:00+05:30",
                    "leg2_scheduled_departure": "2026-12-17T23:51:00+05:30",
                    "junction_code": "SBC",
                    "destination_code": "MAS",
                    "transfer_profile": "family_luggage",
                    "telemetry_mode": "REPLAY",
                }
            )
        },
        service=svc,
    )
    assert resp["statusCode"] == 201
    tel = json.loads(resp["body"])["telemetry"]
    assert "Aligarh" not in tel["last_station"]
    assert "ALJN" not in tel["last_station"]
    assert "KSR Bengaluru (SBC)" in tel["last_station"]
    assert "South India" in tel["note"]
