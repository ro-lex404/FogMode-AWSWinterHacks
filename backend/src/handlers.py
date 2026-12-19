"""AWS Lambda entrypoints for Fog Mode HTTP API and EventBridge schedule."""

from __future__ import annotations

import json
import os
import re
import uuid
from dataclasses import replace
from datetime import datetime, timezone
from typing import Any, Mapping, Optional

try:
    from .engine import (
        DEFAULT_BASE_TRANSFER_MINS,
        EvaluationResult,
        FallbackRoute,
        RiskState,
        TripEvaluationInput,
        evaluate_connection,
    )
    from .notifier import AlertNotifier
    from .repository import TripRepository
    from .telemetry import (
        LiveTelemetryProvider,
        ReplayTelemetryProvider,
        StationDeparture,
        StationDepartureCache,
        TelemetrySnapshot,
        fetch_station_departures,
        get_telemetry_provider,
    )
except ImportError:  # pragma: no cover - flat Lambda import fallback
    from engine import (  # type: ignore[no-redef]
        DEFAULT_BASE_TRANSFER_MINS,
        EvaluationResult,
        FallbackRoute,
        RiskState,
        TripEvaluationInput,
        evaluate_connection,
    )
    from notifier import AlertNotifier  # type: ignore[no-redef]
    from repository import TripRepository  # type: ignore[no-redef]
    from telemetry import (  # type: ignore[no-redef]
        LiveTelemetryProvider,
        ReplayTelemetryProvider,
        StationDeparture,
        StationDepartureCache,
        TelemetrySnapshot,
        fetch_station_departures,
        get_telemetry_provider,
    )

CORS_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
}


def _response(status_code: int, body: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(body, default=str),
    }


def _parse_json_body(event: Mapping[str, Any]) -> dict[str, Any]:
    raw_body = event.get("body")
    if raw_body is None or raw_body == "":
        return {}
    if isinstance(raw_body, dict):
        return raw_body
    try:
        parsed = json.loads(raw_body)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON request body: {exc.msg}") from exc
    if not isinstance(parsed, dict):
        raise ValueError("Request body must be a JSON object")
    return parsed


def _parse_iso_dt(value: str, field_name: str) -> datetime:
    if not value or not isinstance(value, str):
        raise ValueError(f"Missing or invalid ISO-8601 datetime for '{field_name}'")
    try:
        dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"Invalid ISO-8601 datetime for '{field_name}': {value}") from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _get_path_param(event: Mapping[str, Any], name: str) -> Optional[str]:
    params = event.get("pathParameters") or {}
    if isinstance(params, Mapping) and params.get(name):
        return str(params[name])
    return None


def _station_departure_to_fallback(
    dep: StationDeparture,
    route_key: str,
) -> FallbackRoute:
    platform_note = f"Platform {dep.platform}" if dep.platform else "Platform TBA"
    delay_note = ""
    if dep.delay_minutes is not None:
        if dep.delay_minutes > 0:
            delay_note = f" · +{dep.delay_minutes}m late"
        elif dep.delay_minutes < 0:
            delay_note = f" · {abs(dep.delay_minutes)}m early"
        else:
            delay_note = " · On time"
    return FallbackRoute(
        route_key=route_key,
        departure_time=dep.expected_departure_time.isoformat(),
        service_name=f"{dep.train_number} {dep.train_name}",
        mode="TRAIN",
        duration_mins=0,
        station_note=f"{platform_note}{delay_note} · Live status: {dep.status}",
        source="LIVE_DEPARTURE",
        platform=dep.platform,
        delay_minutes=dep.delay_minutes,
        terminus=dep.terminus,
        status=dep.status,
        terminus_mismatch=False,
        train_number=dep.train_number,
    )


