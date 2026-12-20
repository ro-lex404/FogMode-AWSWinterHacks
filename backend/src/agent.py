"""Hybrid Rescue & Support Agent orchestrator (Bedrock -> Gemini -> Deterministic).

Strictly PII-free context: strips user_email, trip_id, and raw user_lat/user_lng
before invoking any external LLM synthesizer.
"""

from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from typing import Any, Callable, Mapping, Optional
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import boto3
from botocore.config import Config as BotoConfig

try:
    from .agent_tools import (
        estimate_indicative_fare,
        find_nearest_boarding_points,
        find_next_connections,
        search_platform_faq,
    )
    from .telemetry import IST
except ImportError:  # pragma: no cover - flat Lambda import fallback
    from agent_tools import (  # type: ignore[no-redef]
        estimate_indicative_fare,
        find_nearest_boarding_points,
        find_next_connections,
        search_platform_faq,
    )
    from telemetry import IST  # type: ignore[no-redef]

logger = logging.getLogger(__name__)

DEFAULT_BEDROCK_REGION = "ap-south-1"
DEFAULT_BEDROCK_MODEL_ID = "apac.amazon.nova-micro-v1:0"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
GEMINI_ENDPOINT_TEMPLATE = (
    "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
)

SYSTEM_PROMPT = (
    "You are Fog Mode's concise railway rescue assistant. "
    "Use ONLY the grounded JSON facts provided below. "
    "NEVER invent train numbers, departure times, platform numbers, seat availability, or fares. "
    "Clearly label any fare range as an indicative estimate. "
    "Respond in 2 to 3 crisp, calm, helpful sentences."
)

GeminiPostFn = Callable[[str, Mapping[str, str], Mapping[str, Any], float], Mapping[str, Any]]


def _default_gemini_post(
    url: str,
    headers: Mapping[str, str],
    body: Mapping[str, Any],
    timeout_secs: float,
) -> Mapping[str, Any]:
    req_headers = {"Content-Type": "application/json", **headers}
    req = Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers=req_headers,
        method="POST",
    )
    with urlopen(req, timeout=timeout_secs) as resp:
        status_code = getattr(resp, "status", 200)
        if status_code >= 400:
            raise HTTPError(url, status_code, "HTTP error", hdrs=None, fp=None)
        payload = json.loads(resp.read().decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("Expected JSON object from Gemini API")
        return payload


def _parse_iso_ist(raw: Optional[str], fallback: datetime) -> datetime:
    if not raw:
        return fallback.astimezone(IST)
    try:
        dt = datetime.fromisoformat(str(raw).strip().replace("Z", "+00:00"))
    except ValueError:
        return fallback.astimezone(IST)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=IST)
    return dt.astimezone(IST)


_GREETING_WORDS = {"hi", "hello", "hey", "hii", "hola", "namaste", "help", "yo", "sup"}
_TRIP_SPECIFIC_KEYWORDS = (
    "cheapest",
    "next train",
    "backup train",
    "nearest",
    "alternate station",
    "boarding point",
    "my spare",
    "spare time",
    "my delay",
    "my train",
    "my connection",
)


def _is_greeting(question: Optional[str]) -> bool:
    if not question:
        return False
    cleaned = question.strip().lower().strip("!?., ")
    return cleaned in _GREETING_WORDS or cleaned.startswith(
        ("hi ", "hello ", "hey ", "good morning", "good evening", "good afternoon")
    )


def _is_trip_specific(question: Optional[str]) -> bool:
    if not question:
        return False
    q = question.strip().lower()
    return any(kw in q for kw in _TRIP_SPECIFIC_KEYWORDS)


