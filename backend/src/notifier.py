"""Amazon SNS alert formatter and publisher with offline DRY_RUN support."""

from __future__ import annotations

import logging
import os
from typing import Any, Mapping, Optional

import boto3

try:
    from .engine import EvaluationResult, RiskState
    from .telemetry import IST
except ImportError:  # pragma: no cover - Lambda flat-directory import support
    from engine import EvaluationResult, RiskState  # type: ignore[no-redef]
    from telemetry import IST  # type: ignore[no-redef]

logger = logging.getLogger(__name__)


def _fmt_num(value: float, *, signed: bool = False) -> str:
    rounded = round(float(value), 1)
    if abs(rounded) < 0.05:
        return "0"
    is_whole = abs(rounded - round(rounded)) < 0.001
    text = str(int(round(rounded))) if is_whole else f"{rounded:.1f}"
    if signed and rounded > 0:
        return f"+{text}"
    return text


def _fmt_ist_email_time(dt: Any) -> str:
    ist_dt = dt.astimezone(IST)
    hour_12 = ist_dt.hour % 12 or 12
    ampm = "PM" if ist_dt.hour >= 12 else "AM"
    return f"{hour_12}:{ist_dt.minute:02d} {ampm} IST, {ist_dt.day} {ist_dt.strftime('%b')}"


def format_alert_subject(trip_id: str, evaluation: EvaluationResult) -> str:
    """Build a concise SNS email subject (<= 100 chars per SNS limit)."""
    prev = evaluation.notification.previous_notified_state
    prev_label = prev.value if prev else "NEW"
    curr_label = evaluation.risk_state.value
    subject = f"[Fog Mode] {curr_label}: Trip {trip_id} ({prev_label} -> {curr_label})"
    return subject[:100]


def format_alert_message(
    trip: Mapping[str, Any],
    evaluation: EvaluationResult,
    *,
    agent_brief: Optional[Mapping[str, Any]] = None,
) -> str:
    """Format a concise, readable alert with IST times, clean integers, and Rescue Brief."""
    trip_id = str(trip.get("trip_id", "unknown"))
    leg1 = str(trip.get("leg1_train", "Leg 1"))
    leg2 = str(trip.get("leg2_train", "Leg 2"))
    junction = str(trip.get("junction_code", "JCT"))
    destination = str(trip.get("destination_code", "DEST"))

    prev = evaluation.notification.previous_notified_state
    prev_label = prev.value if prev else "NEW"
    curr_label = evaluation.risk_state.value
    reason = (
        evaluation.notification.reason.value
        if evaluation.notification.reason
        else "UPDATE"
    )

    trip_type = str(trip.get("trip_type") or "CONNECTION").upper()
    route_line = (
        f"Route: Direct Train {leg2} ({junction} -> {destination})"
        if trip_type == "DIRECT"
        else f"Route: Train {leg1} -> {junction} -> Train {leg2} ({destination})"
    )

    lines = [
        f"Fog Mode Alert — Trip {trip_id}",
        route_line,
        f"State Transition: {prev_label} -> {curr_label} ({reason})",
        "",
        "Margin Breakdown:",
        f"  - Net Margin: {_fmt_num(evaluation.margin_mins, signed=True)} min",
        f"  - Reported Delay: {_fmt_num(evaluation.reported_delay_mins, signed=True)} min",
        (
            f"  - Staleness Penalty: {_fmt_num(evaluation.staleness_penalty_mins, signed=True)} min "
            f"(ping age {_fmt_num(evaluation.telemetry_age_mins)}m, "
            f"confidence: {evaluation.telemetry_confidence.value})"
        ),
        (
            f"  - Transfer Buffer: {_fmt_num(evaluation.transfer_buffer_mins)} min "
            f"(base {_fmt_num(evaluation.base_transfer_mins)}m + profile "
            f"{_fmt_num(evaluation.profile_modifier_mins)}m)"
        ),
        f"  - Effective Arrival: {_fmt_ist_email_time(evaluation.effective_arrival)}",
    ]

    if evaluation.risk_state in (RiskState.AT_RISK, RiskState.MISSED):
        lines.append("")
        lines.append("Next Reachable Fallbacks:")
        if evaluation.fallbacks:
            for idx, fb in enumerate(evaluation.fallbacks[:2], start=1):
                lines.append(
                    f"  {idx}. [{fb.mode}] {fb.departure_time} — {fb.service_name} "
                    f"({fb.duration_mins}m) | {fb.station_note}"
                )
        else:
            lines.append("  No curated fallback services found for this corridor.")

        brief = agent_brief or trip.get("agent_brief")
        if isinstance(brief, Mapping):
            conns = brief.get("next_connections") or []
            boards = brief.get("boarding_points") or []
            if conns or boards:
                lines.append("")
                lines.append("Rescue Brief:")
                if conns:
                    top = conns[0]
                    fare = top.get("indicative_fare") or {}
                    fare_txt = (
                        f" | Est. ₹{fare['min_inr']}-₹{fare['max_inr']} ({fare.get('classes_label', '')})"
                        if fare.get("min_inr") is not None
                        else ""
                    )
                    lines.append(
                        f"  - Next Train: {top['train_number']} {top['train_name']} "
                        f"({top.get('departure_label', '')}, {top.get('date_label', '')}){fare_txt}"
                    )
                if boards:
                    p = boards[0]
                    pf = f" PF {p['platform']}" if p.get("platform") else ""
                    lines.append(f"  - Boarding Point: {p['name']} ({p['code']}){pf}")

    return "\n".join(lines)


