"""Hybrid TelemetryProvider implementations (Replay + Live with graceful fallback)."""

from __future__ import annotations

import json
import os
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Literal, Mapping, Optional
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

DEFAULT_REPLAY_DATA_PATH = (
    Path(__file__).resolve().parent.parent / "data" / "replay_scenarios.json"
)
RAILRADAR_BASE_URL = "https://api.railradar.in/v1/trains"
RAILRADAR_BETWEEN_BASE_URL = "https://api.railradar.in/v1/trains/between"
RAILRADAR_STATIONS_BASE_URL = "https://api.railradar.in/v1/stations"
LOKOX_LIVE_STATUS_URL = "https://lokox.devh.in/api/v1/train/live/status"
DEFAULT_LIVE_TIMEOUT_SECS = 4.0
DEFAULT_STATION_CACHE_TTL_SECS = 900  # 15 minutes
DEFAULT_BETWEEN_CACHE_TTL_SECS = 86400  # 24 hours
IST = timezone(timedelta(hours=5, minutes=30))
DEFAULT_BETWEEN_FIXTURE_PATH = (
    Path(__file__).resolve().parent.parent
    / "tests"
    / "fixtures"
    / "railradar_between_sample.json"
)
DEFAULT_FALLBACK_ROUTES_PATH = (
    Path(__file__).resolve().parent.parent / "data" / "fallback_routes.json"
)

DataSourceType = Literal["LIVE_API", "REPLAY_SIMULATION", "FALLBACK_CACHE"]


@dataclass(frozen=True)
class StationDeparture:
    train_number: str
    train_name: str
    train_type: str
    station_code: str
    terminus: str
    expected_departure_time: datetime
    platform: Optional[str] = None
    delay_minutes: Optional[int] = None
    status: str = "upcoming"

    def to_dict(self) -> dict[str, Any]:
        return {
            "train_number": self.train_number,
            "train_name": self.train_name,
            "train_type": self.train_type,
            "station_code": self.station_code,
            "terminus": self.terminus,
            "expected_departure_time": self.expected_departure_time.isoformat(),
            "platform": self.platform,
            "delay_minutes": self.delay_minutes,
            "status": self.status,
        }


@dataclass(frozen=True)
class TelemetrySnapshot:
    train_number: str
    reported_delay_mins: float
    last_ping_timestamp: datetime
    source: str  # Granular provider label ("REPLAY" | "LIVE_RAILRADAR" | "LIVE_LOKOX" | "LIVE_FALLBACK_CACHE" | "LIVE_FALLBACK_REPLAY")
    data_source: DataSourceType = "REPLAY_SIMULATION"  # Explicit UI/API badge: LIVE_API | REPLAY_SIMULATION | FALLBACK_CACHE
    last_station: str = "Unknown"
    scenario_step: Optional[int] = None
    scenario_name: Optional[str] = None
    note: str = ""
    fallback_used: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "train_number": self.train_number,
            "reported_delay_mins": round(self.reported_delay_mins, 2),
            "last_ping_timestamp": self.last_ping_timestamp.isoformat(),
            "source": self.source,
            "data_source": self.data_source,
            "last_station": self.last_station,
            "scenario_step": self.scenario_step,
            "scenario_name": self.scenario_name,
            "note": self.note,
            "fallback_used": self.fallback_used,
        }


class TelemetryProvider(ABC):
    """Abstract interface for fetching train delay and ping freshness telemetry."""

    @abstractmethod
    def get_train_status(
        self,
        train_number: str,
        *,
        now: Optional[datetime] = None,
        replay_step: int = 0,
        scenario_name: Optional[str] = None,
    ) -> TelemetrySnapshot:
        """Fetch current telemetry snapshot for `train_number`."""


