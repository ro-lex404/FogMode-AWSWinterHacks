# Fog Mode — Winter Train Connection Risk Monitor

**AWS Winter Hacks** · Serverless Full-Stack Rail Protection on AWS Free Tier

> *Know if winter fog will break your train connection — or severely delay your direct train — before you're stranded.*

Fog Mode monitors both **2-leg connections** (`Incoming Train → Junction → Connecting Train`) and **single direct trains** (`Boarding → Destination`), accounts for personal transfer buffers and patchy fog telemetry, suppresses alert fatigue with hysteresis, and triggers a grounded **Rescue & Support Agent** with next catchable trains, indicative fare ranges, and alternate boarding hubs.

- **Live App:** https://main.d2ewjrwre20kc6.amplifyapp.com/
- **Stack:** Next.js 15 (static export on AWS Amplify) · API Gateway HTTP API · AWS Lambda (Python 3.13) · DynamoDB (`PAY_PER_REQUEST` + TTL cache) · Amazon SNS · EventBridge · RailRadar · Open-Meteo · Bedrock Nova Micro / Gemini Flash-Lite

---

## Features

- **Plan by Destination (Zero-Friction Entry):** Pick `From` and `To` stations from a searchable 407-station pan-India catalog (with legacy city aliases) to query real direct trains via cached RailRadar `/between` lookups.
- **I Have a Ticket:** Supports both **2-Leg Connection** and **Single Direct Train** monitoring, plus a client-side **Paste IRCTC SMS** extractor.
- **Live Junction Visibility:** Fail-silent, keyless **Open-Meteo** visibility pill (`Clear` / `Mist` / `Dense Fog`) with an interactive popover explaining Indian Railways G&SR fog speed caps (`30–60 km/h`).
- **Tactile Instrument UI:** Custom animated Train-in-Fog SVG hero scene (`prefers-reduced-motion` aware), 2-leg schematic `JourneyTrack`, and a 220-vertex Survey of India `CorridorMiniMap`.
- **Hybrid Rescue & Support Agent (`POST /agent/assist`):** Automatically activates on `AT_RISK`, `MISSED`, or when delay crosses the user's configured threshold (default `30 min`). Answers questions via a floating **Ask Fog Mode** drawer grounded in 4 deterministic Python tools.
- **Actionable Rescue Hub:** One-click **Copy Rescue Plan** summary plus external deep links for ConfirmTkt (`/train-seat-availability/{number}` and `/rbooking/`), IRCTC Train Search, IRCTC Retiring Rooms (`rr.irctc.co.in`), redBus, Google Maps directions, and nearby hotels.

---

## Architecture

```mermaid
flowchart LR
    U["Passenger Browser"] --> AMP["AWS Amplify\n(Next.js 15 Static Export)"]
    AMP -->|"HTTPS (NEXT_PUBLIC_API_URL)"| APIGW["Amazon API Gateway\n(HTTP API + CORS)"]
    AMP -.->|"Keyless, Fail-Silent"| OM["Open-Meteo\nLive Visibility"]

    APIGW -->|"POST /trips · GET /trips/{id}\nPOST /trips/{id}/step · POST /evaluate-all\nGET /routes/between · GET /stations/{code}/departures\nPOST /agent/assist"| L["AWS Lambda\n(Python 3.13)"]
    EB["Amazon EventBridge\nrate(5 minutes) · Disabled by Default"] -.->|"Guarded by\nLIVE_POLLING_ENABLED"| L

    L <-->|"PAY_PER_REQUEST"| DDB_T[("DynamoDB\nFogModeTrips")]
    L -->|"Query JUNCTION#DEST"| DDB_F[("DynamoDB\nFogModeFallbacks")]
    L <-->|"TTL Cache (15m / 24h)"| DDB_C[("DynamoDB\nFogModeCache")]
    L -->|"State Transitions Only\n(Hysteresis)"| SNS["Amazon SNS\nEmail Alerts"]

    subgraph TEL["Hybrid Telemetry & Schedule Lookup"]
        LIVE["RailRadar API\n(4s Timeout)"]
        REPLAY["Replay Simulator\n(Deterministic Corridors)"]
        LIVE -.->|"On error / REPLAY"| REPLAY
    end

    subgraph AGENT["Rescue Agent Synthesizer Chain"]
        TOOLS["4 Grounded Python Tools\n(Next Trains · Fare Est. · Hubs · FAQ)"]
        BR["Amazon Bedrock\nNova Micro"]
        GEM["Gemini Flash-Lite\n(REST API)"]
        DET["Deterministic\nFallback"]
        TOOLS --> BR
        BR -.->|"Disabled / Failure"| GEM
        GEM -.->|"No Key / 429 / Error"| DET
    end

    L --> TEL
    L --> AGENT
```