class AlertNotifier:
    """Publishes connection risk alerts to Amazon SNS, or runs in DRY_RUN offline."""

    def __init__(
        self,
        *,
        topic_arn: Optional[str] = None,
        sns_client: Any = None,
    ) -> None:
        self._topic_arn = (
            topic_arn
            if topic_arn is not None
            else os.environ.get("SNS_TOPIC_ARN", "").strip()
        )
        self._sns_client = sns_client

    @property
    def dry_run(self) -> bool:
        return not bool(self._topic_arn)

    @property
    def sns_client(self) -> Any:
        if self._sns_client is None:
            self._sns_client = boto3.client("sns")
        return self._sns_client

    def subscribe_email(self, email: str) -> dict[str, Any]:
        """Optionally subscribe a passenger email to the SNS topic for demo alerts."""
        cleaned = email.strip()
        if not cleaned:
            return {"subscribed": False, "dry_run": self.dry_run, "reason": "empty_email"}
        if self.dry_run:
            logger.info("[DRY_RUN] Skipping SNS email subscribe for %s", cleaned)
            return {
                "subscribed": False,
                "dry_run": True,
                "email": cleaned,
                "subscription_arn": "DRY_RUN",
            }
        resp = self.sns_client.subscribe(
            TopicArn=self._topic_arn,
            Protocol="email",
            Endpoint=cleaned,
            ReturnSubscriptionArn=True,
        )
        return {
            "subscribed": True,
            "dry_run": False,
            "email": cleaned,
            "subscription_arn": resp.get("SubscriptionArn"),
        }

    def publish_transition_alert(
        self,
        trip: Mapping[str, Any],
        evaluation: EvaluationResult,
    ) -> dict[str, Any]:
        """Publish an SNS alert when `evaluation.notification.should_notify` is True."""
        trip_id = str(trip.get("trip_id", "unknown"))
        if not evaluation.notification.should_notify:
            return {
                "sent": False,
                "dry_run": self.dry_run,
                "reason": "no_transition",
                "message_id": None,
            }

        subject = format_alert_subject(trip_id, evaluation)
        message = format_alert_message(trip, evaluation)

        if self.dry_run:
            logger.info("[DRY_RUN] SNS Alert suppressed (no SNS_TOPIC_ARN):\n%s\n%s", subject, message)
            return {
                "sent": False,
                "dry_run": True,
                "message_id": f"dry-run-{trip_id}",
                "subject": subject,
                "message": message,
            }

        resp = self.sns_client.publish(
            TopicArn=self._topic_arn,
            Subject=subject,
            Message=message,
        )
        return {
            "sent": True,
            "dry_run": False,
            "message_id": resp.get("MessageId"),
            "subject": subject,
            "message": message,
        }
