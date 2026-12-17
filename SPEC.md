# Project: Fog Mode — AWS Winter Hacks (Dec 17–20, 2026)

## 1. Objective
Build **Fog Mode**, an event-driven two-leg winter train connection monitor on AWS.
Instead of just showing raw train delays, Fog Mode answers one question for a passenger taking Train A -> Junction -> Train B:
**"Is my connection at risk given patchy fog telemetry and my transfer constraints, and what is my next fallback train?"**

## 2. Hard Constraints (Do Not Violate)
- **Zero Paid Services / Free Tier Only:** No RDS, no NAT Gateway, no paid IRCTC API keys. Use Serverless AWS services only.
- **AWS Stack:**
  - Infra: AWS SAM (`infra/template.yaml`) defining API Gateway (HTTP API), Python 3.12 Lambdas, DynamoDB, EventBridge Schedule, and SNS Topic.
  - Frontend: Next.js (App Router, TypeScript, Tailwind CSS) configured for AWS Amplify deployment.
- **Clean Architecture & Modularity:**
  - Keep pure domain logic (`engine.py`) completely decoupled from AWS SDK (`boto3`) calls so all edge cases are unit-tested locally with `pytest`.
  - Keep Next.js UI modular under `frontend/components/` (no single component file over ~250 lines).
- **Hybrid Telemetry (`Live` + `Simulation`):**
  - Implement a `TelemetryProvider` interface with:
    1. `ReplayTelemetryProvider` (default for demo reliability): deterministic multi-step winter fog timelines (Normal -> Creeping Fog Delay -> Stale Telemetry Dropout -> Missed Connection).
    2. `LiveTelemetryProvider`: queries free public train status endpoints (e.g., `loko.devh.in`) with strict 4s timeout and automatic graceful fallback to cached/simulated data if rate-limited or offline.

## 3. Core Engineering Spec ("The Hard Part")
Implement these exact rules in `backend/src/engine.py`:

1. **Dynamic Transfer Buffer:**
   - Base junction transfer time + user profile modifier:
     - `solo_light`: +10 min
     - `family_luggage`: +25 min
     - `elderly_wheelchair`: +35 min
     - `inter_station_cab`: +50 min

2. **Staleness Penalty (Patchy Telemetry Handling):**
   - Compute `telemetry_age_mins = now - last_ping_timestamp`.
   - If `telemetry_age_mins <= 15`: `staleness_penalty = 0`.
   - If `telemetry_age_mins > 15`: `staleness_penalty = min(45, (telemetry_age_mins - 15) * 0.75)`.
   - Expose a `telemetry_confidence` label (`HIGH`, `DEGRADED`, `STALE`) so the UI clearly warns when ETA is uncertain.

3. **Connection Margin & Risk State:**
   - `effective_arrival = leg1_scheduled_arrival + leg1_reported_delay + staleness_penalty`
   - `margin_mins = (leg2_scheduled_departure - effective_arrival) - transfer_buffer`
   - Classification:
     - `margin_mins >= 20` -> `SAFE`
     - `0 <= margin_mins < 20` -> `AT_RISK`
     - `margin_mins < 0` -> `MISSED`

4. **Stateful Debouncing / Hysteresis (Anti-Alert-Spam):**
   - Store `last_notified_state` and `last_notified_at` in DynamoDB per trip.
   - Trigger an **Amazon SNS** alert ONLY when:
     - State worsens (`SAFE -> AT_RISK`, `SAFE -> MISSED`, `AT_RISK -> MISSED`), OR
     - State recovers (`AT_RISK -> SAFE`) after staying safely above `+25 min` margin (5-minute hysteresis band to prevent flapping around the boundary).
   - Never fire duplicate SNS notifications if the state hasn't changed.

5. **Actionable Fallback Routing:**
   - Whenever state is `AT_RISK` or `MISSED`, query a curated `FallbackRoutes` lookup (stored in DynamoDB / seeded via JSON) for the junction -> final destination pair and attach the **next 2 reachable trains/buses** (departing after `effective_arrival + transfer_buffer`) directly into the API response and SNS alert payload.

## 4. DynamoDB Schema (Single-Table or Two Small Tables)
- `FogModeTrips` (PK: `trip_id`):
  - `user_email`, `leg1_train`, `leg2_train`, `junction_code`, `destination_code`, `transfer_profile`, `telemetry_mode` (`REPLAY` | `LIVE`), `replay_step` (int), `current_state`, `last_notified_state`, `margin_mins`, `telemetry_confidence`, `last_updated_at`.
- `FogModeFallbacks` (PK: `route_key` = `JUNCTION#DEST`, SK: `departure_time`):
  - `service_name`, `mode` (`TRAIN` | `BUS`), `departure_time`, `duration_mins`, `station_note`.

## 5. Required API Endpoints
- `POST /trips` — Create a monitored 2-leg trip (and optionally subscribe email to SNS topic for demo).
- `GET /trips/{trip_id}` — Fetch current risk calculation, margin breakdown, staleness status, and fallback options.
- `POST /trips/{trip_id}/step` — Advance the `ReplayTelemetryProvider` by 1 timeline tick (or jump to a scenario like `FOG_SPIKE`, `TELEMETRY_DROPOUT`, `RECOVERED`), run the engine, persist to DynamoDB, and fire SNS if state transitioned.
- `POST /evaluate-all` — Triggered by **Amazon EventBridge** every 5 minutes to poll all active trips.

## 6. Repository Structure
```text
fog-mode/
├── backend/
│   ├── src/
│   │   ├── engine.py          # Pure risk, staleness, hysteresis, fallback logic
│   │   ├── telemetry.py       # TelemetryProvider (Replay + Live)
│   │   ├── repository.py      # DynamoDB access layer
│   │   ├── notifier.py        # SNS alert formatter + publisher
│   │   └── handlers.py        # Lambda entrypoints (API + EventBridge)
│   ├── data/
│   │   ├── replay_scenarios.json
│   │   └── fallback_routes.json
│   ├── tests/
│   │   └── test_engine.py     # Pytest suite for all edge cases
│   └── requirements.txt
├── infra/
│   └── template.yaml          # AWS SAM template (Lambda, API GW, DDB, EventBridge, SNS)
├── frontend/
│   └── ...                    # Modular Next.js app (TripForm, MarginBreakdownCard, TelemetryFreshnessBadge, FallbackList, FogSimulatorControls)
└── README.md