class ReplayTelemetryProvider(TelemetryProvider):
    """Deterministic multi-step winter fog timeline provider for reliable demos."""

    def __init__(
        self,
        scenarios_data: Optional[Mapping[str, Any]] = None,
        data_path: Path = DEFAULT_REPLAY_DATA_PATH,
        timeline_id: Optional[str] = None,
    ) -> None:
        if scenarios_data is not None:
            raw = dict(scenarios_data)
        else:
            with data_path.open("r", encoding="utf-8") as fh:
                raw = json.load(fh)

        selected_id = timeline_id or raw.get("default_scenario", "winter_fog_corridor")
        scenarios = raw.get("scenarios", {})
        if selected_id not in scenarios:
            raise ValueError(f"Unknown replay timeline '{selected_id}'")

        self._steps: list[dict[str, Any]] = list(scenarios[selected_id]["steps"])
        if not self._steps:
            raise ValueError(f"Replay timeline '{selected_id}' has no steps")

        self._name_to_index: dict[str, int] = {
            str(step["name"]).upper(): idx for idx, step in enumerate(self._steps)
        }

    @property
    def step_count(self) -> int:
        return len(self._steps)

    def resolve_next_step(
        self,
        current_step: int,
        scenario_name: Optional[str] = None,
    ) -> int:
        """Return target step index for either a named jump or a +1 tick advance."""
        if scenario_name:
            key = scenario_name.strip().upper()
            if key not in self._name_to_index:
                valid = ", ".join(self._name_to_index.keys())
                raise ValueError(
                    f"Unknown replay scenario '{scenario_name}'. Valid options: {valid}"
                )
            return self._name_to_index[key]
        return min(max(0, current_step + 1), len(self._steps) - 1)

    def get_train_status(
        self,
        train_number: str,
        *,
        now: Optional[datetime] = None,
        replay_step: int = 0,
        scenario_name: Optional[str] = None,
    ) -> TelemetrySnapshot:
        ref_now = now or datetime.now(timezone.utc)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=timezone.utc)

        if scenario_name:
            idx = self.resolve_next_step(replay_step, scenario_name=scenario_name)
        else:
            idx = min(max(0, int(replay_step)), len(self._steps) - 1)

        step_data = self._steps[idx]
        ping_age_mins = float(step_data["ping_age_mins"])
        last_ping = ref_now - timedelta(minutes=ping_age_mins)

        return TelemetrySnapshot(
            train_number=str(train_number),
            reported_delay_mins=float(step_data["reported_delay_mins"]),
            last_ping_timestamp=last_ping,
            source="REPLAY",
            data_source="REPLAY_SIMULATION",
            last_station=str(step_data.get("last_station", "Unknown")),
            scenario_step=idx,
            scenario_name=str(step_data["name"]),
            note=str(step_data.get("note", "")),
            fallback_used=False,
        )


HttpFetcher = Callable[
    [str, str, Optional[Mapping[str, str]], Optional[Mapping[str, Any]], float],
    Mapping[str, Any],
]