class FogModeService:
    """Orchestrates repository, telemetry, domain engine, and SNS notifications."""

    def __init__(
        self,
        *,
        repository: Optional[TripRepository] = None,
        notifier: Optional[AlertNotifier] = None,
        replay_provider: Optional[ReplayTelemetryProvider] = None,
        live_provider: Optional[LiveTelemetryProvider] = None,
        station_cache: Optional[StationDepartureCache] = None,
        station_departures_fetcher: Any = None,
    ) -> None:
        self.repo = repository or TripRepository()
        self.notifier = notifier or AlertNotifier()
        self.replay_provider = replay_provider or ReplayTelemetryProvider()
        self.live_provider = live_provider or LiveTelemetryProvider(
            fallback_provider=self.replay_provider
        )
        self.station_cache = station_cache or StationDepartureCache()
        self._station_departures_fetcher = (
            station_departures_fetcher or fetch_station_departures
        )

    def _evaluate_and_persist(
        self,
        trip: dict[str, Any],
        *,
        now: datetime,
        scenario_name: Optional[str] = None,
        allow_live_station_lookup: bool = False,
    ) -> tuple[dict[str, Any], EvaluationResult, TelemetrySnapshot, dict[str, Any]]:
        mode = str(trip.get("telemetry_mode", "REPLAY")).upper()
        provider = get_telemetry_provider(
            mode,
            replay_provider=self.replay_provider,
            live_provider=self.live_provider,
        )
        replay_step = int(trip.get("replay_step", 0))
        snapshot = provider.get_train_status(
            str(trip["leg1_train"]),
            now=now,
            replay_step=replay_step,
            scenario_name=scenario_name,
        )

        junction_code = str(trip["junction_code"]).strip().upper()
        destination_code = str(trip["destination_code"]).strip().upper()

        # Keep replay checkpoint copy corridor-aware so South India / non-North
        # corridors never reference North India stations like Aligarh Jn (ALJN).
        north_corridor_junctions = {"CNB", "NDLS", "PRYJ", "BSB", "LKO", "AGC"}
        if mode == "REPLAY" and junction_code not in north_corridor_junctions:
            if junction_code == "SBC":
                snapshot = replace(
                    snapshot,
                    last_station="Approaching KSR Bengaluru (SBC)",
                    note="South India fixture replay — KSR Bengaluru (SBC) corridor.",
                )
            else:
                snapshot = replace(
                    snapshot,
                    last_station=f"Approaching {junction_code}",
                    note=f"Corridor replay simulation — {junction_code} → {destination_code}.",
                )

        route_key = f"{junction_code}#{destination_code}"
        curated_fallbacks = self.repo.get_fallbacks_for_route(route_key)
        exclude_trains = (str(trip["leg1_train"]), str(trip["leg2_train"]))

        base_input_kwargs: dict[str, Any] = dict(
            leg1_scheduled_arrival=_parse_iso_dt(
                str(trip["leg1_scheduled_arrival"]), "leg1_scheduled_arrival"
            ),
            leg2_scheduled_departure=_parse_iso_dt(
                str(trip["leg2_scheduled_departure"]), "leg2_scheduled_departure"
            ),
            leg1_reported_delay_mins=snapshot.reported_delay_mins,
            last_ping_timestamp=snapshot.last_ping_timestamp,
            now=now,
            transfer_profile=str(trip["transfer_profile"]),
            base_transfer_mins=float(
                trip.get("base_transfer_mins", DEFAULT_BASE_TRANSFER_MINS)
            ),
            last_notified_state=trip.get("last_notified_state"),
            route_key=route_key,
            candidate_fallbacks=curated_fallbacks,
            exclude_train_numbers=exclude_trains,
            final_destination=destination_code,
        )
        evaluation = evaluate_connection(TripEvaluationInput(**base_input_kwargs))

        # On-demand live station lookup ONLY in LIVE mode when AT_RISK/MISSED
        # (never in REPLAY simulator ticks or 5-min EventBridge polls)
        if (
            allow_live_station_lookup
            and mode == "LIVE"
            and evaluation.risk_state in (RiskState.AT_RISK, RiskState.MISSED)
        ):
            live_deps = self._station_departures_fetcher(
                junction_code,
                now=now,
                cache=self.station_cache,
                on_demand=True,
            )
            if live_deps:
                live_routes = [
                    _station_departure_to_fallback(dep, route_key) for dep in live_deps
                ]
                evaluation = evaluate_connection(
                    TripEvaluationInput(
                        live_station_departures=live_routes,
                        **base_input_kwargs,
                    )
                )

        alert_result = self.notifier.publish_transition_alert(trip, evaluation)

        now_iso = now.isoformat()
        updated_trip = dict(trip)
        updated_trip.update(
            {
                "replay_step": (
                    snapshot.scenario_step
                    if snapshot.scenario_step is not None
                    else replay_step
                ),
                "current_state": evaluation.risk_state.value,
                "last_notified_state": evaluation.notification.new_notified_state.value,
                "margin_mins": round(evaluation.margin_mins, 2),
                "telemetry_confidence": evaluation.telemetry_confidence.value,
                "data_source": snapshot.data_source,
                "last_evaluation": evaluation.to_dict(),
                "last_telemetry": snapshot.to_dict(),
                "last_updated_at": now_iso,
            }
        )
        if evaluation.notification.should_notify:
            updated_trip["last_notified_at"] = now_iso

        persisted = self.repo.put_trip(updated_trip)
        return persisted, evaluation, snapshot, alert_result

    def create_trip(
        self,
        payload: Mapping[str, Any],
        *,
        now: Optional[datetime] = None,
    ) -> dict[str, Any]:
        required = (
            "leg1_train",
            "leg2_train",
            "leg1_scheduled_arrival",
            "leg2_scheduled_departure",
            "junction_code",
            "destination_code",
            "transfer_profile",
        )
        missing = [field for field in required if not payload.get(field)]
        if missing:
            raise ValueError(f"Missing required field(s): {', '.join(missing)}")

        ref_now = now or datetime.now(timezone.utc)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=timezone.utc)

        trip_id = str(payload.get("trip_id") or f"trip-{uuid.uuid4().hex[:8]}")
        telemetry_mode = str(payload.get("telemetry_mode", "REPLAY")).strip().upper()
        if telemetry_mode not in ("REPLAY", "LIVE"):
            raise ValueError("telemetry_mode must be 'REPLAY' or 'LIVE'")

        # Validate timestamps eagerly
        leg1_arr = _parse_iso_dt(
            str(payload["leg1_scheduled_arrival"]), "leg1_scheduled_arrival"
        )
        leg2_dep = _parse_iso_dt(
            str(payload["leg2_scheduled_departure"]), "leg2_scheduled_departure"
        )

        trip_record: dict[str, Any] = {
            "trip_id": trip_id,
            "user_email": str(payload.get("user_email", "")).strip(),
            "leg1_train": str(payload["leg1_train"]).strip(),
            "leg2_train": str(payload["leg2_train"]).strip(),
            "leg1_scheduled_arrival": leg1_arr.isoformat(),
            "leg2_scheduled_departure": leg2_dep.isoformat(),
            "junction_code": str(payload["junction_code"]).strip().upper(),
            "destination_code": str(payload["destination_code"]).strip().upper(),
            "transfer_profile": str(payload["transfer_profile"]).strip().lower(),
            "base_transfer_mins": float(
                payload.get("base_transfer_mins", DEFAULT_BASE_TRANSFER_MINS)
            ),
            "telemetry_mode": telemetry_mode,
            "replay_step": int(payload.get("replay_step", 0)),
            "active": bool(payload.get("active", True)),
            "last_notified_state": None,
            "last_notified_at": None,
            "created_at": ref_now.isoformat(),
        }

        subscription: Optional[dict[str, Any]] = None
        if trip_record["user_email"] and payload.get("subscribe_email", True):
            subscription = self.notifier.subscribe_email(trip_record["user_email"])

        persisted, evaluation, snapshot, alert_result = self._evaluate_and_persist(
            trip_record,
            now=ref_now,
            allow_live_station_lookup=True,
        )

        return {
            "trip": persisted,
            "evaluation": evaluation.to_dict(),
            "telemetry": snapshot.to_dict(),
            "data_source": snapshot.data_source,
            "alert": alert_result,
            "subscription": subscription,
        }

    def get_trip(self, trip_id: str) -> Optional[dict[str, Any]]:
        trip = self.repo.get_trip(trip_id)
        if not trip:
            return None
        last_tel = trip.get("last_telemetry") or {}
        return {
            "trip": trip,
            "evaluation": trip.get("last_evaluation"),
            "telemetry": last_tel,
            "data_source": trip.get("data_source")
            or last_tel.get("data_source", "REPLAY_SIMULATION"),
        }

    def step_trip(
        self,
        trip_id: str,
        payload: Mapping[str, Any],
        *,
        now: Optional[datetime] = None,
    ) -> Optional[dict[str, Any]]:
        trip = self.repo.get_trip(trip_id)
        if not trip:
            return None

        ref_now = now or datetime.now(timezone.utc)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=timezone.utc)

        if payload.get("telemetry_mode"):
            mode = str(payload["telemetry_mode"]).strip().upper()
            if mode not in ("REPLAY", "LIVE"):
                raise ValueError("telemetry_mode must be 'REPLAY' or 'LIVE'")
            trip["telemetry_mode"] = mode

        scenario_name = (
            str(payload["scenario"]).strip().upper()
            if payload.get("scenario")
            else None
        )

        if scenario_name:
            target_step = self.replay_provider.resolve_next_step(
                int(trip.get("replay_step", 0)), scenario_name=scenario_name
            )
        elif "step" in payload and payload["step"] is not None:
            target_step = max(
                0, min(int(payload["step"]), self.replay_provider.step_count - 1)
            )
        else:
            target_step = self.replay_provider.resolve_next_step(
                int(trip.get("replay_step", 0))
            )

        trip["replay_step"] = target_step
        persisted, evaluation, snapshot, alert_result = self._evaluate_and_persist(
            trip,
            now=ref_now,
            scenario_name=scenario_name,
            allow_live_station_lookup=True,
        )
        return {
            "trip": persisted,
            "evaluation": evaluation.to_dict(),
            "telemetry": snapshot.to_dict(),
            "data_source": snapshot.data_source,
            "alert": alert_result,
        }

    def evaluate_all_active(
        self,
        *,
        now: Optional[datetime] = None,
    ) -> dict[str, Any]:
        ref_now = now or datetime.now(timezone.utc)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=timezone.utc)

        active_trips = self.repo.list_active_trips()
        summaries: list[dict[str, Any]] = []
        notified_count = 0

        for trip in active_trips:
            persisted, evaluation, _, alert_result = self._evaluate_and_persist(
                trip,
                now=ref_now,
                allow_live_station_lookup=False,
            )
            if evaluation.notification.should_notify:
                notified_count += 1
            summaries.append(
                {
                    "trip_id": persisted["trip_id"],
                    "risk_state": evaluation.risk_state.value,
                    "margin_mins": round(evaluation.margin_mins, 2),
                    "telemetry_confidence": evaluation.telemetry_confidence.value,
                    "notified": evaluation.notification.should_notify,
                    "alert_dry_run": alert_result.get("dry_run", False),
                }
            )

        return {
            "evaluated_count": len(summaries),
            "notified_count": notified_count,
            "evaluated_at": ref_now.isoformat(),
            "results": summaries,
        }

    def get_station_departures(
        self,
        station_code: str,
        *,
        now: Optional[datetime] = None,
    ) -> dict[str, Any]:
        code = station_code.strip().upper()
        if not re.fullmatch(r"[A-Z0-9]{2,6}", code):
            raise ValueError(f"Invalid station_code '{station_code}'")

        ref_now = now or datetime.now(timezone.utc)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=timezone.utc)

        using_default_fetcher = self._station_departures_fetcher is fetch_station_departures
        if using_default_fetcher and not os.environ.get("RAILRADAR_API_KEY", "").strip():
            return {
                "station_code": code,
                "available": False,
                "reason": "Live RailRadar API key is not configured on the backend.",
                "departures": [],
            }

        departures = self._station_departures_fetcher(
            code,
            now=ref_now,
            cache=self.station_cache,
            on_demand=True,
        )
        if not departures:
            return {
                "station_code": code,
                "available": False,
                "reason": "No upcoming live departures returned (or upstream temporarily unavailable).",
                "departures": [],
            }

        rows = [
            {
                "train_number": dep.train_number,
                "train_name": dep.train_name,
                "train_type": dep.train_type,
                "station_code": dep.station_code,
                "terminus": dep.terminus,
                "departure_time": dep.expected_departure_time.isoformat(),
                "platform": dep.platform,
                "delay_minutes": dep.delay_minutes,
                "status": dep.status,
                "source": "LIVE_DEPARTURE",
            }
            for dep in departures
        ]
        return {
            "station_code": code,
            "available": True,
            "source": "LIVE_DEPARTURE",
            "count": len(rows),
            "departures": rows,
        }