def _deterministic_synthesize(
    context: Mapping[str, Any],
    question: Optional[str] = None,
) -> str:
    junction = str(context.get("junction_code") or "")
    dest = str(context.get("destination_code") or "")
    has_trip = bool(junction and dest)

    if _is_greeting(question):
        if has_trip:
            return (
                f"Hi! I'm monitoring your {junction} → {dest} connection. "
                "Ask me about backup trains, indicative fares, your transfer buffer, or nearest boarding stations."
            )
        return (
            "Hi! I'm Fog Mode, your winter train connection assistant. "
            "Pick a route under Check Your Connection, paste an IRCTC SMS, or click Launch Winter Fog Demo to get started."
        )

    if question and context.get("faq_used") and not _is_trip_specific(question):
        return str(context["faq_used"][0]["answer"])

    if not has_trip:
        if context.get("faq_used"):
            return str(context["faq_used"][0]["answer"])
        if _is_trip_specific(question):
            return (
                "No trip is active yet, so I can't check specific backup trains or spare time. "
                "Select a route under Check Your Connection, paste an IRCTC SMS, or click Launch Winter Fog Demo first."
            )
        return (
            "I can explain how Fog Mode works (transfer buffers, signal uncertainty, hysteresis alerts, and indicative fares). "
            "To get live backup train recommendations, start monitoring a trip under Check Your Connection."
        )

    if question and context.get("faq_used"):
        top_faq = context["faq_used"][0]
        return str(top_faq["answer"])

    risk = context.get("risk", {})
    status = str(risk.get("state") or "INFO")
    delay = risk.get("delay_minutes")
    junction = str(context.get("junction_code") or "")
    dest = str(context.get("destination_code") or "")

    parts: list[str] = []
    if status in ("AT_RISK", "MISSED") or (isinstance(delay, (int, float)) and delay > 0):
        margin = risk.get("margin_mins")
        margin_txt = f"{int(round(margin)):+d} min spare" if isinstance(margin, (int, float)) else ""
        delay_txt = f"{int(round(delay))} min delay" if isinstance(delay, (int, float)) else "delay reported"
        parts.append(
            f"Your {junction} -> {dest} connection is {status} ({delay_txt}"
            f"{', ' + margin_txt if margin_txt else ''})."
        )
    else:
        parts.append(f"Here is your grounded rescue summary for {junction} -> {dest}.")

    conns = context.get("next_connections") or []
    if conns:
        top = conns[0]
        fare = top.get("indicative_fare") or {}
        fare_txt = (
            f" (approx. ₹{fare['min_inr']}-₹{fare['max_inr']} {fare.get('classes_label', '')} indicative)"
            if fare.get("min_inr") is not None
            else ""
        )
        parts.append(
            f"Closest catchable train is {top['train_number']} {top['train_name']} departing "
            f"{top['departure_label']} on {top['date_label']}{fare_txt}."
        )
    else:
        parts.append(
            "No curated train matches were found in the current window—check IRCTC/ConfirmTkt or redBus for live availability."
        )

    boards = context.get("boarding_points") or []
    if boards:
        primary = boards[0]
        pf = f" (PF {primary['platform']})" if primary.get("platform") else ""
        alt = (
            f"; nearby alternative: {boards[1]['name']} ({boards[1]['code']}, {boards[1]['distance_km']} km)"
            if len(boards) > 1
            else ""
        )
        parts.append(f"Primary boarding hub: {primary['name']} ({primary['code']}){pf}{alt}.")

    return " ".join(parts)


def _call_bedrock(
    context: Mapping[str, Any],
    question: Optional[str],
    *,
    bedrock_client: Any = None,
) -> str:
    region = os.environ.get("BEDROCK_REGION", DEFAULT_BEDROCK_REGION).strip()
    model_id = os.environ.get("BEDROCK_MODEL_ID", DEFAULT_BEDROCK_MODEL_ID).strip()
    client = bedrock_client or boto3.client(
        "bedrock-runtime",
        region_name=region,
        config=BotoConfig(connect_timeout=3, read_timeout=5, retries={"max_attempts": 1}),
    )
    user_prompt = json.dumps(
        {
            "question": question or "Provide a crisp 2-3 sentence rescue brief.",
            "facts": context,
        },
        ensure_ascii=False,
    )
    resp = client.converse(
        modelId=model_id,
        system=[{"text": SYSTEM_PROMPT}],
        messages=[{"role": "user", "content": [{"text": user_prompt}]}],
        inferenceConfig={"temperature": 0.2, "maxTokens": 280},
    )
    content = (((resp.get("output") or {}).get("message") or {}).get("content")) or []
    text = "".join(str(block.get("text") or "") for block in content).strip()
    if not text:
        raise ValueError("Empty response from Bedrock")
    return text