def _default_http_fetcher(
    method: str,
    url: str,
    headers: Optional[Mapping[str, str]],
    json_body: Optional[Mapping[str, Any]],
    timeout_secs: float,
) -> Mapping[str, Any]:
    req_headers: dict[str, str] = {
        "Accept": "application/json",
        "User-Agent": "FogMode-AWSWinterHacks/1.0",
    }
    if headers:
        req_headers.update(headers)

    body_bytes: Optional[bytes] = None
    if json_body is not None:
        req_headers["Content-Type"] = "application/json"
        body_bytes = json.dumps(json_body).encode("utf-8")

    req = Request(url, data=body_bytes, headers=req_headers, method=method.upper())
    with urlopen(req, timeout=timeout_secs) as resp:
        status_code = getattr(resp, "status", 200)
        if status_code >= 400:
            raise HTTPError(url, status_code, "HTTP error", hdrs=None, fp=None)
        payload = json.loads(resp.read().decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("Expected JSON object from live telemetry endpoint")
        return payload


def _parse_live_payload(
    train_number: str,
    payload: Mapping[str, Any],
    ref_now: datetime,
    *,
    provider_label: str,
) -> TelemetrySnapshot:
    if payload.get("success") is False:
        raise ValueError(str(payload.get("error") or "Live telemetry returned success=false"))

    data = payload.get("data", payload)
    if not isinstance(data, Mapping):
        raise ValueError("Malformed live telemetry payload")

    current_loc = data.get("currentLocation")
    if not isinstance(current_loc, Mapping):
        current_loc = {}

    # 1. Delay in minutes (RailRadar: data.delayMinutes / data.currentLocation.delayMinutes)
    raw_delay = None
    for candidate in (
        data.get("delayMinutes"),
        current_loc.get("delayMinutes"),
        data.get("delay_mins"),
        data.get("delay"),
        data.get("late_mins"),
        data.get("delay_minutes"),
        data.get("reported_delay_mins"),
    ):
        if candidate is not None:
            raw_delay = candidate
            break
    if raw_delay is None:
        raise ValueError("Live telemetry payload missing delay field")
    delay_mins = float(raw_delay)

    # 2. Last updated timestamp (RailRadar: data.lastUpdatedAt)
    raw_ts = None
    for key in (
        "lastUpdatedAt",
        "last_ping_timestamp",
        "last_updated",
        "updated_at",
        "last_updated_at",
        "timestamp",
    ):
        if key in data and data[key]:
            raw_ts = str(data[key])
            break
    if raw_ts:
        parsed_ts = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
        if parsed_ts.tzinfo is None:
            parsed_ts = parsed_ts.replace(tzinfo=timezone.utc)
    else:
        parsed_ts = ref_now

    # 3. Current / last station name (RailRadar: data.currentLocation.stationName + stationCode)
    loc_name = current_loc.get("stationName")
    loc_code = current_loc.get("stationCode")
    if loc_name and loc_code:
        last_station = f"{loc_name} ({loc_code})"
    elif loc_name:
        last_station = str(loc_name)
    else:
        last_station = str(
            data.get("last_station")
            or data.get("current_station")
            or data.get("current_station_name")
            or data.get("station_name")
            or "Live GPS Feed"
        )

    return TelemetrySnapshot(
        train_number=str(data.get("trainNumber") or train_number),
        reported_delay_mins=delay_mins,
        last_ping_timestamp=parsed_ts,
        source=provider_label,
        data_source="LIVE_API",
        last_station=last_station,
        note=f"Live telemetry fetched from {provider_label}.",
        fallback_used=False,
    )


class LiveTelemetryProvider(TelemetryProvider):
    """Queries live train status APIs with strict <=4s timeout and graceful fallback.

    Endpoint selection:
      1. If `RAILRADAR_API_KEY` is configured:
         GET https://api.railradar.in/v1/trains/{train_number}/live
         Header: Authorization: Bearer <RAILRADAR_API_KEY>
      2. Otherwise (default public live endpoint):
         POST https://lokox.devh.in/api/v1/train/live/status
         Body: {"train_number": ..., "date": "YYYY-MM-DD", "provider": "wimt"}
    """

    def __init__(
        self,
        *,
        railradar_api_key: Optional[str] = None,
        railradar_base_url: str = RAILRADAR_BASE_URL,
        lokox_url: str = LOKOX_LIVE_STATUS_URL,
        timeout_secs: float = DEFAULT_LIVE_TIMEOUT_SECS,
        fallback_provider: Optional[ReplayTelemetryProvider] = None,
        http_fetcher: Optional[HttpFetcher] = None,
    ) -> None:
        if timeout_secs <= 0 or timeout_secs > 4.0:
            raise ValueError("timeout_secs must be in (0, 4.0] per SPEC.md")
        self._railradar_api_key = (
            railradar_api_key
            if railradar_api_key is not None
            else os.environ.get("RAILRADAR_API_KEY", "").strip()
        )
        self._railradar_base_url = railradar_base_url.rstrip("/")
        self._lokox_url = lokox_url
        self._timeout_secs = float(timeout_secs)
        self._fallback_provider = fallback_provider or ReplayTelemetryProvider()
        self._http_fetcher = http_fetcher or _default_http_fetcher
        self._cache: dict[str, TelemetrySnapshot] = {}

    def get_train_status(
        self,
        train_number: str,
        *,
        now: Optional[datetime] = None,
        replay_step: int = 0,
        scenario_name: Optional[str] = None,
    ) -> TelemetrySnapshot:
        ref_now = now or datetime.now(timezone.utc)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=timezone.utc)

        try:
            if self._railradar_api_key:
                url = f"{self._railradar_base_url}/{train_number}/live"
                payload = self._http_fetcher(
                    "GET",
                    url,
                    {"Authorization": f"Bearer {self._railradar_api_key}"},
                    None,
                    self._timeout_secs,
                )
                provider_label = "LIVE_RAILRADAR"
            else:
                body = {
                    "train_number": str(train_number),
                    "date": ref_now.strftime("%Y-%m-%d"),
                    "provider": "wimt",
                }
                payload = self._http_fetcher(
                    "POST",
                    self._lokox_url,
                    None,
                    body,
                    self._timeout_secs,
                )
                provider_label = "LIVE_LOKOX"

            snapshot = _parse_live_payload(
                train_number,
                payload,
                ref_now,
                provider_label=provider_label,
            )
            self._cache[str(train_number)] = snapshot
            return snapshot
        except (HTTPError, URLError, TimeoutError, ValueError, OSError, KeyError) as exc:
            return self._fallback(
                train_number=train_number,
                reason=str(exc) or exc.__class__.__name__,
                now=ref_now,
                replay_step=replay_step,
                scenario_name=scenario_name,
            )

    def _fallback(
        self,
        *,
        train_number: str,
        reason: str,
        now: datetime,
        replay_step: int,
        scenario_name: Optional[str],
    ) -> TelemetrySnapshot:
        cached = self._cache.get(str(train_number))
        if cached is not None:
            return TelemetrySnapshot(
                train_number=cached.train_number,
                reported_delay_mins=cached.reported_delay_mins,
                last_ping_timestamp=cached.last_ping_timestamp,
                source="LIVE_FALLBACK_CACHE",
                data_source="FALLBACK_CACHE",
                last_station=cached.last_station,
                note=f"Live feed unavailable ({reason}); serving cached telemetry.",
                fallback_used=True,
            )

        replayed = self._fallback_provider.get_train_status(
            train_number,
            now=now,
            replay_step=replay_step,
            scenario_name=scenario_name,
        )
        return TelemetrySnapshot(
            train_number=replayed.train_number,
            reported_delay_mins=replayed.reported_delay_mins,
            last_ping_timestamp=replayed.last_ping_timestamp,
            source="LIVE_FALLBACK_REPLAY",
            data_source="REPLAY_SIMULATION",
            last_station=replayed.last_station,
            scenario_step=replayed.scenario_step,
            scenario_name=replayed.scenario_name,
            note=f"Live feed unavailable ({reason}); fell back to simulated telemetry.",
            fallback_used=True,
        )