### Quota & Cost Safeguards
- **DynamoDB `FogModeCache` (TTL):** Caches RailRadar `/trains/between` responses for **24 hours** (`BETWEEN#{from}#{to}`) and `/stations/{code}/live` departures for **15 minutes** (`STN_LIVE#{code}`).
- **EventBridge Guard:** `EvaluateAllSchedule` is set to `Enabled: false` and `LIVE_POLLING_ENABLED` defaults to `"false"` so background polling never drains the RailRadar free-tier quota.
- **No Paid `/fare` Calls:** Fare ranges are computed deterministically from distance and train type and clearly labeled as indicative estimates.

---

## Core Engineering Highlights

All domain logic lives in pure, `boto3`-free Python ([`backend/src/engine.py`](backend/src/engine.py)) covered by **72/72 passing `pytest` tests**:

1. **Dynamic Transfer Buffer:** `10m` base + passenger profile (`solo_light: +10m`, `family_luggage: +25m`, `elderly_wheelchair: +35m`, `inter_station_cab: +50m`).
2. **Staleness Penalty (Patchy Telemetry):** When live ping age exceeds `15 min`, adds `min(45, (age - 15) * 0.75)` to prevent false confidence during GPS/NTES dropouts.
3. **Connection & Direct-Train Risk Math:**
   - **2-Leg Connection:** `margin_mins = (leg2_departure - effective_arrival) - transfer_buffer` (`>= 20m` → `SAFE`, `0..19.9m` → `AT_RISK`, `< 0m` → `MISSED`).
   - **Direct Train:** Evaluates `effective_delay = reported_delay + staleness_penalty` against `delay_threshold_min` (default `30m`).
4. **Anti-Spam Hysteresis:** Amazon SNS emails fire only on worsening transitions or recovery to `SAFE` with a `+25m` margin deadband (`5m` hysteresis), preventing flapping alerts.
5. **Cross-Midnight Rollover & Live Clock Floor:** Late-night departures roll cleanly past midnight in IST (`+05:30`). In `LIVE` mode, Rescue Agent suggestions floor `earliest_dt` to `max(trip_earliest_dt, now_ist)` so past departures are never recommended.
6. **PII-Free Agent Context:** Emails, `trip_id`, and raw GPS coordinates are stripped before invoking Bedrock or Gemini.

---

## Project Structure

```text
├── amplify.yml                  # AWS Amplify monorepo build config (appRoot: frontend, output: out)
├── infra/
│   └── template.yaml            # AWS SAM stack (HTTP API, 7 Python 3.13 Lambdas, 3 DynamoDB tables, SNS)
├── backend/
│   ├── data/                    # stations.json (407 hubs) & fallback_routes.json
│   ├── scripts/
│   │   └── seed_fallbacks.py    # Idempotent DynamoDB fallback route seeder
│   ├── src/
│   │   ├── agent.py             # Rescue & Support Agent orchestrator (Bedrock -> Gemini -> Deterministic)
│   │   ├── agent_tools.py       # 4 grounded deterministic Python tools
│   │   ├── cache.py             # DynamoDB TTL cache + in-memory fallback
│   │   ├── engine.py            # Pure risk, staleness, buffer, and hysteresis engine
│   │   ├── handlers.py          # AWS Lambda route handlers
│   │   ├── models.py            # Dataclasses & validation
│   │   ├── notifier.py          # Amazon SNS formatter (with offline DRY_RUN)
│   │   ├── repository.py        # DynamoDB Decimal/float persistence + in-memory fallback
│   │   └── telemetry.py         # RailRadar live, /between, /stations/live, & Replay providers
│   ├── tests/                   # 72 pytest tests + verified RailRadar fixtures
│   └── local_server.py          # Zero-dependency local HTTP dev server (in-memory + DRY_RUN SNS)
└── frontend/
    ├── app/                     # Next.js 15 App Router (page.tsx, globals.css, icon.svg)
    ├── components/              # Tactile UI components (HeroTrainScene, CorridorMiniMap, JourneyTrack,
    │                            # TripSetupForm, RiskStatusBanner, VisibilityPill, RescueAgentCard,
    │                            # FallbackRoutesList, RescueActionsCard, SupportAgentDrawer, ArchitectureModal)
    ├── data/                    # stations.json & simplified Survey of India outline (indiaOutline.ts)
    └── lib/                     # API client, IST time helpers, Open-Meteo visibility, TypeScript types
```