_DEFAULT_SERVICE: Optional[FogModeService] = None


def _get_service() -> FogModeService:
    global _DEFAULT_SERVICE
    if _DEFAULT_SERVICE is None:
        _DEFAULT_SERVICE = FogModeService()
    return _DEFAULT_SERVICE


def create_trip_handler(
    event: Mapping[str, Any],
    context: Any = None,
    *,
    service: Optional[FogModeService] = None,
) -> dict[str, Any]:
    """Lambda handler for POST /trips."""
    svc = service or _get_service()
    try:
        payload = _parse_json_body(event)
        result = svc.create_trip(payload)
        return _response(201, result)
    except ValueError as exc:
        return _response(400, {"error": str(exc)})


def get_trip_handler(
    event: Mapping[str, Any],
    context: Any = None,
    *,
    service: Optional[FogModeService] = None,
) -> dict[str, Any]:
    """Lambda handler for GET /trips/{trip_id}."""
    svc = service or _get_service()
    trip_id = _get_path_param(event, "trip_id")
    if not trip_id:
        return _response(400, {"error": "Missing path parameter 'trip_id'"})
    result = svc.get_trip(trip_id)
    if result is None:
        return _response(404, {"error": f"Trip '{trip_id}' not found"})
    return _response(200, result)


def step_trip_handler(
    event: Mapping[str, Any],
    context: Any = None,
    *,
    service: Optional[FogModeService] = None,
) -> dict[str, Any]:
    """Lambda handler for POST /trips/{trip_id}/step."""
    svc = service or _get_service()
    trip_id = _get_path_param(event, "trip_id")
    if not trip_id:
        return _response(400, {"error": "Missing path parameter 'trip_id'"})
    try:
        payload = _parse_json_body(event)
        result = svc.step_trip(trip_id, payload)
        if result is None:
            return _response(404, {"error": f"Trip '{trip_id}' not found"})
        return _response(200, result)
    except ValueError as exc:
        return _response(400, {"error": str(exc)})


def evaluate_all_handler(
    event: Mapping[str, Any],
    context: Any = None,
    *,
    service: Optional[FogModeService] = None,
) -> dict[str, Any]:
    """Lambda handler for POST /evaluate-all and EventBridge rate(5 minutes)."""
    svc = service or _get_service()
    result = svc.evaluate_all_active()
    return _response(200, result)


def get_station_departures_handler(
    event: Mapping[str, Any],
    context: Any = None,
    *,
    service: Optional[FogModeService] = None,
) -> dict[str, Any]:
    """Lambda handler for on-demand GET /stations/{station_code}/departures."""
    svc = service or _get_service()
    station_code = _get_path_param(event, "station_code")
    if not station_code:
        return _response(400, {"error": "Missing path parameter 'station_code'"})
    try:
        result = svc.get_station_departures(station_code)
        return _response(200, result)
    except ValueError as exc:
        return _response(400, {"error": str(exc)})