def get_telemetry_provider(
    mode: str = "REPLAY",
    *,
    replay_provider: Optional[ReplayTelemetryProvider] = None,
    live_provider: Optional[LiveTelemetryProvider] = None,
) -> TelemetryProvider:
    normalized = mode.strip().upper()
    if normalized == "REPLAY":
        return replay_provider or ReplayTelemetryProvider()
    if normalized == "LIVE":
        return live_provider or LiveTelemetryProvider(
            fallback_provider=replay_provider
        )
    raise ValueError(f"Unsupported telemetry_mode '{mode}'. Expected 'REPLAY' or 'LIVE'.")


class StationDepartureCache:
    """15-minute TTL cache per station_code to protect free-tier RailRadar quota."""

    def __init__(self, ttl_secs: int = DEFAULT_STATION_CACHE_TTL_SECS) -> None:
        self._ttl_secs = max(0, int(ttl_secs))
        self._store: dict[str, tuple[datetime, list[StationDeparture]]] = {}

    def get(
        self,
        station_code: str,
        *,
        now: datetime,
    ) -> Optional[list[StationDeparture]]:
        key = station_code.strip().upper()
        entry = self._store.get(key)
        if entry is None:
            return None
        cached_at, departures = entry
        age_secs = (now - cached_at).total_seconds()
        if age_secs < self._ttl_secs:
            return list(departures)
        self._store.pop(key, None)
        return None

    def set(
        self,
        station_code: str,
        departures: list[StationDeparture],
        *,
        now: datetime,
    ) -> None:
        key = station_code.strip().upper()
        self._store[key] = (now, list(departures))

    def clear(self) -> None:
        self._store.clear()


_DEFAULT_STATION_CACHE = StationDepartureCache()


