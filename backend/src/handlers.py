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
    from .agent import build_rescue_brief
    from .agent_tools import (
        estimate_indicative_fare,
        find_nearest_boarding_points,
        find_next_connections,
    )
    from .cache import CacheBackend, build_default_cache
    from .engine import (
        DEFAULT_BASE_TRANSFER_MINS,
        EvaluationResult,
        FallbackRoute,
        RiskState,
        TripEvaluationInput,
        evaluate_connection,
        evaluate_direct_train,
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
    from agent import build_rescue_brief  # type: ignore[no-redef]
    from agent_tools import (  # type: ignore[no-redef]
        estimate_indicative_fare,
        find_nearest_boarding_points,
        find_next_connections,
    )
    from cache import CacheBackend, build_default_cache  # type: ignore[no-redef]
    from engine import (  # type: ignore[no-redef]
        DEFAULT_BASE_TRANSFER_MINS,
        EvaluationResult,
        FallbackRoute,
        RiskState,
        TripEvaluationInput,
        evaluate_connection,
        evaluate_direct_train,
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


CORRIDOR_REPLAY_CHECKPOINTS: dict[str, tuple[str, str]] = {
    "CNB#BSB": ("Tundla Jn (TDL)", "Delhi → Kanpur → Varanasi fog corridor replay."),
    "CNB#LKO": ("Unnao Jn (ON)", "Kanpur → Lucknow shuttle fog corridor replay."),
    "CNB#PRYJ": ("Fatehpur (FTP)", "Kanpur → Prayagraj Express fog corridor replay."),
    "NDLS#JAT": ("Ambala Cantt Jn (UMB)", "New Delhi → Jammu winter fog corridor replay."),
    "SBC#MAS": ("Approaching KSR Bengaluru (SBC)", "South India fixture replay — KSR Bengaluru (SBC) corridor."),
}


class FogModeService:
    """Orchestrates repository, cache, telemetry, domain engine, agent, and SNS."""

    def __init__(
        self,
        *,
        repository: Optional[TripRepository] = None,
        notifier: Optional[AlertNotifier] = None,
        replay_provider: Optional[ReplayTelemetryProvider] = None,
        live_provider: Optional[LiveTelemetryProvider] = None,
        station_cache: Optional[StationDepartureCache] = None,
        shared_cache: Optional[CacheBackend] = None,
        station_departures_fetcher: Any = None,
    ) -> None:
        self.repo = repository or TripRepository()
        self.notifier = notifier or AlertNotifier()
        self.replay_provider = replay_provider or ReplayTelemetryProvider()
        self.live_provider = live_provider or LiveTelemetryProvider(
            fallback_provider=self.replay_provider
        )
        self.station_cache = station_cache or StationDepartureCache()
        self.shared_cache = shared_cache or build_default_cache()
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
        allow_agent_brief: bool = True,
    ) -> tuple[dict[str, Any], EvaluationResult, TelemetrySnapshot, dict[str, Any]]:
        mode = str(trip.get("telemetry_mode", "REPLAY")).upper()
        provider = get_telemetry_provider(
            mode,
            replay_provider=self.replay_provider,
            live_provider=self.live_provider,
        )
        trip_type = str(trip.get("trip_type") or "CONNECTION").strip().upper()
        monitored_train = (
            str(trip["leg2_train"]) if trip_type == "DIRECT" else str(trip["leg1_train"])
        )
        replay_step = int(trip.get("replay_step", 0))
        snapshot = provider.get_train_status(
            monitored_train,
            now=now,
            replay_step=replay_step,
            scenario_name=scenario_name,
        )

        junction_code = str(trip["junction_code"]).strip().upper()
        destination_code = str(trip["destination_code"]).strip().upper()
        route_key = f"{junction_code}#{destination_code}"

        # Distinct corridor-appropriate checkpoint names in REPLAY mode
        if mode == "REPLAY":
            if route_key in CORRIDOR_REPLAY_CHECKPOINTS:
                if route_key == "SBC#MAS" or replay_step == 0:
                    cp_station, cp_note = CORRIDOR_REPLAY_CHECKPOINTS[route_key]
                    snapshot = replace(
                        snapshot,
                        last_station=cp_station,
                        note=cp_note if route_key == "SBC#MAS" else snapshot.note,
                    )
            else:
                snapshot = replace(
                    snapshot,
                    last_station=f"Approaching {junction_code}",
                    note=f"Corridor replay simulation — {junction_code} → {destination_code}.",
                )

        curated_fallbacks = self.repo.get_fallbacks_for_route(route_key)
        exclude_trains = (
            (str(trip["leg2_train"]),)
            if trip_type == "DIRECT"
            else (str(trip["leg1_train"]), str(trip["leg2_train"]))
        )
        delay_threshold = float(trip.get("delay_threshold_min", 30))

        def _run_eval(live_routes: list[FallbackRoute]) -> EvaluationResult:
            if trip_type == "DIRECT":
                return evaluate_direct_train(
                    scheduled_departure=_parse_iso_dt(
                        str(trip["leg2_scheduled_departure"]),
                        "leg2_scheduled_departure",
                    ),
                    reported_delay_mins=snapshot.reported_delay_mins,
                    last_ping_timestamp=snapshot.last_ping_timestamp,
                    now=now,
                    delay_threshold_mins=delay_threshold,
                    last_notified_state=trip.get("last_notified_state"),
                    route_key=route_key,
                    candidate_fallbacks=curated_fallbacks,
                    live_station_departures=live_routes,
                    exclude_train_numbers=exclude_trains,
                    final_destination=destination_code,
                )
            return evaluate_connection(
                TripEvaluationInput(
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
                    live_station_departures=live_routes,
                    exclude_train_numbers=exclude_trains,
                    final_destination=destination_code,
                )
            )

        evaluation = _run_eval([])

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
                evaluation = _run_eval(live_routes)

        # Generate & cache Rescue Brief once per risk state when AT_RISK/MISSED or delay >= threshold
        delay_threshold = float(trip.get("delay_threshold_min", 30))
        should_brief = (
            allow_agent_brief
            and (
                evaluation.risk_state in (RiskState.AT_RISK, RiskState.MISSED)
                or evaluation.reported_delay_mins >= delay_threshold
            )
        )
        existing_brief = trip.get("agent_brief")
        agent_brief = existing_brief
        if should_brief and (
            not isinstance(existing_brief, Mapping)
            or existing_brief.get("trigger_state") != evaluation.risk_state.value
        ):
            brief_trip = dict(trip)
            brief_trip["last_evaluation"] = evaluation.to_dict()
            brief_trip["current_state"] = evaluation.risk_state.value
            agent_brief = build_rescue_brief(
                brief_trip,
                mode=mode,
                include_live_lookup=(mode == "LIVE" and allow_live_station_lookup),
                now=now,
                shared_cache=self.shared_cache,
            )

        trip_for_alert = dict(trip)
        if agent_brief is not None:
            trip_for_alert["agent_brief"] = agent_brief
        alert_result = self.notifier.publish_transition_alert(trip_for_alert, evaluation)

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
                "agent_brief": agent_brief,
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
        trip_type = str(payload.get("trip_type") or "CONNECTION").strip().upper()
        if trip_type not in ("CONNECTION", "DIRECT"):
            raise ValueError("trip_type must be 'CONNECTION' or 'DIRECT'")

        if trip_type == "DIRECT":
            required = (
                "leg2_train",
                "leg2_scheduled_departure",
                "junction_code",
                "destination_code",
            )
        else:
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

        leg2_dep = _parse_iso_dt(
            str(payload["leg2_scheduled_departure"]), "leg2_scheduled_departure"
        )
        leg1_train = (
            str(payload.get("leg1_train") or payload["leg2_train"]).strip()
            if trip_type == "DIRECT"
            else str(payload["leg1_train"]).strip()
        )
        leg1_arr = (
            _parse_iso_dt(
                str(payload.get("leg1_scheduled_arrival") or payload["leg2_scheduled_departure"]),
                "leg1_scheduled_arrival",
            )
            if trip_type == "DIRECT"
            else _parse_iso_dt(
                str(payload["leg1_scheduled_arrival"]), "leg1_scheduled_arrival"
            )
        )
        transfer_profile = str(payload.get("transfer_profile") or "solo_light").strip().lower()

        trip_record: dict[str, Any] = {
            "trip_id": trip_id,
            "trip_type": trip_type,
            "user_email": str(payload.get("user_email", "")).strip(),
            "leg1_train": leg1_train,
            "leg2_train": str(payload["leg2_train"]).strip(),
            "leg1_scheduled_arrival": leg1_arr.isoformat(),
            "leg2_scheduled_departure": leg2_dep.isoformat(),
            "junction_code": str(payload["junction_code"]).strip().upper(),
            "destination_code": str(payload["destination_code"]).strip().upper(),
            "transfer_profile": transfer_profile,
            "base_transfer_mins": float(
                payload.get("base_transfer_mins", DEFAULT_BASE_TRANSFER_MINS)
            ),
            "delay_threshold_min": float(payload.get("delay_threshold_min", 30)),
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

        live_polling_enabled = (
            os.environ.get("LIVE_POLLING_ENABLED", "false").strip().lower() == "true"
        )
        if not live_polling_enabled:
            return {
                "evaluated_count": 0,
                "skipped_reason": "LIVE_POLLING_ENABLED is false (quota safeguard)",
                "notified_count": 0,
                "evaluated_at": ref_now.isoformat(),
                "results": [],
            }

        active_trips = self.repo.list_active_trips()
        summaries: list[dict[str, Any]] = []
        notified_count = 0
        skipped_replay = 0
        skipped_stale = 0

        for trip in active_trips:
            # Never poll REPLAY trips on EventBridge
            if str(trip.get("telemetry_mode", "REPLAY")).upper() != "LIVE":
                skipped_replay += 1
                continue

            # Skip completed/stale trips (>6h past scheduled Leg 2 departure)
            try:
                leg2_dep = _parse_iso_dt(
                    str(trip.get("leg2_scheduled_departure", "")),
                    "leg2_scheduled_departure",
                )
                if (ref_now - leg2_dep).total_seconds() > 6 * 3600:
                    skipped_stale += 1
                    continue
            except ValueError:
                skipped_stale += 1
                continue

            persisted, evaluation, _, alert_result = self._evaluate_and_persist(
                trip,
                now=ref_now,
                allow_live_station_lookup=False,
                allow_agent_brief=False,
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
            "skipped_replay": skipped_replay,
            "skipped_stale": skipped_stale,
            "notified_count": notified_count,
            "evaluated_at": ref_now.isoformat(),
            "results": summaries,
        }

    def agent_assist(
        self,
        payload: Mapping[str, Any],
        *,
        now: Optional[datetime] = None,
    ) -> dict[str, Any]:
        ref_now = now or datetime.now(timezone.utc)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=timezone.utc)

        trip_id = payload.get("trip_id")
        trip: dict[str, Any] = {}
        if trip_id:
            fetched = self.repo.get_trip(str(trip_id))
            if fetched is None:
                raise LookupError(f"Trip '{trip_id}' not found")
            trip = dict(fetched)
        else:
            trip = {
                "junction_code": str(payload.get("junction_code") or "").strip().upper(),
                "destination_code": str(payload.get("destination_code") or "").strip().upper(),
                "earliest_iso": payload.get("earliest_iso"),
                "current_state": "ON_DEMAND"
                if (payload.get("junction_code") and payload.get("destination_code"))
                else "NO_TRIP",
                "telemetry_mode": str(payload.get("telemetry_mode") or "REPLAY").upper(),
            }

        user_lat = float(payload["user_lat"]) if payload.get("user_lat") is not None else None
        user_lng = float(payload["user_lng"]) if payload.get("user_lng") is not None else None
        question = str(payload.get("question")).strip() if payload.get("question") else None
        include_live = bool(payload.get("include_live_lookup", False))
        mode = str(trip.get("telemetry_mode") or "REPLAY").upper()

        return build_rescue_brief(
            trip,
            mode=mode,
            user_lat=user_lat,
            user_lng=user_lng,
            question=question,
            include_live_lookup=include_live,
            now=ref_now,
            shared_cache=self.shared_cache,
        )

    def get_routes_between(
        self,
        from_code: str,
        to_code: str,
        *,
        earliest_iso: Optional[str] = None,
        now: Optional[datetime] = None,
        http_fetcher: Any = None,
    ) -> dict[str, Any]:
        src = from_code.strip().upper()
        dst = to_code.strip().upper()
        if not re.fullmatch(r"[A-Z0-9]{2,6}", src) or not re.fullmatch(
            r"[A-Z0-9]{2,6}", dst
        ):
            raise ValueError("Invalid 'from' or 'to' station code")

        ref_now = now or datetime.now(timezone.utc)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=timezone.utc)
        earliest_dt = (
            _parse_iso_dt(earliest_iso, "earliest_iso") if earliest_iso else ref_now
        )

        conns = find_next_connections(
            src,
            dst,
            earliest_dt,
            allow_live=True,
            limit=8,
            shared_cache=self.shared_cache,
            http_fetcher=http_fetcher,
        )

        direct_trains: list[dict[str, Any]] = []
        source_tag = "NONE"
        for c in conns:
            source_tag = str(c.get("source") or source_tag)
            fare = estimate_indicative_fare(
                float(c.get("distance_km") or 0.0),
                str(c.get("train_type") or "Mail/Express"),
            )
            direct_trains.append(
                {
                    "train_number": c["train_number"],
                    "train_name": c["train_name"],
                    "train_type": c["train_type"],
                    "departure_iso": c["departure_iso"],
                    "arrival_iso": c["arrival_iso"],
                    "departure_label": c["departure_label"],
                    "arrival_label": c["arrival_label"],
                    "date_label": c["date_label"],
                    "duration_min": c["duration_min"],
                    "distance_km": c["distance_km"],
                    "run_days": c["run_days"],
                    "source": c["source"],
                    "fare": fare,
                }
            )

        nearest_destination_hubs: list[dict[str, Any]] = []
        if not direct_trains:
            raw_hubs = find_nearest_boarding_points(dst, limit=4)
            nearest_destination_hubs = [
                {
                    "code": h["code"],
                    "name": h["name"],
                    "distance_km": h["distance_km"],
                }
                for h in raw_hubs
                if h["code"] != dst
            ][:3]

        return {
            "from_code": src,
            "to_code": dst,
            "source": source_tag,
            "direct_trains": direct_trains,
            "nearest_destination_hubs": nearest_destination_hubs,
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


def agent_assist_handler(
    event: Mapping[str, Any],
    context: Any = None,
    *,
    service: Optional[FogModeService] = None,
) -> dict[str, Any]:
    """Lambda handler for POST /agent/assist (grounded Rescue & Support Agent)."""
    svc = service or _get_service()
    try:
        payload = _parse_json_body(event)
        result = svc.agent_assist(payload)
        return _response(200, result)
    except LookupError as exc:
        return _response(404, {"error": str(exc)})
    except ValueError as exc:
        return _response(400, {"error": str(exc)})


def get_routes_between_handler(
    event: Mapping[str, Any],
    context: Any = None,
    *,
    service: Optional[FogModeService] = None,
) -> dict[str, Any]:
    """Lambda handler for GET /routes/between?from=SRC&to=DST."""
    svc = service or _get_service()
    qs = event.get("queryStringParameters") or {}
    from_code = str(qs.get("from") or "").strip()
    to_code = str(qs.get("to") or "").strip()
    earliest_iso = qs.get("earliest_iso")
    if not from_code or not to_code:
        return _response(400, {"error": "Missing required query params 'from' and 'to'"})
    try:
        result = svc.get_routes_between(
            from_code,
            to_code,
            earliest_iso=str(earliest_iso) if earliest_iso else None,
        )
        return _response(200, result)
    except ValueError as exc:
        return _response(400, {"error": str(exc)})
