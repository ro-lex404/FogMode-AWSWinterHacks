"""Hybrid TelemetryProvider implementations (Replay + Live with graceful fallback)."""

from __future__ import annotations

import json
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Mapping, Optional
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

DEFAULT_REPLAY_DATA_PATH = (
    Path(__file__).resolve().parent.parent / "data" / "replay_scenarios.json"
)
DEFAULT_LIVE_BASE_URL = "https://loko.devh.in/api/v1/trains"
DEFAULT_LIVE_TIMEOUT_SECS = 4.0


@dataclass(frozen=True)
class TelemetrySnapshot:
    train_number: str
    reported_delay_mins: float
    last_ping_timestamp: datetime
    source: str  # "REPLAY" | "LIVE" | "LIVE_FALLBACK_CACHE" | "LIVE_FALLBACK_REPLAY"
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
            last_station=str(step_data.get("last_station", "Unknown")),
            scenario_step=idx,
            scenario_name=str(step_data["name"]),
            note=str(step_data.get("note", "")),
            fallback_used=False,
        )


HttpFetcher = Callable[[str, float], Mapping[str, Any]]


def _default_http_fetcher(url: str, timeout_secs: float) -> Mapping[str, Any]:
    req = Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "FogMode-AWSWinterHacks/1.0",
        },
    )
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
) -> TelemetrySnapshot:
    data = payload.get("data", payload)
    if not isinstance(data, Mapping):
        raise ValueError("Malformed live telemetry payload")

    raw_delay = None
    for key in ("delay_mins", "delay", "late_mins", "reported_delay_mins"):
        if key in data and data[key] is not None:
            raw_delay = data[key]
            break
    if raw_delay is None:
        raise ValueError("Live telemetry payload missing delay field")
    delay_mins = float(raw_delay)

    raw_ts = None
    for key in ("last_ping_timestamp", "last_updated", "updated_at", "timestamp"):
        if key in data and data[key]:
            raw_ts = str(data[key])
            break
    if raw_ts:
        parsed_ts = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
        if parsed_ts.tzinfo is None:
            parsed_ts = parsed_ts.replace(tzinfo=timezone.utc)
    else:
        parsed_ts = ref_now

    last_station = str(
        data.get("last_station")
        or data.get("current_station")
        or data.get("station_name")
        or "Live GPS Feed"
    )

    return TelemetrySnapshot(
        train_number=str(train_number),
        reported_delay_mins=delay_mins,
        last_ping_timestamp=parsed_ts,
        source="LIVE",
        last_station=last_station,
        note="Live telemetry fetched successfully.",
        fallback_used=False,
    )


class LiveTelemetryProvider(TelemetryProvider):
    """Queries public train status endpoint with strict 4s timeout and graceful fallback."""

    def __init__(
        self,
        base_url: str = DEFAULT_LIVE_BASE_URL,
        timeout_secs: float = DEFAULT_LIVE_TIMEOUT_SECS,
        fallback_provider: Optional[ReplayTelemetryProvider] = None,
        http_fetcher: Optional[HttpFetcher] = None,
    ) -> None:
        if timeout_secs <= 0 or timeout_secs > 4.0:
            raise ValueError("timeout_secs must be in (0, 4.0] per SPEC.md")
        self._base_url = base_url.rstrip("/")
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

        url = f"{self._base_url}/{train_number}/status"
        try:
            payload = self._http_fetcher(url, self._timeout_secs)
            snapshot = _parse_live_payload(train_number, payload, ref_now)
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
