"""Pure domain logic for Fog Mode connection risk evaluation.

This module is intentionally decoupled from all AWS SDK (boto3) and I/O calls
so every calculation, edge case, and hysteresis rule can be unit-tested locally.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, time, timedelta, timezone
from enum import Enum
from typing import Any, Mapping, Optional, Sequence


class TransferProfile(str, Enum):
    SOLO_LIGHT = "solo_light"
    FAMILY_LUGGAGE = "family_luggage"
    ELDERLY_WHEELCHAIR = "elderly_wheelchair"
    INTER_STATION_CAB = "inter_station_cab"


class TelemetryConfidence(str, Enum):
    HIGH = "HIGH"
    DEGRADED = "DEGRADED"
    STALE = "STALE"


class RiskState(str, Enum):
    SAFE = "SAFE"
    AT_RISK = "AT_RISK"
    MISSED = "MISSED"


class NotificationReason(str, Enum):
    INITIAL_RISK = "INITIAL_RISK"
    WORSENED = "WORSENED"
    RECOVERED = "RECOVERED"


PROFILE_BUFFER_MODIFIERS_MINS: dict[TransferProfile, int] = {
    TransferProfile.SOLO_LIGHT: 10,
    TransferProfile.FAMILY_LUGGAGE: 25,
    TransferProfile.ELDERLY_WHEELCHAIR: 35,
    TransferProfile.INTER_STATION_CAB: 50,
}

DEFAULT_BASE_TRANSFER_MINS: float = 10.0

STALENESS_GRACE_MINS: float = 15.0
STALENESS_PENALTY_RATE: float = 0.75
STALENESS_PENALTY_CAP_MINS: float = 45.0
STALE_CONFIDENCE_THRESHOLD_MINS: float = 45.0

SAFE_MARGIN_THRESHOLD_MINS: float = 20.0
RECOVERY_HYSTERESIS_THRESHOLD_MINS: float = 25.0

_RISK_SEVERITY: dict[RiskState, int] = {
    RiskState.SAFE: 0,
    RiskState.AT_RISK: 1,
    RiskState.MISSED: 2,
}


@dataclass(frozen=True)
class FallbackRoute:
    route_key: str
    departure_time: str  # "HH:MM" (same service day) or ISO-8601 timestamp
    service_name: str
    mode: str  # "TRAIN" | "BUS"
    duration_mins: int
    station_note: str

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> FallbackRoute:
        return cls(
            route_key=str(data["route_key"]),
            departure_time=str(data["departure_time"]),
            service_name=str(data["service_name"]),
            mode=str(data["mode"]).upper(),
            duration_mins=int(data["duration_mins"]),
            station_note=str(data.get("station_note", "")),
        )

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class NotificationDecision:
    should_notify: bool
    reason: Optional[NotificationReason]
    previous_notified_state: Optional[RiskState]
    new_notified_state: RiskState

    def to_dict(self) -> dict[str, Any]:
        return {
            "should_notify": self.should_notify,
            "reason": self.reason.value if self.reason else None,
            "previous_notified_state": (
                self.previous_notified_state.value
                if self.previous_notified_state
                else None
            ),
            "new_notified_state": self.new_notified_state.value,
        }


@dataclass(frozen=True)
class TripEvaluationInput:
    leg1_scheduled_arrival: datetime
    leg2_scheduled_departure: datetime
    leg1_reported_delay_mins: float
    last_ping_timestamp: datetime
    now: datetime
    transfer_profile: str | TransferProfile
    base_transfer_mins: float = DEFAULT_BASE_TRANSFER_MINS
    last_notified_state: Optional[str | RiskState] = None
    route_key: Optional[str] = None
    candidate_fallbacks: Sequence[FallbackRoute] = ()


@dataclass(frozen=True)
class EvaluationResult:
    risk_state: RiskState
    margin_mins: float
    effective_arrival: datetime
    earliest_reachable_departure: datetime
    transfer_buffer_mins: float
    base_transfer_mins: float
    profile_modifier_mins: float
    reported_delay_mins: float
    telemetry_age_mins: float
    staleness_penalty_mins: float
    telemetry_confidence: TelemetryConfidence
    notification: NotificationDecision
    fallbacks: list[FallbackRoute]

    def to_dict(self) -> dict[str, Any]:
        return {
            "risk_state": self.risk_state.value,
            "margin_mins": round(self.margin_mins, 2),
            "effective_arrival": self.effective_arrival.isoformat(),
            "earliest_reachable_departure": self.earliest_reachable_departure.isoformat(),
            "transfer_buffer_mins": round(self.transfer_buffer_mins, 2),
            "base_transfer_mins": round(self.base_transfer_mins, 2),
            "profile_modifier_mins": round(self.profile_modifier_mins, 2),
            "reported_delay_mins": round(self.reported_delay_mins, 2),
            "telemetry_age_mins": round(self.telemetry_age_mins, 2),
            "staleness_penalty_mins": round(self.staleness_penalty_mins, 2),
            "telemetry_confidence": self.telemetry_confidence.value,
            "notification": self.notification.to_dict(),
            "fallbacks": [fb.to_dict() for fb in self.fallbacks],
        }


def _normalize_dt(dt: datetime) -> datetime:
    """Ensure datetimes are timezone-aware (defaulting naive values to UTC)."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _parse_profile(profile: str | TransferProfile) -> TransferProfile:
    if isinstance(profile, TransferProfile):
        return profile
    try:
        return TransferProfile(profile.strip().lower())
    except ValueError as exc:
        valid = ", ".join(p.value for p in TransferProfile)
        raise ValueError(
            f"Unknown transfer_profile '{profile}'. Must be one of: {valid}"
        ) from exc


