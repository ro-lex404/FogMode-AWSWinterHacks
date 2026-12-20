"""Four grounded, deterministic tools for the Fog Mode Rescue & Support Agent.

All functions avoid fabricated schedules/fares and never call the paid /fare API.
"""

from __future__ import annotations

import json
import math
from datetime import datetime, time, timedelta
from pathlib import Path
from typing import Any, Mapping, Optional, Sequence
from urllib.parse import urlencode

try:
    from .telemetry import IST, fetch_trains_between
except ImportError:  # pragma: no cover - flat Lambda import fallback
    from telemetry import IST, fetch_trains_between  # type: ignore[no-redef]

DEFAULT_STATIONS_PATH = (
    Path(__file__).resolve().parent.parent / "data" / "stations.json"
)

_WEEKDAY_ABBR = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")

_STATIONS_CACHE: Optional[list[dict[str, Any]]] = None

PLATFORM_FAQS: list[dict[str, Any]] = [
    {
        "id": "how_it_works",
        "keywords": ("fog mode", "purpose", "connection", "risk", "safe", "at_risk", "missed"),
        "question": "How does Fog Mode work?",
        "answer": (
            "Fog Mode monitors two-leg train connections (Train A -> Junction -> Train B). "
            "Instead of showing raw delay alone, it combines reported delay, a signal uncertainty "
            "buffer when GPS goes stale, and your personal transfer buffer to classify the connection "
            "as SAFE (>= 20 min spare), AT_RISK (0-19 min), or MISSED (< 0 min)."
        ),
    },
    {
        "id": "planning_modes",
        "keywords": ("plan by destination", "ticket", "sms", "irctc", "paste", "tab"),
        "question": "What is the difference between Plan by Destination and I Have a Ticket?",
        "answer": (
            "Plan by Destination lets you pick a starting/junction station, final destination, and "
            "traveller profile without typing train numbers. I Have a Ticket includes the client-side "
            "Paste IRCTC SMS parser to auto-fill train numbers, junction, and times."
        ),
    },
    {
        "id": "transfer_buffers",
        "keywords": ("buffer", "profile", "solo", "family", "luggage", "wheelchair", "elderly", "cab"),
        "question": "How are dynamic transfer buffers calculated?",
        "answer": (
            "Every transfer starts with a 10-minute base junction buffer plus your profile modifier: "
            "solo_light (+10m, 20m total), family_luggage (+25m, 35m total), elderly_wheelchair "
            "(+35m, 45m total), or inter_station_cab (+50m, 60m total)."
        ),
    },
    {
        "id": "staleness_penalty",
        "keywords": ("stale", "staleness", "penalty", "signal", "uncertainty", "ping", "gps", "dropout"),
        "question": "What is the staleness penalty / Signal Uncertainty Buffer?",
        "answer": (
            "If the last GPS/NTES ping is <= 15 minutes old, the penalty is 0 min (HIGH confidence). "
            "Past 15 minutes, Fog Mode adds min(45, (age_mins - 15) * 0.75) minutes as a safety buffer "
            "(DEGRADED for 15-45m, STALE past 45m)."
        ),
    },
    {
        "id": "hysteresis",
        "keywords": ("alert", "spam", "hysteresis", "debounce", "duplicate", "email", "sns", "recovery"),
        "question": "Why didn't I get another email alert?",
        "answer": (
            "Fog Mode uses stateful debouncing and a 5-minute recovery hysteresis band to prevent alert "
            "spam. Amazon SNS fires only when risk worsens (SAFE -> AT_RISK -> MISSED) or recovers back "
            "to SAFE with at least +25 min spare margin."
        ),
    },
    {
        "id": "live_vs_replay",
        "keywords": ("live", "replay", "simulator", "demo", "railradar", "quota", "cache"),
        "question": "What is the difference between LIVE and REPLAY mode?",
        "answer": (
            "REPLAY mode runs a deterministic 5-stage winter fog timeline with zero external API calls. "
            "LIVE mode queries RailRadar on-demand (falling back to Lokox/cache/replay) with a 15-minute "
            "station cache and 24-hour between-trains cache to protect the free-tier API quota."
        ),
    },
    {
        "id": "indicative_fares",
        "keywords": ("fare", "price", "cost", "rupee", "inr", "ticket price", "estimate"),
        "question": "Why are fares shown as indicative estimates?",
        "answer": (
            "Live RailRadar fare lookups are not included on the free API tier, so Fog Mode computes "
            "deterministic indicative INR ranges from route distance and train type (e.g., Vande Bharat, "
            "Shatabdi, Superfast, Passenger). Always confirm live fares on IRCTC or ConfirmTkt."
        ),
    },
    {
        "id": "rescue_hub",
        "keywords": ("hotel", "stay", "rescue", "bus", "redbus", "confirmtkt", "booking", "redirect", "maps"),
        "question": "How does the Rescue Hub help if my train is delayed?",
        "answer": (
            "When a connection is AT_RISK or MISSED, the Rescue Hub surfaces external links for nearby "
            "hotels (Google Maps, MakeMyTrip, Booking.com, IRCTC Retiring Rooms), alternate road/transit "
            "routes (Google Maps, redBus), and direct booking redirects (IRCTC, ConfirmTkt)."
        ),
    },
]