def _parse_ist_datetime(raw_value: Any) -> Optional[datetime]:
    if not raw_value or not isinstance(raw_value, str):
        return None
    try:
        parsed = datetime.fromisoformat(raw_value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=IST)
    return parsed.astimezone(IST)


def _parse_station_departures_payload(
    station_code: str,
    payload: Mapping[str, Any],
) -> list[StationDeparture]:
    if payload.get("success") is not True:
        return []
    data = payload.get("data")
    if not isinstance(data, Mapping):
        return []
    trains = data.get("trains")
    if not isinstance(trains, list):
        return []

    normalized_station = station_code.strip().upper()
    departures: list[StationDeparture] = []

    for item in trains:
        if not isinstance(item, Mapping):
            continue
        train = item.get("train") or {}
        stop = item.get("stop") or {}
        live = item.get("live") or {}
        if not (
            isinstance(train, Mapping)
            and isinstance(stop, Mapping)
            and isinstance(live, Mapping)
        ):
            continue

        # Filter out terminating trains (stop.departure is null)
        if stop.get("departure") is None:
            continue

        # Filter out already departed trains
        live_status = str(live.get("type") or "").strip().lower()
        if live_status == "departed":
            continue

        # Require valid parseable expectedDepartureTime in IST (+05:30)
        exp_dep = _parse_ist_datetime(live.get("expectedDepartureTime"))
        if exp_dep is None:
            continue

        train_number = str(train.get("number") or "").strip()
        terminus = str(train.get("destination") or "").strip().upper()
        if not train_number or not terminus:
            continue

        raw_delay = live.get("delayMinutes")
        delay_mins: Optional[int] = None
        if raw_delay is not None:
            try:
                delay_mins = int(raw_delay)
            except (TypeError, ValueError):
                delay_mins = None

        raw_platform = stop.get("platform")
        platform = str(raw_platform).strip() if raw_platform not in (None, "") else None

        departures.append(
            StationDeparture(
                train_number=train_number,
                train_name=str(train.get("name") or f"Train {train_number}").strip(),
                train_type=str(train.get("type") or "Express").strip(),
                station_code=normalized_station,
                terminus=terminus,
                expected_departure_time=exp_dep,
                platform=platform,
                delay_minutes=delay_mins,
                status=live_status or "upcoming",
            )
        )

    departures.sort(key=lambda d: d.expected_departure_time)
    return departures


def fetch_station_departures(
    station_code: str,
    *,
    now: Optional[datetime] = None,
    railradar_api_key: Optional[str] = None,
    stations_base_url: str = RAILRADAR_STATIONS_BASE_URL,
    timeout_secs: float = DEFAULT_LIVE_TIMEOUT_SECS,
    cache: Optional[StationDepartureCache] = None,
    http_fetcher: Optional[HttpFetcher] = None,
    on_demand: bool = True,
) -> list[StationDeparture]:
    """Fetch live station departures from RailRadar on-demand with 15-min TTL caching.

    Guardrails:
      - Never calls the live API when `on_demand=False` (e.g., 5-min EventBridge polls)
        or when `RAILRADAR_API_KEY` is unset.
      - Uses a 15-minute TTL cache per station_code to protect free-tier quota.
      - Returns [] safely on HTTP/network/timeout errors or success=false.
    """
    if not on_demand:
        return []

    api_key = (
        railradar_api_key
        if railradar_api_key is not None
        else os.environ.get("RAILRADAR_API_KEY", "").strip()
    )
    if not api_key:
        return []

    ref_now = now or datetime.now(IST)
    if ref_now.tzinfo is None:
        ref_now = ref_now.replace(tzinfo=IST)
    else:
        ref_now = ref_now.astimezone(IST)

    active_cache = cache if cache is not None else _DEFAULT_STATION_CACHE
    cached = active_cache.get(station_code, now=ref_now)
    if cached is not None:
        return cached

    fetcher = http_fetcher or _default_http_fetcher
    url = f"{stations_base_url.rstrip('/')}/{station_code.strip().upper()}/live"
    try:
        payload = fetcher(
            "GET",
            url,
            {"Authorization": f"Bearer {api_key}"},
            None,
            min(float(timeout_secs), DEFAULT_LIVE_TIMEOUT_SECS),
        )
        departures = _parse_station_departures_payload(station_code, payload)
        if payload.get("success") is True:
            active_cache.set(station_code, departures, now=ref_now)
        return departures
    except (HTTPError, URLError, TimeoutError, ValueError, OSError, KeyError):
        return []


