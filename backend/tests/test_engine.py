"""Comprehensive unit & integration tests for Fog Mode domain engine and telemetry."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import URLError

import pytest

from backend.src.engine import (
    EvaluationResult,
    FallbackRoute,
    NotificationReason,
    RiskState,
    TelemetryConfidence,
    TransferProfile,
    TripEvaluationInput,
    calculate_staleness,
    calculate_transfer_buffer,
    classify_risk,
    evaluate_connection,
    evaluate_notification_transition,
    select_reachable_fallbacks,
)
from backend.src.telemetry import (
    LiveTelemetryProvider,
    ReplayTelemetryProvider,
    get_telemetry_provider,
)

UTC = timezone.utc
DATA_DIR = Path(__file__).resolve().parent.parent / "data"


def _dt(hour: int, minute: int, day: int = 18) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=UTC)


def _load_seed_fallbacks() -> list[FallbackRoute]:
    with (DATA_DIR / "fallback_routes.json").open("r", encoding="utf-8") as fh:
        return [FallbackRoute.from_dict(item) for item in json.load(fh)]


# ---------------------------------------------------------------------------
# 1. Dynamic Transfer Buffer
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("profile", "expected_modifier"),
    [
        ("solo_light", 10.0),
        ("family_luggage", 25.0),
        ("elderly_wheelchair", 35.0),
        ("inter_station_cab", 50.0),
        (TransferProfile.ELDERLY_WHEELCHAIR, 35.0),
    ],
)
def test_transfer_buffer_profiles(profile, expected_modifier):
    total, modifier = calculate_transfer_buffer(profile, base_transfer_mins=10.0)
    assert modifier == expected_modifier
    assert total == 10.0 + expected_modifier


def test_transfer_buffer_invalid_inputs():
    with pytest.raises(ValueError, match="Unknown transfer_profile"):
        calculate_transfer_buffer("sprint_runner")
    with pytest.raises(ValueError, match="cannot be negative"):
        calculate_transfer_buffer("solo_light", base_transfer_mins=-5)


# ---------------------------------------------------------------------------
# 2. Staleness Penalty & Telemetry Confidence
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("age_mins", "expected_penalty", "expected_confidence"),
    [
        (0, 0.0, TelemetryConfidence.HIGH),
        (10, 0.0, TelemetryConfidence.HIGH),
        (15, 0.0, TelemetryConfidence.HIGH),
        (25, 7.5, TelemetryConfidence.DEGRADED),
        (45, 22.5, TelemetryConfidence.DEGRADED),
        (55, 30.0, TelemetryConfidence.STALE),
        (75, 45.0, TelemetryConfidence.STALE),
        (180, 45.0, TelemetryConfidence.STALE),  # capped at 45 mins
    ],
)
def test_staleness_penalty_and_confidence(
    age_mins, expected_penalty, expected_confidence
):
    now = _dt(8, 0)
    last_ping = now - timedelta(minutes=age_mins)
    computed_age, penalty, confidence = calculate_staleness(last_ping, now)
    assert computed_age == pytest.approx(age_mins)
    assert penalty == pytest.approx(expected_penalty)
    assert confidence == expected_confidence


def test_staleness_handles_future_clock_skew():
    now = _dt(8, 0)
    future_ping = now + timedelta(minutes=3)
    age, penalty, confidence = calculate_staleness(future_ping, now)
    assert age == 0.0
    assert penalty == 0.0
    assert confidence == TelemetryConfidence.HIGH


# ---------------------------------------------------------------------------
# 3. Connection Margin & Risk State Classification
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("margin", "expected_state"),
    [
        (35.0, RiskState.SAFE),
        (20.0, RiskState.SAFE),
        (19.99, RiskState.AT_RISK),
        (0.0, RiskState.AT_RISK),
        (-0.01, RiskState.MISSED),
        (-40.0, RiskState.MISSED),
    ],
)
def test_classify_risk_boundaries(margin, expected_state):
    assert classify_risk(margin) == expected_state


def test_evaluate_connection_math_and_profile_sensitivity():
    # Leg 1 sched arrival 07:00, Leg 2 sched dep 08:30 (90 min scheduled gap)
    # Delay = 20 min, Ping age = 35 min -> staleness_penalty = (35-15)*0.75 = 15 min
    # Effective arrival = 07:35 -> 55 min before Leg 2
    now = _dt(7, 0)
    common = dict(
        leg1_scheduled_arrival=_dt(7, 0),
        leg2_scheduled_departure=_dt(8, 30),
        leg1_reported_delay_mins=20.0,
        last_ping_timestamp=now - timedelta(minutes=35),
        now=now,
        base_transfer_mins=10.0,
    )

    # solo_light: buffer = 10 + 10 = 20 -> margin = 55 - 20 = 35 -> SAFE
    solo_res = evaluate_connection(
        TripEvaluationInput(transfer_profile="solo_light", **common)
    )
    assert solo_res.effective_arrival == _dt(7, 35)
    assert solo_res.staleness_penalty_mins == pytest.approx(15.0)
    assert solo_res.telemetry_confidence == TelemetryConfidence.DEGRADED
    assert solo_res.margin_mins == pytest.approx(35.0)
    assert solo_res.risk_state == RiskState.SAFE

    # elderly_wheelchair: buffer = 10 + 35 = 45 -> margin = 55 - 45 = 10 -> AT_RISK
    wheelchair_res = evaluate_connection(
        TripEvaluationInput(transfer_profile="elderly_wheelchair", **common)
    )
    assert wheelchair_res.margin_mins == pytest.approx(10.0)
    assert wheelchair_res.risk_state == RiskState.AT_RISK

    # inter_station_cab: buffer = 10 + 50 = 60 -> margin = 55 - 60 = -5 -> MISSED
    cab_res = evaluate_connection(
        TripEvaluationInput(transfer_profile="inter_station_cab", **common)
    )
    assert cab_res.margin_mins == pytest.approx(-5.0)
    assert cab_res.risk_state == RiskState.MISSED


# ---------------------------------------------------------------------------
# 4. Stateful Debouncing / Hysteresis (Anti-Alert-Spam)
# ---------------------------------------------------------------------------


def test_notification_initial_evaluation():
    safe_dec = evaluate_notification_transition(RiskState.SAFE, 30.0, None)
    assert safe_dec.should_notify is False
    assert safe_dec.new_notified_state == RiskState.SAFE

    risk_dec = evaluate_notification_transition(RiskState.AT_RISK, 10.0, None)
    assert risk_dec.should_notify is True
    assert risk_dec.reason == NotificationReason.INITIAL_RISK
    assert risk_dec.new_notified_state == RiskState.AT_RISK


@pytest.mark.parametrize(
    ("prev", "curr", "margin"),
    [
        (RiskState.SAFE, RiskState.AT_RISK, 12.0),
        (RiskState.SAFE, RiskState.MISSED, -10.0),
        (RiskState.AT_RISK, RiskState.MISSED, -5.0),
    ],
)
def test_notification_fires_when_worsening(prev, curr, margin):
    dec = evaluate_notification_transition(curr, margin, prev)
    assert dec.should_notify is True
    assert dec.reason == NotificationReason.WORSENED
    assert dec.new_notified_state == curr


@pytest.mark.parametrize(
    ("state", "margin"),
    [
        (RiskState.SAFE, 30.0),
        (RiskState.AT_RISK, 10.0),
        (RiskState.MISSED, -15.0),
    ],
)
def test_notification_suppresses_duplicates(state, margin):
    dec = evaluate_notification_transition(state, margin, state)
    assert dec.should_notify is False
    assert dec.reason is None
    assert dec.new_notified_state == state


def test_notification_recovery_hysteresis_prevents_flapping():
    # Was AT_RISK; margin climbs to 22 min (SAFE, but inside 20..25 deadband)
    deadband = evaluate_notification_transition(
        RiskState.SAFE, 22.0, RiskState.AT_RISK
    )
    assert deadband.should_notify is False
    assert deadband.new_notified_state == RiskState.AT_RISK

    # Margin dips back to 18 min (AT_RISK): still no duplicate alert!
    dip_back = evaluate_notification_transition(
        RiskState.AT_RISK, 18.0, deadband.new_notified_state
    )
    assert dip_back.should_notify is False
    assert dip_back.new_notified_state == RiskState.AT_RISK

    # Margin climbs to 25.0 min: clears hysteresis threshold -> RECOVERED alert!
    recovered = evaluate_notification_transition(
        RiskState.SAFE, 25.0, dip_back.new_notified_state
    )
    assert recovered.should_notify is True
    assert recovered.reason == NotificationReason.RECOVERED
    assert recovered.new_notified_state == RiskState.SAFE


def test_notification_partial_recovery_missed_to_at_risk_silent():
    dec = evaluate_notification_transition(RiskState.AT_RISK, 5.0, RiskState.MISSED)
    assert dec.should_notify is False
    assert dec.new_notified_state == RiskState.MISSED


# ---------------------------------------------------------------------------
# 5. Actionable Fallback Routing
# ---------------------------------------------------------------------------


def test_select_reachable_fallbacks_filters_and_limits_to_two():
    fallbacks = _load_seed_fallbacks()

    # SAFE returns no fallbacks
    assert (
        select_reachable_fallbacks(
            RiskState.SAFE, _dt(9, 0), fallbacks, route_key="CNB#BSB"
        )
        == []
    )

    # AT_RISK / MISSED arriving + buffer at 09:30 -> skips 08:30, returns 10:15 & 11:00
    selected = select_reachable_fallbacks(
        RiskState.MISSED, _dt(9, 30), fallbacks, route_key="CNB#BSB"
    )
    assert len(selected) == 2
    assert [r.departure_time for r in selected] == ["10:15", "11:00"]
    assert selected[0].mode == "TRAIN"
    assert selected[1].mode == "BUS"


def test_select_reachable_fallbacks_supports_iso_timestamps():
    routes = [
        FallbackRoute(
            route_key="CNB#BSB",
            departure_time="2026-12-18T11:30:00+00:00",
            service_name="Late Express",
            mode="TRAIN",
            duration_mins=240,
            station_note="PF 2",
        ),
        FallbackRoute(
            route_key="CNB#BSB",
            departure_time="2026-12-18T09:45:00+00:00",
            service_name="Early Shuttle",
            mode="BUS",
            duration_mins=300,
            station_note="ISBT",
        ),
    ]
    selected = select_reachable_fallbacks(
        RiskState.AT_RISK, _dt(9, 45), routes, route_key="CNB#BSB"
    )
    assert [r.service_name for r in selected] == ["Early Shuttle", "Late Express"]


def test_cross_midnight_connection_and_fallback_rollover():
    # Leg 1 arrives 23:40 Dec 18 with 45-min delay -> effective arrival 00:25 Dec 19
    # Leg 2 departs 00:50 Dec 19; solo_light buffer = 10 + 10 = 20 min
    # earliest_reachable_departure = 00:45 Dec 19 -> margin = +5.0 min -> AT_RISK
    now = _dt(23, 35, day=18)
    overnight_fallbacks = [
        FallbackRoute("CNB#BSB", "23:50", "Late Night Express", "TRAIN", 260, "PF 1"),
        FallbackRoute("CNB#BSB", "00:50", "Midnight Mail", "TRAIN", 270, "PF 3"),
        FallbackRoute("CNB#BSB", "01:30", "UPSRTC Night Volvo", "BUS", 330, "ISBT"),
    ]
    res = evaluate_connection(
        TripEvaluationInput(
            leg1_scheduled_arrival=_dt(23, 40, day=18),
            leg2_scheduled_departure=_dt(0, 50, day=19),
            leg1_reported_delay_mins=45.0,
            last_ping_timestamp=now - timedelta(minutes=5),
            now=now,
            transfer_profile="solo_light",
            base_transfer_mins=10.0,
            route_key="CNB#BSB",
            candidate_fallbacks=overnight_fallbacks,
        )
    )
    assert res.effective_arrival == _dt(0, 25, day=19)
    assert res.earliest_reachable_departure == _dt(0, 45, day=19)
    assert res.margin_mins == pytest.approx(5.0)
    assert res.risk_state == RiskState.AT_RISK
    assert [fb.departure_time for fb in res.fallbacks] == ["00:50", "01:30"]


def test_pre_midnight_arrival_picks_post_midnight_hhmm_fallbacks():
    # Earliest reachable departure is 23:55 Dec 18; daily HH:MM fallbacks at 00:50 & 01:20
    # must roll over to Dec 19 and be selected ahead of 08:30 next morning.
    overnight_fallbacks = [
        FallbackRoute("CNB#BSB", "08:30", "Morning Vande Bharat", "TRAIN", 235, "PF 1"),
        FallbackRoute("CNB#BSB", "00:50", "Midnight Mail", "TRAIN", 270, "PF 3"),
        FallbackRoute("CNB#BSB", "01:20", "Night Bus", "BUS", 340, "ISBT"),
    ]
    selected = select_reachable_fallbacks(
        RiskState.MISSED,
        _dt(23, 55, day=18),
        overnight_fallbacks,
        route_key="CNB#BSB",
    )
    assert [fb.departure_time for fb in selected] == ["00:50", "01:20"]


# ---------------------------------------------------------------------------
# 6. Hybrid Telemetry & End-to-End Replay Timeline
# ---------------------------------------------------------------------------


def test_replay_timeline_end_to_end_transitions():
    provider = ReplayTelemetryProvider()
    fallbacks = _load_seed_fallbacks()
    now = _dt(8, 0)

    # Scheduled gap = 85 min (07:30 -> 08:55), family_luggage buffer = 10 + 25 = 35 min
    # Available slack before risk = 50 min (SAFE >= 20, AT_RISK 0..20, MISSED < 0)
    last_notified: RiskState | None = None
    results: list[EvaluationResult] = []

    for step in range(provider.step_count):
        snap = provider.get_train_status("12302", now=now, replay_step=step)
        res = evaluate_connection(
            TripEvaluationInput(
                leg1_scheduled_arrival=_dt(7, 30),
                leg2_scheduled_departure=_dt(8, 55),
                leg1_reported_delay_mins=snap.reported_delay_mins,
                last_ping_timestamp=snap.last_ping_timestamp,
                now=now,
                transfer_profile="family_luggage",
                base_transfer_mins=10.0,
                last_notified_state=last_notified,
                route_key="CNB#BSB",
                candidate_fallbacks=fallbacks,
            )
        )
        last_notified = res.notification.new_notified_state
        results.append(res)

    # Step 0 (NORMAL): delay 5, age 3 (pen 0) -> margin = 45 -> SAFE, no alert
    assert results[0].risk_state == RiskState.SAFE
    assert results[0].notification.should_notify is False
    assert results[0].fallbacks == []

    # Step 1 (FOG_SPIKE): delay 32, age 10 (pen 0) -> margin = 18 -> AT_RISK, WORSENED alert + 2 fallbacks
    assert results[1].risk_state == RiskState.AT_RISK
    assert results[1].notification.should_notify is True
    assert results[1].notification.reason == NotificationReason.WORSENED
    assert len(results[1].fallbacks) == 2

    # Step 2 (TELEMETRY_DROPOUT): delay 38, age 48 (pen 24.75) -> margin = -12.75 -> MISSED, STALE, WORSENED alert
    assert results[2].risk_state == RiskState.MISSED
    assert results[2].telemetry_confidence == TelemetryConfidence.STALE
    assert results[2].notification.should_notify is True
    assert results[2].notification.reason == NotificationReason.WORSENED
    assert len(results[2].fallbacks) == 2

    # Step 3 (MISSED_CONNECTION): still MISSED -> duplicate alert suppressed!
    assert results[3].risk_state == RiskState.MISSED
    assert results[3].notification.should_notify is False

    # Step 4 (RECOVERED): delay 8, age 4 (pen 0) -> margin = 42 (>= 25) -> SAFE, RECOVERED alert
    assert results[4].risk_state == RiskState.SAFE
    assert results[4].notification.should_notify is True
    assert results[4].notification.reason == NotificationReason.RECOVERED
    assert results[4].fallbacks == []


def test_replay_provider_named_scenario_jump():
    provider = ReplayTelemetryProvider()
    assert provider.resolve_next_step(0, scenario_name="TELEMETRY_DROPOUT") == 2
    snap = provider.get_train_status(
        "12302", now=_dt(8, 0), scenario_name="TELEMETRY_DROPOUT"
    )
    assert snap.scenario_name == "TELEMETRY_DROPOUT"
    assert snap.scenario_step == 2
    with pytest.raises(ValueError, match="Unknown replay scenario"):
        provider.resolve_next_step(0, scenario_name="BLIZZARD_X")


def test_live_provider_lokox_post_cache_and_replay_fallback():
    now = _dt(8, 0)
    calls: list[dict] = []

    def flaky_fetcher(method, url, headers, json_body, timeout):
        assert timeout == 4.0
        calls.append({"method": method, "url": url, "headers": headers, "body": json_body})
        if len(calls) == 1:
            return {
                "delay_mins": 14,
                "last_updated": "2026-12-18T07:55:00Z",
                "current_station": "Tundla Jn",
            }
        raise URLError("Simulated network outage")

    live = LiveTelemetryProvider(railradar_api_key="", http_fetcher=flaky_fetcher)

    # First call uses Lokox POST with exact payload and populates cache
    s1 = live.get_train_status("12302", now=now)
    assert calls[0]["method"] == "POST"
    assert calls[0]["url"] == "https://lokox.devh.in/api/v1/train/live/status"
    assert calls[0]["body"] == {
        "train_number": "12302",
        "date": "2026-12-18",
        "provider": "wimt",
    }
    assert s1.source == "LIVE_LOKOX"
    assert s1.data_source == "LIVE_API"
    assert s1.fallback_used is False
    assert s1.reported_delay_mins == 14.0
    assert s1.last_station == "Tundla Jn"

    # Second call fails -> falls back to cached live snapshot (preserving original ping time)
    s2 = live.get_train_status("12302", now=now + timedelta(minutes=30))
    assert s2.source == "LIVE_FALLBACK_CACHE"
    assert s2.data_source == "FALLBACK_CACHE"
    assert s2.fallback_used is True
    assert s2.last_ping_timestamp == s1.last_ping_timestamp

    # Cold cache failure for another train -> falls back to ReplayTelemetryProvider
    s3 = live.get_train_status("12418", now=now, replay_step=1)
    assert s3.source == "LIVE_FALLBACK_REPLAY"
    assert s3.data_source == "REPLAY_SIMULATION"
    assert s3.fallback_used is True
    assert s3.scenario_name == "FOG_SPIKE"


def test_live_provider_railradar_get_with_api_key():
    now = _dt(8, 0)
    captured = {}
    fixture_path = Path(__file__).resolve().parent / "fixtures" / "railradar_sample.json"
    sample_payload = json.loads(fixture_path.read_text(encoding="utf-8"))

    def railradar_fetcher(method, url, headers, json_body, timeout):
        captured.update(
            method=method, url=url, headers=headers, body=json_body, timeout=timeout
        )
        return sample_payload

    live = LiveTelemetryProvider(
        railradar_api_key="rr-test-key", http_fetcher=railradar_fetcher
    )
    snap = live.get_train_status("12302", now=now)
    assert captured["method"] == "GET"
    assert captured["url"] == "https://api.railradar.in/v1/trains/12302/live"
    assert captured["headers"] == {"Authorization": "Bearer rr-test-key"}
    assert captured["body"] is None
    assert snap.source == "LIVE_RAILRADAR"
    assert snap.data_source == "LIVE_API"
    assert snap.reported_delay_mins == 190.0
    assert snap.last_station == "New Delhi (NDLS)"
    assert snap.last_ping_timestamp == datetime(
        2026, 12, 17, 11, 36, 42, tzinfo=timezone(timedelta(hours=5, minutes=30))
    )


def test_live_provider_rejects_timeout_over_4s():
    with pytest.raises(ValueError, match="timeout_secs"):
        LiveTelemetryProvider(timeout_secs=5.0)


def test_telemetry_provider_factory():
    assert isinstance(get_telemetry_provider("REPLAY"), ReplayTelemetryProvider)
    assert isinstance(get_telemetry_provider("LIVE"), LiveTelemetryProvider)
    with pytest.raises(ValueError, match="Unsupported telemetry_mode"):
        get_telemetry_provider("SATELLITE")