def _load_stations(stations_path: Path = DEFAULT_STATIONS_PATH) -> list[dict[str, Any]]:
    global _STATIONS_CACHE
    if stations_path == DEFAULT_STATIONS_PATH and _STATIONS_CACHE is not None:
        return _STATIONS_CACHE
    if not stations_path.is_file():
        return []
    data = json.loads(stations_path.read_text(encoding="utf-8"))
    if stations_path == DEFAULT_STATIONS_PATH:
        _STATIONS_CACHE = data
    return data


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _format_ist_label(dt: datetime) -> str:
    ist_dt = dt.astimezone(IST)
    hour_12 = ist_dt.hour % 12 or 12
    ampm = "PM" if ist_dt.hour >= 12 else "AM"
    return f"{hour_12}:{ist_dt.minute:02d} {ampm} IST"


def _format_date_label(dt: datetime) -> str:
    ist_dt = dt.astimezone(IST)
    return ist_dt.strftime("%a, %d %b")


def _parse_hhmm(raw: str) -> Optional[time]:
    cleaned = raw.strip()
    if len(cleaned) != 5 or cleaned[2] != ":":
        return None
    try:
        return time(hour=int(cleaned[:2]), minute=int(cleaned[3:]))
    except ValueError:
        return None


def find_next_connections(
    from_code: str,
    to_code: str,
    earliest_dt_ist: datetime,
    *,
    exclude_trains: Sequence[str] = (),
    allow_live: bool = False,
    limit: int = 3,
    shared_cache: Any = None,
    http_fetcher: Any = None,
    railradar_api_key: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Find the closest catchable trains between two stations across the next 7 days."""
    if limit <= 0:
        return []

    ref_ist = (
        earliest_dt_ist.replace(tzinfo=IST)
        if earliest_dt_ist.tzinfo is None
        else earliest_dt_ist.astimezone(IST)
    )
    excluded = {str(t).strip() for t in exclude_trains if str(t).strip()}

    raw_entries, source_tag = fetch_trains_between(
        from_code,
        to_code,
        allow_live=allow_live,
        shared_cache=shared_cache,
        http_fetcher=http_fetcher,
        railradar_api_key=railradar_api_key,
    )
    if not raw_entries:
        return []

    candidates: list[tuple[datetime, dict[str, Any]]] = []
    start_date = ref_ist.date()

    if source_tag in ("RAILRADAR_BETWEEN", "FIXTURE_BETWEEN"):
        for item in raw_entries:
            train = item.get("train") or {}
            frm = item.get("from") or {}
            to = item.get("to") or {}

            train_num = str(train.get("number") or "").strip()
            if not train_num or train_num in excluded:
                continue

            dep_time = _parse_hhmm(str(frm.get("departure") or ""))
            arr_time = _parse_hhmm(str(to.get("arrival") or ""))
            if dep_time is None or arr_time is None:
                continue

            run_days_raw = train.get("runDays") or []
            run_days = [str(d).strip().lower()[:3] for d in run_days_raw]
            run_day_set = set(run_days) if run_days else set(_WEEKDAY_ABBR)

            from_day = int(frm.get("day") or 1)
            to_day = int(to.get("day") or from_day)
            day_offset = max(0, to_day - from_day)
            # Safety rollover if API reported same day but arrival clock < departure clock
            if day_offset == 0 and arr_time < dep_time:
                day_offset = 1

            distance_km = float(item.get("distance") or 0.0)
            duration_min = int(item.get("duration") or 0)
            total_halts = int(item.get("totalHaltsBetween") or 0)
            train_type = str(train.get("type") or "Mail/Express").strip()
            train_name = str(train.get("name") or f"Train {train_num}").strip()

            for offset in range(0, 8):
                dep_date = start_date + timedelta(days=offset)
                weekday = _WEEKDAY_ABBR[dep_date.weekday()]
                if weekday not in run_day_set:
                    continue
                dep_dt = datetime.combine(dep_date, dep_time, tzinfo=IST)
                if dep_dt < ref_ist:
                    continue
                arr_dt = datetime.combine(
                    dep_date + timedelta(days=day_offset), arr_time, tzinfo=IST
                )
                candidates.append(
                    (
                        dep_dt,
                        {
                            "train_number": train_num,
                            "train_name": train_name,
                            "departure_iso": dep_dt.isoformat(),
                            "arrival_iso": arr_dt.isoformat(),
                            "date_label": _format_date_label(dep_dt),
                            "departure_label": _format_ist_label(dep_dt),
                            "arrival_label": _format_ist_label(arr_dt),
                            "duration_min": duration_min,
                            "distance_km": round(distance_km, 1),
                            "train_type": train_type,
                            "total_halts": total_halts,
                            "run_days": run_days,
                            "source": source_tag,
                        },
                    )
                )
                break  # Only keep earliest catchable run for this train
    else:
        # Curated fallback_routes.json entries (daily "HH:MM")
        for row in raw_entries:
            service_name = str(row.get("service_name") or "").strip()
            train_num = service_name.split(" ", 1)[0].strip()
            if train_num in excluded:
                continue
            dep_time = _parse_hhmm(str(row.get("departure_time") or ""))
            if dep_time is None:
                continue
            duration_min = int(row.get("duration_mins") or 0)
            dep_dt = datetime.combine(start_date, dep_time, tzinfo=IST)
            if dep_dt < ref_ist:
                dep_dt += timedelta(days=1)
            arr_dt = dep_dt + timedelta(minutes=duration_min)
            candidates.append(
                (
                    dep_dt,
                    {
                        "train_number": train_num,
                        "train_name": service_name,
                        "departure_iso": dep_dt.isoformat(),
                        "arrival_iso": arr_dt.isoformat(),
                        "date_label": _format_date_label(dep_dt),
                        "departure_label": _format_ist_label(dep_dt),
                        "arrival_label": _format_ist_label(arr_dt),
                        "duration_min": duration_min,
                        "distance_km": 0.0,
                        "train_type": "Express",
                        "total_halts": 0,
                        "run_days": list(_WEEKDAY_ABBR),
                        "source": "CURATED_FALLBACK",
                    },
                )
            )

    candidates.sort(key=lambda pair: pair[0])
    return [entry for _, entry in candidates[:limit]]


def estimate_indicative_fare(
    distance_km: float,
    train_type: str = "Mail/Express",
) -> dict[str, Any]:
    """Pure deterministic indicative INR fare estimator (never calls HTTP /fare)."""
    dist = max(0.0, float(distance_km or 0.0))
    t_type = (train_type or "").strip().lower()

    if "double decker" in t_type:
        classes_label = "CC"
        base_min, base_max = 180.0, 320.0
        rate_min, rate_max = 1.2, 2.0
    elif "vande bharat" in t_type or "shatabdi" in t_type or "tejas" in t_type:
        classes_label = "CC / EC"
        base_min, base_max = 350.0, 750.0
        rate_min, rate_max = 1.9, 4.1
    elif "rajdhani" in t_type or "duronto" in t_type:
        classes_label = "3A / 2A / 1A"
        base_min, base_max = 450.0, 950.0
        rate_min, rate_max = 2.0, 4.5
    elif "passenger" in t_type or "memu" in t_type or "demu" in t_type:
        classes_label = "General / II"
        base_min, base_max = 15.0, 35.0
        rate_min, rate_max = 0.22, 0.45
    else:
        classes_label = "SL / 3A / 2A"
        base_min, base_max = 140.0, 480.0
        rate_min, rate_max = 0.65, 2.25

    if dist <= 0.0:
        min_inr = int(round(base_min / 10.0) * 10)
        max_inr = int(round(base_max / 10.0) * 10)
    else:
        min_inr = int(round((base_min + dist * rate_min) / 10.0) * 10)
        max_inr = int(round((base_max + dist * rate_max) / 10.0) * 10)

    return {
        "min_inr": min_inr,
        "max_inr": max(max_inr, min_inr + 50),
        "classes_label": classes_label,
        "source": "ESTIMATED_DISTANCE",
        "disclaimer": (
            "Indicative estimate from distance & train type; "
            "confirm live fare on IRCTC/ConfirmTkt."
        ),
    }


def _maps_dir_url(origin_query: str, dest_query: str) -> str:
    params = urlencode(
        {
            "api": "1",
            "origin": origin_query,
            "destination": dest_query,
            "travelmode": "driving",
        }
    )
    return f"https://www.google.com/maps/dir/?{params}"


def find_nearest_boarding_points(
    junction_code: str,
    user_lat: Optional[float] = None,
    user_lng: Optional[float] = None,
    *,
    live_platform: Optional[str] = None,
    limit: int = 3,
    stations_path: Path = DEFAULT_STATIONS_PATH,
) -> list[dict[str, Any]]:
    """Find nearest boarding hubs using Haversine distance over backend/data/stations.json."""
    stations = _load_stations(stations_path)
    j_code = junction_code.strip().upper()
    with_coords = [
        s for s in stations if s.get("lat") is not None and s.get("lng") is not None
    ]

    if user_lat is not None and user_lng is not None:
        scored = []
        for s in with_coords:
            dist = _haversine_km(float(user_lat), float(user_lng), float(s["lat"]), float(s["lng"]))
            is_trip_jct = str(s["code"]).upper() == j_code
            scored.append(
                (
                    dist,
                    {
                        "code": str(s["code"]).upper(),
                        "name": str(s["name"]),
                        "state": str(s.get("state") or ""),
                        "distance_km": round(dist, 1),
                        "is_primary_junction": is_trip_jct,
                        "platform": live_platform if is_trip_jct else None,
                        "maps_url": _maps_dir_url(
                            f"{user_lat},{user_lng}",
                            f"{s['name']} railway station {s.get('state', '')}".strip(),
                        ),
                    },
                )
            )
        scored.sort(key=lambda pair: pair[0])
        return [entry for _, entry in scored[:limit]]

    # No user GPS -> return primary junction first, then up to 2 alternate hubs within 35 km
    primary = next((s for s in with_coords if str(s["code"]).upper() == j_code), None)
    if primary is None:
        return [
            {
                "code": j_code,
                "name": j_code,
                "state": "",
                "distance_km": 0.0,
                "is_primary_junction": True,
                "platform": live_platform,
                "maps_url": _maps_dir_url(
                    f"{j_code} city",
                    f"{j_code} railway station India",
                ),
            }
        ]

    p_lat, p_lng = float(primary["lat"]), float(primary["lng"])
    results: list[dict[str, Any]] = [
        {
            "code": j_code,
            "name": str(primary["name"]),
            "state": str(primary.get("state") or ""),
            "distance_km": 0.0,
            "is_primary_junction": True,
            "platform": live_platform,
            "maps_url": _maps_dir_url(
                f"{primary['name']} {primary.get('state', '')}".strip(),
                f"{primary['name']} railway station {primary.get('state', '')}".strip(),
            ),
        }
    ]

    twins: list[tuple[float, dict[str, Any]]] = []
    for s in with_coords:
        code = str(s["code"]).upper()
        if code == j_code:
            continue
        dist = _haversine_km(p_lat, p_lng, float(s["lat"]), float(s["lng"]))
        if dist <= 35.0:
            twins.append(
                (
                    dist,
                    {
                        "code": code,
                        "name": str(s["name"]),
                        "state": str(s.get("state") or ""),
                        "distance_km": round(dist, 1),
                        "is_primary_junction": False,
                        "platform": None,
                        "maps_url": _maps_dir_url(
                            f"{primary['name']} railway station {primary.get('state', '')}".strip(),
                            f"{s['name']} railway station {s.get('state', '')}".strip(),
                        ),
                    },
                )
            )
    twins.sort(key=lambda pair: pair[0])
    results.extend(entry for _, entry in twins[: max(0, limit - 1)])
    return results


def search_platform_faq(question: str, *, limit: int = 2) -> list[dict[str, Any]]:
    """Retrieve relevant entries from the local Fog Mode FAQ knowledge base."""
    q = (question or "").strip().lower()
    if not q:
        return []

    scored: list[tuple[int, dict[str, Any]]] = []
    for entry in PLATFORM_FAQS:
        score = 0
        for kw in entry["keywords"]:
            if kw in q:
                score += 2 if " " in kw else 1
        if score > 0:
            scored.append(
                (
                    score,
                    {
                        "id": entry["id"],
                        "question": entry["question"],
                        "answer": entry["answer"],
                    },
                )
            )

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in scored[:limit]]
