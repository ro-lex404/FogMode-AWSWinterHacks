"""Amazon SNS alert formatter and publisher with offline DRY_RUN support."""

from __future__ import annotations

import logging
import os
from typing import Any, Mapping, Optional

import boto3

try:
    from .engine import EvaluationResult, RiskState
except ImportError:  # pragma: no cover - Lambda flat-directory import support
    from engine import EvaluationResult, RiskState  # type: ignore[no-redef]

logger = logging.getLogger(__name__)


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
) -> str:
    """Format a concise, readable alert with margin breakdown and next 2 fallbacks."""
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

    lines = [
        f"Fog Mode Alert — Trip {trip_id}",
        f"Route: Train {leg1} -> {junction} -> Train {leg2} ({destination})",
        f"State Transition: {prev_label} -> {curr_label} ({reason})",
        "",
        "Margin Breakdown:",
        f"  - Net Margin: {evaluation.margin_mins:+.1f} min",
        f"  - Reported Delay: +{evaluation.reported_delay_mins:.1f} min",
        (
            f"  - Staleness Penalty: +{evaluation.staleness_penalty_mins:.1f} min "
            f"(ping age {evaluation.telemetry_age_mins:.0f}m, "
            f"confidence: {evaluation.telemetry_confidence.value})"
        ),
        (
            f"  - Transfer Buffer: {evaluation.transfer_buffer_mins:.0f} min "
            f"(base {evaluation.base_transfer_mins:.0f}m + profile "
            f"{evaluation.profile_modifier_mins:.0f}m)"
        ),
        f"  - Effective Arrival: {evaluation.effective_arrival.isoformat()}",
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