def _parse_risk_state(state: Optional[str | RiskState]) -> Optional[RiskState]:
    if state is None:
        return None
    if isinstance(state, RiskState):
        return state
    try:
        return RiskState(state.strip().upper())
    except ValueError as exc:
        valid = ", ".join(s.value for s in RiskState)
        raise ValueError(
            f"Unknown risk state '{state}'. Must be one of: {valid}"
        ) from exc


def calculate_transfer_buffer(
    transfer_profile: str | TransferProfile,
    base_transfer_mins: float = DEFAULT_BASE_TRANSFER_MINS,
) -> tuple[float, float]:
    """Compute total transfer buffer = base junction transfer time + profile modifier.

    Returns:
        (total_buffer_mins, profile_modifier_mins)
    """
    if base_transfer_mins < 0:
        raise ValueError("base_transfer_mins cannot be negative")
    parsed_profile = _parse_profile(transfer_profile)
    modifier = float(PROFILE_BUFFER_MODIFIERS_MINS[parsed_profile])
    return float(base_transfer_mins) + modifier, modifier


def calculate_staleness(
    last_ping_timestamp: datetime,
    now: datetime,
) -> tuple[float, float, TelemetryConfidence]:
    """Compute telemetry age, staleness penalty, and confidence label.

    Rules (SPEC.md):
      - telemetry_age_mins <= 15: penalty = 0, confidence = HIGH
      - 15 < telemetry_age_mins <= 45: penalty = min(45, (age - 15) * 0.75), confidence = DEGRADED
      - telemetry_age_mins > 45: penalty = min(45, (age - 15) * 0.75), confidence = STALE
    """
    ping_dt = _normalize_dt(last_ping_timestamp)
    now_dt = _normalize_dt(now)
    age_mins = max(0.0, (now_dt - ping_dt).total_seconds() / 60.0)

    if age_mins <= STALENESS_GRACE_MINS:
        return age_mins, 0.0, TelemetryConfidence.HIGH

    penalty = min(
        STALENESS_PENALTY_CAP_MINS,
        (age_mins - STALENESS_GRACE_MINS) * STALENESS_PENALTY_RATE,
    )
    confidence = (
        TelemetryConfidence.DEGRADED
        if age_mins <= STALE_CONFIDENCE_THRESHOLD_MINS
        else TelemetryConfidence.STALE
    )
    return age_mins, penalty, confidence


def classify_risk(margin_mins: float) -> RiskState:
    """Classify connection risk from margin in minutes."""
    if margin_mins >= SAFE_MARGIN_THRESHOLD_MINS:
        return RiskState.SAFE
    if margin_mins >= 0.0:
        return RiskState.AT_RISK
    return RiskState.MISSED


def evaluate_notification_transition(
    current_state: RiskState,
    margin_mins: float,
    last_notified_state: Optional[str | RiskState],
) -> NotificationDecision:
    """Apply stateful debouncing and recovery hysteresis to prevent alert spam.

    Triggers an alert ONLY when:
      - First evaluation starts in AT_RISK or MISSED (INITIAL_RISK), OR
      - State worsens (SAFE -> AT_RISK, SAFE -> MISSED, AT_RISK -> MISSED), OR
      - State recovers to SAFE with margin_mins >= +25 min (5-minute hysteresis band).
    Never fires duplicate notifications if the state has not meaningfully changed.
    """
    prev = _parse_risk_state(last_notified_state)

    if prev is None:
        if current_state == RiskState.SAFE:
            return NotificationDecision(
                should_notify=False,
                reason=None,
                previous_notified_state=None,
                new_notified_state=RiskState.SAFE,
            )
        return NotificationDecision(
            should_notify=True,
            reason=NotificationReason.INITIAL_RISK,
            previous_notified_state=None,
            new_notified_state=current_state,
        )

    if current_state == prev:
        return NotificationDecision(
            should_notify=False,
            reason=None,
            previous_notified_state=prev,
            new_notified_state=prev,
        )

    if _RISK_SEVERITY[current_state] > _RISK_SEVERITY[prev]:
        return NotificationDecision(
            should_notify=True,
            reason=NotificationReason.WORSENED,
            previous_notified_state=prev,
            new_notified_state=current_state,
        )

    # Improvement branch (current_state is less severe than prev)
    if current_state == RiskState.SAFE:
        if margin_mins >= RECOVERY_HYSTERESIS_THRESHOLD_MINS:
            return NotificationDecision(
                should_notify=True,
                reason=NotificationReason.RECOVERED,
                previous_notified_state=prev,
                new_notified_state=RiskState.SAFE,
            )
        # Inside the 20..25 min hysteresis deadband: hold previous notified state
        return NotificationDecision(
            should_notify=False,
            reason=None,
            previous_notified_state=prev,
            new_notified_state=prev,
        )

    # Partial improvement (e.g., MISSED -> AT_RISK): still not safe; hold prev
    return NotificationDecision(
        should_notify=False,
        reason=None,
        previous_notified_state=prev,
        new_notified_state=prev,
    )