---

## API Reference

| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/trips` | Create a `CONNECTION` or `DIRECT` trip and optionally subscribe an SNS email |
| `GET` | `/trips/{trip_id}` | Fetch current risk evaluation, breakdown, backups, and cached agent brief |
| `POST` | `/trips/{trip_id}/step` | Advance replay simulation or trigger an on-demand status refresh |
| `POST` | `/evaluate-all` | Evaluate active trips (guarded by `LIVE_POLLING_ENABLED`) |
| `GET` | `/routes/between?from=X&to=Y` | Cached direct trains lookup (24h TTL) + nearest destination hubs |
| `GET` | `/stations/{code}/departures` | On-demand live station departures proxy (15m TTL) |
| `POST` | `/agent/assist` | Rescue brief & conversational FAQ assistant grounded in Python tools |

---

## Local Development

### Backend
```powershell
Copy-Item .env.example .env
# Add optional RAILRADAR_API_KEY and GEMINI_API_KEY to .env (never committed)

python backend/local_server.py
# Listening on http://127.0.0.1:8000 (in-memory DB + offline SNS DRY_RUN)
```

### Frontend
```powershell
cd frontend
npm ci
npm run dev
# Opens http://localhost:3000 (defaults NEXT_PUBLIC_API_URL to http://localhost:8000)
```

### Verification Checks
```powershell
# Backend tests (72 tests)
python -m pytest -p no:httpbin -v backend/tests/

# Frontend typecheck, lint, and static export build (outputs frontend/out/)
cd frontend
npm run typecheck
npm run lint
npm run build
```

---

## AWS Deployment Guide

### 1. Build & Deploy Serverless Backend (AWS SAM)
```powershell
sam build -t infra/template.yaml
sam deploy --guided --template-file .aws-sam/build/template.yaml
```
Provide the following CloudFormation parameters when prompted:
- **Stack Name:** `fog-mode`
- **AWS Region:** `ap-south-1`
- **`RailRadarApiKey`** *(NoEcho, optional)*: Your RailRadar key for live telemetry & `/between` lookups.
- **`GeminiApiKey`** *(NoEcho, optional)*: Your Gemini API key for Rescue Agent synthesis (leave blank to use the deterministic grounded engine).
- **`GeminiModel`** *(default: `gemini-3.5-flash-lite`)*: Keep default unless overriding.

Note the CloudFormation **Outputs**:
- `ApiBaseUrl`
- `TripsTableName`
- `FallbacksTableName`
- `CacheTableName`
- `AlertsTopicArn`

To update **only** the API keys on an already-deployed stack later without re-running `--guided`:
```powershell
sam build -t infra/template.yaml
sam deploy --template-file .aws-sam/build/template.yaml --stack-name fog-mode --region ap-south-1 --resolve-s3 --capabilities CAPABILITY_IAM --parameter-overrides "RailRadarApiKey=<YOUR_KEY> GeminiApiKey=<YOUR_GEMINI_KEY> GeminiModel=gemini-3.5-flash-lite"
```

### 2. Seed Curated Fallback Routes (One-Time / Idempotent)
```powershell
python backend/scripts/seed_fallbacks.py --table-name <FallbacksTableName> --region ap-south-1
```

### 3. Confirm Amazon SNS Email Subscription
When you create a trip with an email address (or subscribe via the AWS Console on `AlertsTopicArn`), click **Confirm subscription** in the confirmation email from AWS Notifications.

### 4. Deploy Frontend on AWS Amplify
1. Push your commits to GitHub (`.env`, `frontend/.next/`, `frontend/out/`, and `.aws-sam/` are ignored by `.gitignore`).
2. In **AWS Amplify Console**, connect the repository; Amplify detects [`amplify.yml`](amplify.yml) (`appRoot: frontend`, static export `out/`).
3. Under **Environment variables**, confirm:
   - `NEXT_PUBLIC_API_URL` = `<ApiBaseUrl>` (e.g., `https://xxxx.execute-api.ap-south-1.amazonaws.com/prod`)
4. Trigger a deploy (Amplify auto-deploys on pushes to `main`).

---

## Data Attribution

- **India Outline & Station Coordinates:** Simplified Survey of India composite boundary and railway station dataset derived from [DataMeet](https://github.com/datameet/maps) (CC BY 4.0).
- **Live Weather Visibility:** [Open-Meteo](https://open-meteo.com/) (keyless public forecast API).
- **Live Rail Telemetry & Schedules:** [RailRadar](https://railradar.in/) (when `RAILRADAR_API_KEY` is configured).