def _call_gemini(
    context: Mapping[str, Any],
    question: Optional[str],
    *,
    api_key: str,
    model: str,
    post_fn: Optional[GeminiPostFn] = None,
) -> str:
    url = GEMINI_ENDPOINT_TEMPLATE.format(model=model)
    user_prompt = json.dumps(
        {
            "question": question or "Provide a crisp 2-3 sentence rescue brief.",
            "facts": context,
        },
        ensure_ascii=False,
    )
    body = {
        "system_instruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {"temperature": 0.2, "maxOutputTokens": 350},
    }
    sender = post_fn or _default_gemini_post
    try:
        resp = sender(url, {"x-goog-api-key": api_key}, body, 6.0)
    except HTTPError as exc:
        err_snippet = ""
        try:
            err_body = exc.read()
            if err_body:
                err_snippet = err_body.decode("utf-8", errors="ignore")[:240]
        except Exception:
            pass
        # Never log the API key
        safe_msg = err_snippet.replace(api_key, "[REDACTED]") if api_key else err_snippet
        logger.warning(
            "Gemini API HTTP %s (%s): %s", exc.code, exc.reason, safe_msg
        )
        raise
    except Exception as exc:
        safe_exc = str(exc).replace(api_key, "[REDACTED]") if api_key else str(exc)
        logger.warning("Gemini API request failed: %s", safe_exc)
        raise
    candidates = resp.get("candidates") or []
    if not candidates:
        raise ValueError("Gemini response missing candidates")
    parts = ((candidates[0].get("content") or {}).get("parts")) or []
    text = "".join(str(p.get("text") or "") for p in parts).strip()
    if not text:
        raise ValueError("Empty response from Gemini")
    return text