def _resolve_departure_datetime(
    departure_str: str,
    reference_dt: datetime,
) -> datetime:
    """Parse a fallback departure time ('HH:MM' or ISO-8601) into an aware datetime.

    Daily timetable strings ('HH:MM') that fall earlier than `reference_dt` on the
    same calendar date roll over to the next service day (+1 day), handling
    cross-midnight connections cleanly. Explicit ISO-8601 timestamps keep their date.
    """
    raw = departure_str.strip()
    if len(raw) == 5 and raw[2] == ":":
        hour, minute = int(raw[:2]), int(raw[3:])
        candidate = datetime.combine(
            reference_dt.date(),
            time(hour=hour, minute=minute),
            tzinfo=reference_dt.tzinfo,
        )
        if candidate < reference_dt:
            candidate += timedelta(days=1)
        return candidate
    parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=reference_dt.tzinfo)
    return parsed


def select_reachable_fallbacks(
    risk_state: RiskState,
    earliest_reachable_departure: datetime,
    candidate_fallbacks: Sequence[FallbackRoute],
    route_key: Optional[str] = None,
    limit: int = 2,
) -> list[FallbackRoute]:
    """Return up to `limit` reachable fallback services when AT_RISK or MISSED."""
    if risk_state == RiskState.SAFE or limit <= 0:
        return []

    ref_dt = _normalize_dt(earliest_reachable_departure)
    normalized_key = route_key.strip().upper() if route_key else None

    reachable: list[tuple[datetime, FallbackRoute]] = []
    for route in candidate_fallbacks:
        if normalized_key and route.route_key.strip().upper() != normalized_key:
            continue
        dep_dt = _resolve_departure_datetime(route.departure_time, ref_dt)
        if dep_dt >= ref_dt:
            reachable.append((dep_dt, route))

    reachable.sort(key=lambda item: item[0])
    return [route for _, route in reachable[:limit]]


def evaluate_connection(trip: TripEvaluationInput) -> EvaluationResult:
    """Run the full Fog Mode evaluation pipeline for a two-leg connection."""
    leg1_sched_arr = _normalize_dt(trip.leg1_scheduled_arrival)
    leg2_sched_dep = _normalize_dt(trip.leg2_scheduled_departure)

    transfer_buffer_mins, profile_modifier_mins = calculate_transfer_buffer(
        trip.transfer_profile,
        base_transfer_mins=trip.base_transfer_mins,
    )

    telemetry_age_mins, staleness_penalty_mins, telemetry_confidence = (
        calculate_staleness(trip.last_ping_timestamp, trip.now)
    )

    effective_arrival = leg1_sched_arr + timedelta(
        minutes=trip.leg1_reported_delay_mins + staleness_penalty_mins
    )
    earliest_reachable_departure = effective_arrival + timedelta(
        minutes=transfer_buffer_mins
    )
    margin_mins = (
        (leg2_sched_dep - effective_arrival).total_seconds() / 60.0
    ) - transfer_buffer_mins

    risk_state = classify_risk(margin_mins)

    notification = evaluate_notification_transition(
        current_state=risk_state,
        margin_mins=margin_mins,
        last_notified_state=trip.last_notified_state,
    )

    fallbacks = select_reachable_fallbacks(
        risk_state=risk_state,
        earliest_reachable_departure=earliest_reachable_departure,
        candidate_fallbacks=trip.candidate_fallbacks,
        route_key=trip.route_key,
        limit=2,
    )

    return EvaluationResult(
        risk_state=risk_state,
        margin_mins=margin_mins,
        effective_arrival=effective_arrival,
        earliest_reachable_departure=earliest_reachable_departure,
        transfer_buffer_mins=transfer_buffer_mins,
        base_transfer_mins=float(trip.base_transfer_mins),
        profile_modifier_mins=profile_modifier_mins,
        reported_delay_mins=float(trip.leg1_reported_delay_mins),
        telemetry_age_mins=telemetry_age_mins,
        staleness_penalty_mins=staleness_penalty_mins,
        telemetry_confidence=telemetry_confidence,
        notification=notification,
        fallbacks=fallbacks,
    )
