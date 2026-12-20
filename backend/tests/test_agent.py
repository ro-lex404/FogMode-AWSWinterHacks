"""Unit tests for Phase 8A Rescue & Support Agent, cache, quota guards, and SNS polish."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock
from urllib.error import HTTPError

from backend.src.agent import build_rescue_brief
from backend.src.agent_tools import (
    estimate_indicative_fare,
    find_nearest_boarding_points,
    find_next_connections,
    search_platform_faq,
)
from backend.src.cache import InMemoryCache
from backend.src.engine import TripEvaluationInput, evaluate_connection
from backend.src.handlers import (
    CORRIDOR_REPLAY_CHECKPOINTS,
    FogModeService,
    agent_assist_handler,
    create_trip_handler,
    evaluate_all_handler,
    get_routes_between_handler,
    step_trip_handler,
)
from backend.src.notifier import AlertNotifier, format_alert_message
from backend.src.repository import TripRepository
from backend.src.telemetry import IST, fetch_trains_between
from backend.tests.test_handlers import InMemoryDynamoTable

FIXTURE_PATH = Path(__file__).resolve().parent / "fixtures" / "railradar_between_sample.json"


def _load_between_fixture() -> dict:
    return json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))


def test_find_next_connections_rundays_and_cross_midnight():
    # 2026-12-15 is a TUESDAY:
    #   - 12028 Shatabdi does NOT run on Tuesday -> skipped on Tue, runs Wed
    #   - 22681 Weekly SF runs ONLY on Wednesday
    tue_evening = datetime(2026, 12, 15, 22, 30, tzinfo=IST)
    conns = find_next_connections(
        "SBC",
        "MAS",
        tue_evening,
        allow_live=False,
        limit=5,
    )
    by_num = {c["train_number"]: c for c in conns}

    # 16022 runs daily: dep 23:50 day 1 -> arr 06:45 day 2
    t16022 = by_num["16022"]
    assert t16022["source"] == "FIXTURE_BETWEEN"
    assert t16022["departure_iso"].startswith("2026-12-15T23:50:00+05:30")
    assert t16022["arrival_iso"].startswith("2026-12-16T06:45:00+05:30")

    # 12028 Shatabdi skipped on Tue, matched on Wed morning 06:00
    t12028 = by_num["12028"]
    assert t12028["departure_iso"].startswith("2026-12-16T06:00:00+05:30")

    # 22681 Weekly SF matched only on Wednesday 23:00
    wed_morning = datetime(2026, 12, 16, 22, 0, tzinfo=IST)
    wed_conns = find_next_connections(
        "SBC",
        "MAS",
        wed_morning,
        allow_live=False,
        limit=5,
    )
    wed_nums = {c["train_number"] for c in wed_conns}
    assert "22681" in wed_nums

    # On Thursday 22:00, 22681 must jump to next Wednesday (+6 days)
    thu_evening = datetime(2026, 12, 17, 22, 0, tzinfo=IST)
    thu_conns = find_next_connections(
        "SBC",
        "MAS",
        thu_evening,
        allow_live=False,
        limit=12,
    )
    t22681_next = next(c for c in thu_conns if c["train_number"] == "22681")
    assert t22681_next["departure_iso"].startswith("2026-12-23T23:00:00+05:30")


def test_estimate_indicative_fare_is_pure_and_disclaimed():
    vb = estimate_indicative_fare(359.1, "Vande Bharat Express")
    assert vb["source"] == "ESTIMATED_DISTANCE"
    assert vb["classes_label"] == "CC / EC"
    assert vb["min_inr"] < vb["max_inr"]
    assert "indicative" in vb["disclaimer"].lower()

    sf = estimate_indicative_fare(359.0, "Superfast Express")
    assert sf["classes_label"] == "SL / 3A / 2A"

    memu = estimate_indicative_fare(70.0, "MEMU")
    assert memu["classes_label"] == "General / II"
    assert memu["max_inr"] < vb["min_inr"]


def test_find_nearest_boarding_points_twins_and_user_gps():
    # Without user GPS: SBC first + nearby Bengaluru hubs (YPR/SMVB/KJM/BNC) within 35 km
    sbc_points = find_nearest_boarding_points("SBC", live_platform="5", limit=3)
    assert sbc_points[0]["code"] == "SBC"
    assert sbc_points[0]["distance_km"] == 0.0
    assert sbc_points[0]["platform"] == "5"
    assert len(sbc_points) >= 2
    assert all(p["distance_km"] <= 35.0 for p in sbc_points[1:])

    # With user GPS near Yesvantpur (13.023, 77.550)
    gps_points = find_nearest_boarding_points(
        "SBC", user_lat=13.023, user_lng=77.550, limit=3
    )
    assert gps_points[0]["code"] == "YPR"
    assert gps_points[0]["maps_url"].startswith("https://www.google.com/maps/dir/")


def test_search_platform_faq():
    buf = search_platform_faq("how does the transfer buffer work?")
    assert buf and buf[0]["id"] == "transfer_buffers"

    stale = search_platform_faq("what is the staleness penalty for gps dropout?")
    assert stale and stale[0]["id"] == "staleness_penalty"

    fare = search_platform_faq("why is the fare only an estimate?")
    assert fare and fare[0]["id"] == "indicative_fares"


def test_synthesizer_chain_bedrock_gemini_and_429_fallback(monkeypatch):
    trip = {
        "trip_id": "secret-trip-999",
        "user_email": "private@example.com",
        "leg1_train": "26652",
        "leg2_train": "12658",
        "junction_code": "SBC",
        "destination_code": "MAS",
        "current_state": "AT_RISK",
        "last_evaluation": {
            "risk_state": "AT_RISK",
            "margin_mins": 12.0,
            "reported_delay_mins": 32.0,
            "staleness_penalty_mins": 0.0,
            "telemetry_confidence": "HIGH",
            "earliest_reachable_departure": "2026-12-17T23:35:00+05:30",
        },
    }

    # 1. Bedrock success
    monkeypatch.setenv("BEDROCK_ENABLED", "true")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    mock_bedrock = MagicMock()
    mock_bedrock.converse.return_value = {
        "output": {"message": {"content": [{"text": "Take 16022 Kaveri Express at 11:50 PM IST."}]}}
    }
    res_br = build_rescue_brief(
        trip,
        mode="REPLAY",
        user_lat=12.9716,
        user_lng=77.5946,
        bedrock_client=mock_bedrock,
    )
    assert res_br["synthesizer"] == "BEDROCK_NOVA_MICRO"
    assert "16022" in res_br["summary"]
    br_prompt = mock_bedrock.converse.call_args.kwargs["messages"][0]["content"][0]["text"]
    assert "private@example.com" not in br_prompt
    assert "secret-trip-999" not in br_prompt
    assert "12.9716" not in br_prompt

    # 2. Gemini REST success (Bedrock disabled) with PII stripped & x-goog-api-key header verified
    monkeypatch.setenv("BEDROCK_ENABLED", "false")
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    captured_gem = {}

    def fake_gemini_post(url, headers, body, timeout):
        captured_gem.update(url=url, headers=headers, body=body, timeout=timeout)
        return {
            "candidates": [
                {"content": {"parts": [{"text": "Catch 16022 Kaveri Express from SBC at 11:50 PM IST."}]}}
            ]
        }

    res_gem = build_rescue_brief(
        trip,
        mode="REPLAY",
        user_lat=12.9716,
        user_lng=77.5946,
        gemini_post_fn=fake_gemini_post,
    )
    assert res_gem["synthesizer"] == "GEMINI_FLASH_LITE"
    assert captured_gem["headers"]["x-goog-api-key"] == "test-gemini-key"
    assert "gemini-3.5-flash-lite:generateContent" in captured_gem["url"]
    gem_text = captured_gem["body"]["contents"][0]["parts"][0]["text"]
    assert "private@example.com" not in gem_text
    assert "secret-trip-999" not in gem_text
    assert "77.5946" not in gem_text

    # 3. Gemini HTTP 429 -> graceful deterministic fallback
    def failing_gemini_429(url, headers, body, timeout):
        raise HTTPError(url, 429, "Too Many Requests", hdrs=None, fp=None)

    res_fb = build_rescue_brief(
        trip,
        mode="REPLAY",
        gemini_post_fn=failing_gemini_429,
    )
    assert res_fb["synthesizer"] == "DETERMINISTIC_FALLBACK"
    assert "16022" in res_fb["summary"]


def test_between_cache_ttl_and_replay_never_calls_live():
    fixture = _load_between_fixture()
    calls = {"count": 0}

    def counting_fetcher(*args):
        calls["count"] += 1
        return fixture

    now_ts = [1000.0]
    cache = InMemoryCache(clock=lambda: now_ts[0])

    # REPLAY (allow_live=False) never calls HTTP
    fetch_trains_between(
        "SBC",
        "MAS",
        allow_live=False,
        railradar_api_key="rr-key",
        shared_cache=cache,
        http_fetcher=counting_fetcher,
    )
    assert calls["count"] == 0

    # First LIVE call populates 24h cache
    trains1, src1 = fetch_trains_between(
        "SBC",
        "MAS",
        allow_live=True,
        railradar_api_key="rr-key",
        shared_cache=cache,
        http_fetcher=counting_fetcher,
    )
    assert src1 == "RAILRADAR_BETWEEN"
    assert len(trains1) == 11
    assert calls["count"] == 1

    # 12h later -> served from cache (no HTTP call)
    now_ts[0] += 12 * 3600
    fetch_trains_between(
        "SBC",
        "MAS",
        allow_live=True,
        railradar_api_key="rr-key",
        shared_cache=cache,
        http_fetcher=counting_fetcher,
    )
    assert calls["count"] == 1

    # 25h later -> expired, triggers fresh HTTP call
    now_ts[0] += 13 * 3600
    fetch_trains_between(
        "SBC",
        "MAS",
        allow_live=True,
        railradar_api_key="rr-key",
        shared_cache=cache,
        http_fetcher=counting_fetcher,
    )
    assert calls["count"] == 2


def test_evaluate_all_respects_live_polling_flag_and_skips_replay_and_stale(monkeypatch):
    trips_tbl = InMemoryDynamoTable(("trip_id",))
    fallbacks_tbl = InMemoryDynamoTable(("route_key", "departure_time"))
    svc = FogModeService(
        repository=TripRepository(trips_table=trips_tbl, fallbacks_table=fallbacks_tbl),
        notifier=AlertNotifier(topic_arn=""),
    )

    now = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)
    # 1. REPLAY trip (must be skipped)
    svc.create_trip(
        {
            "trip_id": "t-replay",
            "leg1_train": "12302",
            "leg2_train": "22436",
            "leg1_scheduled_arrival": "2026-12-18T08:30:00Z",
            "leg2_scheduled_departure": "2026-12-18T11:00:00Z",
            "junction_code": "CNB",
            "destination_code": "BSB",
            "transfer_profile": "family_luggage",
            "telemetry_mode": "REPLAY",
        },
        now=now,
    )
    # 2. Stale LIVE trip (>6h past departure, must be skipped)
    svc.repo.put_trip(
        {
            "trip_id": "t-stale",
            "active": True,
            "telemetry_mode": "LIVE",
            "leg1_train": "12302",
            "leg2_train": "22436",
            "leg1_scheduled_arrival": (now - timedelta(hours=8)).isoformat(),
            "leg2_scheduled_departure": (now - timedelta(hours=7)).isoformat(),
            "junction_code": "CNB",
            "destination_code": "BSB",
            "transfer_profile": "family_luggage",
        }
    )

    # Disabled by default
    monkeypatch.delenv("LIVE_POLLING_ENABLED", raising=False)
    res_off = evaluate_all_handler({}, service=svc)
    assert json.loads(res_off["body"])["evaluated_count"] == 0

    # Enabled -> still skips REPLAY and stale trips
    monkeypatch.setenv("LIVE_POLLING_ENABLED", "true")
    res_on = svc.evaluate_all_active(now=now)
    assert res_on["evaluated_count"] == 0
    assert res_on["skipped_replay"] == 1
    assert res_on["skipped_stale"] == 1


def test_sns_email_formatter_clean_ist_and_no_dot_zero():
    ev = evaluate_connection(
        TripEvaluationInput(
            leg1_scheduled_arrival=datetime(2026, 12, 18, 8, 30, tzinfo=IST),
            leg2_scheduled_departure=datetime(2026, 12, 18, 9, 55, tzinfo=IST),
            leg1_reported_delay_mins=32.0,
            last_ping_timestamp=datetime(2026, 12, 18, 8, 50, tzinfo=IST),
            now=datetime(2026, 12, 18, 9, 0, tzinfo=IST),
            transfer_profile="family_luggage",
            last_notified_state="SAFE",
        )
    )
    msg = format_alert_message(
        {
            "trip_id": "trip-polish",
            "leg1_train": "12302",
            "leg2_train": "22436",
            "junction_code": "CNB",
            "destination_code": "BSB",
        },
        ev,
        agent_brief={
            "next_connections": [
                {
                    "train_number": "15004",
                    "train_name": "Chauri Chaura Express",
                    "departure_label": "10:15 AM IST",
                    "date_label": "Fri, 18 Dec",
                    "indicative_fare": {"min_inr": 350, "max_inr": 1200, "classes_label": "SL / 3A / 2A"},
                }
            ],
            "boarding_points": [
                {"name": "Kanpur Central", "code": "CNB", "platform": "4"}
            ],
        },
    )
    assert "9:02 AM IST, 18 Dec" in msg
    assert "+32 min" in msg
    assert "0 min" in msg
    assert "+18 min" in msg
    assert ".0 min" not in msg
    assert "Rescue Brief:" in msg
    assert "15004 Chauri Chaura Express" in msg


def test_agent_assist_handler_and_corridor_checkpoints():
    assert set(("CNB#BSB", "CNB#LKO", "CNB#PRYJ", "NDLS#JAT", "SBC#MAS")).issubset(
        CORRIDOR_REPLAY_CHECKPOINTS.keys()
    )
    svc = FogModeService(
        repository=TripRepository(
            trips_table=InMemoryDynamoTable(("trip_id",)),
            fallbacks_table=InMemoryDynamoTable(("route_key", "departure_time")),
        ),
        notifier=AlertNotifier(topic_arn=""),
    )
    resp = agent_assist_handler(
        {
            "body": json.dumps(
                {
                    "junction_code": "SBC",
                    "destination_code": "MAS",
                    "earliest_iso": "2026-12-17T23:30:00+05:30",
                    "question": "How does the staleness penalty work?",
                }
            )
        },
        service=svc,
    )
    assert resp["statusCode"] == 200
    body = json.loads(resp["body"])
    assert body["synthesizer"] in ("DETERMINISTIC_FALLBACK", "GEMINI_FLASH_LITE", "BEDROCK_NOVA_MICRO")
    assert body["faq_used"][0]["id"] == "staleness_penalty"
    assert len(body["boarding_points"]) >= 1


def test_no_trip_greeting_and_trip_specific_prompts_never_default_to_sbc():
    svc = FogModeService(
        repository=TripRepository(
            trips_table=InMemoryDynamoTable(("trip_id",)),
            fallbacks_table=InMemoryDynamoTable(("route_key", "departure_time")),
        ),
        notifier=AlertNotifier(topic_arn=""),
    )

    # (a) "Hi" with no active trip -> warm greeting, NOT SBC -> MAS
    hi_resp = agent_assist_handler(
        {"body": json.dumps({"question": "Hi"})},
        service=svc,
    )
    assert hi_resp["statusCode"] == 200
    hi_body = json.loads(hi_resp["body"])
    assert hi_body["trigger_state"] == "NO_TRIP"
    assert "SBC" not in hi_body["summary"]
    assert "MAS" not in hi_body["summary"]
    assert "Launch Winter Fog Demo" in hi_body["summary"]

    # (b) Trip-specific question with no active trip -> polite prompt, NOT SBC -> MAS
    ask_resp = agent_assist_handler(
        {"body": json.dumps({"question": "What's my cheapest next train?"})},
        service=svc,
    )
    assert ask_resp["statusCode"] == 200
    ask_body = json.loads(ask_resp["body"])
    assert ask_body["trigger_state"] == "NO_TRIP"
    assert "SBC" not in ask_body["summary"]
    assert "MAS" not in ask_body["summary"]
    assert "no trip is active" in ask_body["summary"].lower()

    # (c) Double Decker Express fare class uses CC
    dd = estimate_indicative_fare(359.0, "Double Decker Express")
    assert dd["classes_label"] == "CC"
    assert dd["source"] == "ESTIMATED_DISTANCE"


def test_get_routes_between_direct_and_empty_with_nearest_hubs():
    svc = FogModeService(
        repository=TripRepository(
            trips_table=InMemoryDynamoTable(("trip_id",)),
            fallbacks_table=InMemoryDynamoTable(("route_key", "departure_time")),
        ),
        notifier=AlertNotifier(topic_arn=""),
    )

    # Direct corridor SBC -> MAS uses verified fixture and attaches indicative fares
    direct_resp = get_routes_between_handler(
        {
            "queryStringParameters": {
                "from": "sbc",
                "to": "mas",
                "earliest_iso": "2026-12-17T22:00:00+05:30",
            }
        },
        service=svc,
    )
    assert direct_resp["statusCode"] == 200
    direct_body = json.loads(direct_resp["body"])
    assert direct_body["from_code"] == "SBC"
    assert direct_body["to_code"] == "MAS"
    assert direct_body["source"] == "FIXTURE_BETWEEN"
    assert len(direct_body["direct_trains"]) > 0
    assert direct_body["direct_trains"][0]["fare"]["source"] == "ESTIMATED_DISTANCE"

    # Zero-direct pair PGT -> DGJ returns empty direct_trains + nearest_destination_hubs
    empty_resp = get_routes_between_handler(
        {"queryStringParameters": {"from": "PGT", "to": "DGJ"}},
        service=svc,
    )
    assert empty_resp["statusCode"] == 200
    empty_body = json.loads(empty_resp["body"])
    assert empty_body["direct_trains"] == []
    assert empty_body["source"] == "NONE"
    assert isinstance(empty_body["nearest_destination_hubs"], list)
    assert len(empty_body["nearest_destination_hubs"]) >= 1
    assert all(h["code"] != "DGJ" for h in empty_body["nearest_destination_hubs"])


def test_direct_train_lifecycle_thresholds_and_agent_excludes_self(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("BEDROCK_ENABLED", "false")
    trips_tbl = InMemoryDynamoTable(("trip_id",))
    fallbacks_tbl = InMemoryDynamoTable(("route_key", "departure_time"))
    svc = FogModeService(
        repository=TripRepository(trips_table=trips_tbl, fallbacks_table=fallbacks_tbl),
        notifier=AlertNotifier(topic_arn=""),
    )

    # Create DIRECT trip WITHOUT leg1_train or leg1_scheduled_arrival
    create_resp = create_trip_handler(
        {
            "body": json.dumps(
                {
                    "trip_id": "trip-direct-1",
                    "trip_type": "DIRECT",
                    "leg2_train": "12658",
                    "leg2_scheduled_departure": "2026-12-17T22:40:00+05:30",
                    "junction_code": "SBC",
                    "destination_code": "MAS",
                    "delay_threshold_min": 30,
                    "telemetry_mode": "REPLAY",
                }
            )
        },
        service=svc,
    )
    assert create_resp["statusCode"] == 201
    c_body = json.loads(create_resp["body"])
    assert c_body["trip"]["trip_type"] == "DIRECT"
    assert c_body["evaluation"]["risk_state"] == "SAFE"

    # Step 1 (FOG_SPIKE): delay 32m >= 30m threshold -> AT_RISK + agent brief excludes 12658
    s1 = step_trip_handler(
        {
            "pathParameters": {"trip_id": "trip-direct-1"},
            "body": json.dumps({"scenario": "FOG_SPIKE"}),
        },
        service=svc,
    )
    assert s1["statusCode"] == 200
    s1_body = json.loads(s1["body"])
    assert s1_body["evaluation"]["risk_state"] == "AT_RISK"
    brief = s1_body["trip"]["agent_brief"]
    assert brief is not None
    assert all(c["train_number"] != "12658" for c in brief["next_connections"])

    # Step 3 (MISSED_CONNECTION): delay 75 + staleness 9.75 = 84.75 (< 90 severe cutoff) -> AT_RISK
    s2 = step_trip_handler(
        {
            "pathParameters": {"trip_id": "trip-direct-1"},
            "body": json.dumps({"scenario": "MISSED_CONNECTION"}),
        },
        service=svc,
    )
    assert json.loads(s2["body"])["evaluation"]["risk_state"] == "AT_RISK"

    # Direct severe delay (>= max(90, threshold * 2)) -> MISSED + Direct Train SNS format
    from backend.src.engine import evaluate_direct_train

    ev_direct = evaluate_direct_train(
        scheduled_departure=datetime(2026, 12, 17, 22, 40, tzinfo=IST),
        reported_delay_mins=95.0,
        last_ping_timestamp=datetime(2026, 12, 17, 22, 35, tzinfo=IST),
        now=datetime(2026, 12, 17, 22, 40, tzinfo=IST),
        delay_threshold_mins=30.0,
        last_notified_state="SAFE",
    )
    assert ev_direct.risk_state.value == "MISSED"
    msg = format_alert_message(
        {
            "trip_id": "trip-direct-1",
            "trip_type": "DIRECT",
            "leg2_train": "20625",
            "junction_code": "MAS",
            "destination_code": "BRC",
        },
        ev_direct,
    )
    assert "Direct Train 20625 (MAS -> BRC)" in msg


def test_live_mode_floors_stale_earliest_dt_to_now_while_replay_preserves_it(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("BEDROCK_ENABLED", "false")

    now_ist = datetime(2026, 12, 20, 14, 50, tzinfo=IST)
    stale_trip = {
        "trip_id": "trip-stale-date",
        "leg1_train": "26652",
        "leg2_train": "12658",
        "junction_code": "SBC",
        "destination_code": "MAS",
        "current_state": "AT_RISK",
        "last_evaluation": {
            "risk_state": "AT_RISK",
            "margin_mins": 10.0,
            "reported_delay_mins": 35.0,
            "staleness_penalty_mins": 0.0,
            "telemetry_confidence": "HIGH",
            "earliest_reachable_departure": "2026-12-18T08:00:00+05:30",
        },
    }

    # LIVE mode floors stale 2026-12-18 date up to >= now_ist (2026-12-20 14:50 IST)
    live_brief = build_rescue_brief(
        stale_trip,
        mode="LIVE",
        include_live_lookup=False,
        now=now_ist,
    )
    assert len(live_brief["next_connections"]) > 0
    for conn in live_brief["next_connections"]:
        assert datetime.fromisoformat(conn["departure_iso"]) >= now_ist

    # REPLAY mode preserves the deterministic simulated 2026-12-18 timestamp
    replay_brief = build_rescue_brief(
        stale_trip,
        mode="REPLAY",
        include_live_lookup=False,
        now=now_ist,
    )
    assert len(replay_brief["next_connections"]) > 0
    first_replay_dep = datetime.fromisoformat(
        replay_brief["next_connections"][0]["departure_iso"]
    )
    assert first_replay_dep.date().isoformat() == "2026-12-18"