def build_rescue_brief(
    trip: Mapping[str, Any],
    *,
    mode: str = "LIVE",
    user_lat: Optional[float] = None,
    user_lng: Optional[float] = None,
    question: Optional[str] = None,
    include_live_lookup: bool = False,
    now: Optional[datetime] = None,
    shared_cache: Any = None,
    http_fetcher: Any = None,
    bedrock_client: Any = None,
    gemini_post_fn: Optional[GeminiPostFn] = None,
) -> dict[str, Any]:
    """Run all grounded deterministic tools and synthesize via Bedrock -> Gemini -> Fallback."""
    ref_now = (now or datetime.now(timezone.utc)).astimezone(IST)
    junction_code = str(trip.get("junction_code") or "").strip().upper()
    destination_code = str(trip.get("destination_code") or "").strip().upper()

    last_eval = trip.get("last_evaluation") or {}
    trigger_state = str(
        last_eval.get("risk_state") or trip.get("current_state") or "ON_DEMAND"
    ).upper()

    earliest_iso = last_eval.get("earliest_reachable_departure") or trip.get(
        "earliest_iso"
    )
    trip_earliest_dt = _parse_iso_ist(earliest_iso, ref_now)
    normalized_mode = str(mode).strip().upper()
    # In LIVE mode, never suggest trains from past dates or hours that already departed.
    # In REPLAY mode, keep anchored deterministically to the simulated trip timestamp.
    earliest_dt = (
        max(trip_earliest_dt, ref_now) if normalized_mode == "LIVE" else trip_earliest_dt
    )

    exclude_trains = [
        str(t).strip()
        for t in (trip.get("leg1_train"), trip.get("leg2_train"))
        if t
    ]

    allow_live = bool(include_live_lookup) and str(mode).strip().upper() == "LIVE"

    # 1. Execute grounded tools first
    connections = find_next_connections(
        junction_code,
        destination_code,
        earliest_dt,
        exclude_trains=exclude_trains,
        allow_live=allow_live,
        limit=3,
        shared_cache=shared_cache,
        http_fetcher=http_fetcher,
    ) if (junction_code and destination_code) else []

    for conn in connections:
        conn["indicative_fare"] = estimate_indicative_fare(
            float(conn.get("distance_km") or 0.0),
            str(conn.get("train_type") or "Mail/Express"),
        )

    live_platform: Optional[str] = None
    for fb in last_eval.get("fallbacks") or []:
        if isinstance(fb, Mapping) and fb.get("platform"):
            live_platform = str(fb["platform"])
            break

    boarding_points = (
        find_nearest_boarding_points(
            junction_code,
            user_lat=user_lat,
            user_lng=user_lng,
            live_platform=live_platform,
            limit=3,
        )
        if junction_code
        else []
    )

    faq_used = search_platform_faq(question) if question else []

    # 2. Strictly sanitized, PII-free context (NO user_email, NO trip_id, NO raw lat/lng or maps_url containing coords)
    sanitized_boarding_points = [
        {k: v for k, v in bp.items() if k != "maps_url"}
        for bp in boarding_points
    ]
    sanitized_context: dict[str, Any] = {
        "junction_code": junction_code,
        "destination_code": destination_code,
        "risk": {
            "state": trigger_state,
            "margin_mins": last_eval.get("margin_mins", trip.get("margin_mins")),
            "delay_minutes": last_eval.get("reported_delay_mins"),
            "staleness_penalty_mins": last_eval.get("staleness_penalty_mins"),
            "telemetry_confidence": last_eval.get(
                "telemetry_confidence", trip.get("telemetry_confidence")
            ),
        },
        "next_connections": connections,
        "boarding_points": sanitized_boarding_points,
        "faq_used": faq_used,
    }

    # Fast-path deterministic response for greetings or trip-specific asks with no active trip
    has_trip = bool(junction_code and destination_code)
    if _is_greeting(question) or (not has_trip and _is_trip_specific(question)):
        return {
            "trigger_state": "NO_TRIP" if not has_trip else trigger_state,
            "synthesizer": "DETERMINISTIC_FALLBACK",
            "summary": _deterministic_synthesize(sanitized_context, question=question),
            "next_connections": [],
            "boarding_points": [],
            "faq_used": faq_used,
            "generated_at": ref_now.isoformat(),
        }

    # 3. Synthesizer chain: Bedrock -> Gemini REST -> Deterministic
    summary: Optional[str] = None
    synthesizer = "DETERMINISTIC_FALLBACK"

    bedrock_enabled = os.environ.get("BEDROCK_ENABLED", "false").strip().lower() == "true"
    if bedrock_enabled:
        try:
            summary = _call_bedrock(
                sanitized_context, question, bedrock_client=bedrock_client
            )
            synthesizer = "BEDROCK_NOVA_MICRO"
        except Exception as exc:
            logger.warning("Bedrock synthesizer failed, falling through: %s", exc)

    if summary is None:
        gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if gemini_key:
            gemini_model = (
                os.environ.get("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip()
                or DEFAULT_GEMINI_MODEL
            )
            try:
                summary = _call_gemini(
                    sanitized_context,
                    question,
                    api_key=gemini_key,
                    model=gemini_model,
                    post_fn=gemini_post_fn,
                )
                synthesizer = "GEMINI_FLASH_LITE"
            except (HTTPError, URLError, TimeoutError, ValueError, OSError, KeyError) as exc:
                logger.warning("Gemini synthesizer failed, falling back deterministically: %s", exc)

    if summary is None:
        summary = _deterministic_synthesize(sanitized_context, question=question)
        synthesizer = "DETERMINISTIC_FALLBACK"

    return {
        "trigger_state": trigger_state,
        "synthesizer": synthesizer,
        "summary": summary,
        "next_connections": connections,
        "boarding_points": boarding_points,
        "faq_used": faq_used,
        "generated_at": ref_now.isoformat(),
    }