def fetch_trains_between(
    from_code: str,
    to_code: str,
    *,
    allow_live: bool = False,
    railradar_api_key: Optional[str] = None,
    between_base_url: str = RAILRADAR_BETWEEN_BASE_URL,
    timeout_secs: float = DEFAULT_LIVE_TIMEOUT_SECS,
    shared_cache: Any = None,
    http_fetcher: Optional[HttpFetcher] = None,
    fixture_path: Path = DEFAULT_BETWEEN_FIXTURE_PATH,
    fallback_routes_path: Path = DEFAULT_FALLBACK_ROUTES_PATH,
) -> tuple[list[dict[str, Any]], str]:
    """Fetch train schedule entries between two stations with 24h TTL caching.

    Resolution order:
      1. Shared cache (`BETWEEN#{from}#{to}`, TTL 86400s)
      2. Live RailRadar `GET /v1/trains/between/{from}/{to}` (ONLY if allow_live=True
         and RAILRADAR_API_KEY is configured)
      3. Verified fixture (`railradar_between_sample.json`) for SBC -> MAS
      4. Curated `backend/data/fallback_routes.json` entries for the corridor

    Returns:
        (raw_entries, source_tag) where source_tag is one of:
        "RAILRADAR_BETWEEN" | "FIXTURE_BETWEEN" | "CURATED_FALLBACK"
    """
    src = from_code.strip().upper()
    dst = to_code.strip().upper()
    cache_key = f"BETWEEN#{src}#{dst}"

    if shared_cache is not None:
        cached = shared_cache.get_json(cache_key)
        if isinstance(cached, Mapping) and isinstance(cached.get("trains"), list):
            return list(cached["trains"]), str(cached.get("source") or "RAILRADAR_BETWEEN")

    api_key = (
        railradar_api_key
        if railradar_api_key is not None
        else os.environ.get("RAILRADAR_API_KEY", "").strip()
    )
    if allow_live and api_key:
        fetcher = http_fetcher or _default_http_fetcher
        url = f"{between_base_url.rstrip('/')}/{src}/{dst}"
        try:
            payload = fetcher(
                "GET",
                url,
                {"Authorization": f"Bearer {api_key}"},
                None,
                min(float(timeout_secs), DEFAULT_LIVE_TIMEOUT_SECS),
            )
            data = payload.get("data") if isinstance(payload, Mapping) else None
            trains = data.get("trains") if isinstance(data, Mapping) else None
            if payload.get("success") is True and isinstance(trains, list):
                if shared_cache is not None:
                    shared_cache.put_json(
                        cache_key,
                        {"source": "RAILRADAR_BETWEEN", "trains": trains},
                        DEFAULT_BETWEEN_CACHE_TTL_SECS,
                    )
                return list(trains), "RAILRADAR_BETWEEN"
        except (HTTPError, URLError, TimeoutError, ValueError, OSError, KeyError):
            pass

    # Verified fixture fallback for SBC -> MAS (zero live calls)
    if src == "SBC" and dst == "MAS" and fixture_path.is_file():
        try:
            fixture_payload = json.loads(fixture_path.read_text(encoding="utf-8"))
            trains = (fixture_payload.get("data") or {}).get("trains") or []
            if isinstance(trains, list) and trains:
                return list(trains), "FIXTURE_BETWEEN"
        except (OSError, ValueError):
            pass

    # Curated JSON fallback (zero live calls)
    if fallback_routes_path.is_file():
        try:
            all_routes = json.loads(fallback_routes_path.read_text(encoding="utf-8"))
            route_key = f"{src}#{dst}"
            matched = [
                r
                for r in all_routes
                if isinstance(r, Mapping)
                and str(r.get("route_key", "")).strip().upper() == route_key
                and str(r.get("mode", "")).strip().upper() == "TRAIN"
            ]
            if matched:
                return matched, "CURATED_FALLBACK"
        except (OSError, ValueError):
            pass

    return [], "CURATED_FALLBACK"
