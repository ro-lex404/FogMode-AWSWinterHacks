"""Lightweight local HTTP server routing API requests directly to Lambda handlers.

Run:
    LOCAL_MODE=1 python backend/local_server.py
    # or: python backend/local_server.py --port 8000
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))


def _load_dotenv(env_path: Path = PROJECT_ROOT / ".env") -> None:
    """Load key=value pairs from repo-root .env without overriding existing env vars."""
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_dotenv()

from backend.scripts.seed_fallbacks import seed_fallbacks  # noqa: E402
from backend.src.handlers import (  # noqa: E402
    CORS_HEADERS,
    FogModeService,
    agent_assist_handler,
    create_trip_handler,
    evaluate_all_handler,
    get_routes_between_handler,
    get_station_departures_handler,
    get_trip_handler,
    step_trip_handler,
)
from backend.src.notifier import AlertNotifier  # noqa: E402
from backend.src.repository import TripRepository  # noqa: E402


class LocalMemoryTable:
    """Thread-safe in-memory DynamoDB table stand-in for offline local development."""

    def __init__(self, key_fields: tuple[str, ...]) -> None:
        self.key_fields = key_fields
        self.items: dict[tuple[Any, ...], dict[str, Any]] = {}

    def _key(self, mapping: dict[str, Any]) -> tuple[Any, ...]:
        return tuple(mapping[k] for k in self.key_fields)

    def put_item(self, Item: dict[str, Any]) -> dict[str, Any]:
        self.items[self._key(Item)] = Item
        return {"ResponseMetadata": {"HTTPStatusCode": 200}}

    def get_item(self, Key: dict[str, Any]) -> dict[str, Any]:
        item = self.items.get(self._key(Key))
        return {"Item": item} if item is not None else {}

    def scan(self, **kwargs: Any) -> dict[str, Any]:
        items = [v for v in self.items.values() if v.get("active") is True]
        return {"Items": items}

    def query(self, **kwargs: Any) -> dict[str, Any]:
        expr = kwargs.get("KeyConditionExpression")
        target = getattr(expr, "_values", (None, None))[1] if expr is not None else None
        matched = [
            v for v in self.items.values() if target is None or v.get("route_key") == target
        ]
        return {"Items": matched}


def build_local_service() -> FogModeService:
    """Create a FogModeService backed by in-memory tables (LOCAL_MODE=1) or AWS."""
    local_mode = os.environ.get("LOCAL_MODE", "1").strip().lower() not in ("0", "false", "no")
    if not local_mode:
        return FogModeService()

    trips_table = LocalMemoryTable(("trip_id",))
    fallbacks_table = LocalMemoryTable(("route_key", "departure_time"))
    seed_fallbacks(table_name="FogModeFallbacks", fallbacks_table=fallbacks_table)

    repo = TripRepository(trips_table=trips_table, fallbacks_table=fallbacks_table)
    notifier = AlertNotifier(topic_arn="")  # Offline DRY_RUN
    return FogModeService(repository=repo, notifier=notifier)


TRIP_STEP_RE = re.compile(r"^/trips/([^/]+)/step/?$")
TRIP_GET_RE = re.compile(r"^/trips/([^/]+)/?$")
STATION_DEPS_RE = re.compile(r"^/stations/([^/]+)/departures/?$")


def make_handler_class(service: FogModeService) -> type[BaseHTTPRequestHandler]:
    class FogModeRequestHandler(BaseHTTPRequestHandler):
        def _send_cors_headers(self) -> None:
            for k, v in CORS_HEADERS.items():
                self.send_header(k, v)

        def _send_lambda_response(self, resp: dict[str, Any]) -> None:
            status = int(resp.get("statusCode", 200))
            body_bytes = str(resp.get("body", "{}")).encode("utf-8")
            self.send_response(status)
            headers = resp.get("headers") or CORS_HEADERS
            for k, v in headers.items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(body_bytes)))
            self.end_headers()
            self.wfile.write(body_bytes)

        def _read_body(self) -> str:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0:
                return ""
            return self.rfile.read(length).decode("utf-8")

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(204)
            self._send_cors_headers()
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            path = parsed.path
            if path in ("/health", "/"):
                payload = json.dumps({"status": "ok", "service": "fog-mode-local"})
                self._send_lambda_response(
                    {"statusCode": 200, "headers": CORS_HEADERS, "body": payload}
                )
                return

            if path in ("/routes/between", "/routes/between/"):
                qs = {k: v[0] for k, v in parse_qs(parsed.query).items() if v}
                event = {"queryStringParameters": qs}
                self._send_lambda_response(
                    get_routes_between_handler(event, service=service)
                )
                return

            match = TRIP_GET_RE.match(path)
            if match:
                event = {"pathParameters": {"trip_id": match.group(1)}}
                self._send_lambda_response(get_trip_handler(event, service=service))
                return

            station_match = STATION_DEPS_RE.match(path)
            if station_match:
                event = {"pathParameters": {"station_code": station_match.group(1)}}
                self._send_lambda_response(
                    get_station_departures_handler(event, service=service)
                )
                return

            self._send_lambda_response(
                {
                    "statusCode": 404,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"error": f"Route not found: GET {path}"}),
                }
            )

        def do_POST(self) -> None:  # noqa: N802
            path = urlparse(self.path).path
            body = self._read_body()

            if path in ("/trips", "/trips/"):
                event = {"body": body}
                self._send_lambda_response(create_trip_handler(event, service=service))
                return

            if path in ("/evaluate-all", "/evaluate-all/"):
                event = {"body": body}
                self._send_lambda_response(evaluate_all_handler(event, service=service))
                return

            if path in ("/agent/assist", "/agent/assist/"):
                event = {"body": body}
                self._send_lambda_response(agent_assist_handler(event, service=service))
                return

            match = TRIP_STEP_RE.match(path)
            if match:
                event = {"pathParameters": {"trip_id": match.group(1)}, "body": body}
                self._send_lambda_response(step_trip_handler(event, service=service))
                return

            self._send_lambda_response(
                {
                    "statusCode": 404,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"error": f"Route not found: POST {path}"}),
                }
            )

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            sys.stdout.write(f"[fog-mode-local] {self.address_string()} - {format % args}\n")

    return FogModeRequestHandler


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Fog Mode local API server.")
    parser.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")))
    args = parser.parse_args()

    service = build_local_service()
    server = ThreadingHTTPServer((args.host, args.port), make_handler_class(service))
    mode = "LOCAL IN-MEMORY" if os.environ.get("LOCAL_MODE", "1") != "0" else "AWS"
    live_src = "RailRadar (API key loaded)" if os.environ.get("RAILRADAR_API_KEY") else "Lokox public fallback"
    gem_src = "Gemini (API key loaded)" if os.environ.get("GEMINI_API_KEY") else "Deterministic fallback"
    print(f"Fog Mode API ({mode}) listening on http://{args.host}:{args.port}")
    print(f"Live telemetry provider: {live_src}")
    print(f"Agent synthesizer: {gem_src}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down local server.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
