# Fog Mode — Winter Train Connection Risk Monitor

**AWS Winter Hacks (Dec 17–20, 2026)** · 100% AWS Free Tier Serverless Architecture

> *"Is my two-leg winter train connection at risk given patchy fog telemetry and my transfer constraints—and what is my next reachable backup train or bus?"*

---

## 1. Problem & Why Raw Train Tracking Isn't Enough

During North India winter fog, standard train-tracking apps fail passengers taking two-leg journeys (`Train A → Junction → Train B`) in three ways:

1. **Raw delay ≠ real transfer feasibility:** A 30-minute delay is fine for a solo backpacker (`+10 min` buffer), tight for a family with luggage (`+25 min`), and a guaranteed miss for an elderly/wheelchair passenger (`+35 min`) or an inter-station cab transfer (`+50 min`).
2. **Patchy fog telemetry lies by omission:** Trains frequently stop reporting live GPS/NTES pings for 30–60 minutes in dense fog corridors. Treating a 48-minute-old ping as "on time" gives passengers false confidence until it's too late.
3. **Alert fatigue vs. missed connections:** Naive threshold polling spams passengers every 5 minutes when a train hovers around the 20-minute boundary.

**Fog Mode** is an event-driven AWS application that turns noisy winter telemetry into a clear **SAFE / AT RISK / MISSED** verdict, exposes a transparent time-to-spare breakdown, suppresses duplicate/flapping alerts via hysteresis, and immediately attaches the **next 2 reachable trains or buses** when a connection is threatened.

---

## 2. Architecture

```mermaid
flowchart LR
    U["Passenger Browser"] --> AMP["AWS Amplify\n(Next.js App Router)"]
    AMP -->|"HTTPS (NEXT_PUBLIC_API_URL)"| APIGW["Amazon API Gateway\n(HTTP API + CORS)"]

    APIGW -->|"POST /trips\nGET /trips/{id}\nPOST /trips/{id}/step\nPOST /evaluate-all"| L["AWS Lambda\n(Python 3.12 + Pure Domain Engine)"]
    EB["Amazon EventBridge\nSchedule: rate(5 minutes)"] -->|"Poll Active Trips"| L

    L <-->|"PAY_PER_REQUEST"| DDB_T[("DynamoDB\nFogModeTrips")]
    L -->|"Query JUNCTION#DEST"| DDB_F[("DynamoDB\nFogModeFallbacks")]
    L -->|"State Transition Only\n(Hysteresis)"| SNS["Amazon SNS\nEmail Alerts"]

    subgraph TEL["Hybrid TelemetryProvider (4s Timeout)"]
        LIVE["LiveTelemetryProvider\n(RailRadar API / Lokox)"]
        CACHE["In-Memory Cache\n(FALLBACK_CACHE)"]
        REPLAY["ReplayTelemetryProvider\n(Deterministic Fog Timeline)"]
        LIVE -.->|"On timeout / error"| CACHE
        CACHE -.->|"Cold cache"| REPLAY
    end

    L --> TEL
```

- **Zero Paid Services / Free Tier Only:** API Gateway HTTP API, Python 3.12 Lambdas, DynamoDB (`PAY_PER_REQUEST`), EventBridge 5-minute schedule, Amazon SNS, and AWS Amplify. No RDS, no NAT Gateway, no paid IRCTC keys.

---

## 3. The Hard Part (Engineering Highlights)

All domain math lives in pure, `boto3`-free Python ([backend/src/engine.py](backend/src/engine.py)) and is verified by **49/49 passing `pytest` tests** ([backend/tests/](backend/tests/)):

1. **Dynamic Transfer Buffer:**
   - `transfer_buffer = base_junction_mins + profile_modifier` (`solo_light: +10m`, `family_luggage: +25m`, `elderly_wheelchair: +35m`, `inter_station_cab: +50m`).
2. **Staleness Penalty (Patchy Telemetry Handling):**
   - `telemetry_age_mins = now - last_ping_timestamp`
   - If `age <= 15m`: `penalty = 0` (`HIGH` confidence)
   - If `age > 15m`: `penalty = min(45, (age - 15) * 0.75)` (`DEGRADED` for `15–45m`, `STALE` for `> 45m`)
3. **Connection Margin & Risk State:**
   - `effective_arrival = leg1_scheduled_arrival + reported_delay + staleness_penalty`
   - `margin_mins = (leg2_scheduled_departure - effective_arrival) - transfer_buffer`
   - `>= 20m` → `SAFE` · `0..19.9m` → `AT_RISK` · `< 0m` → `MISSED`
4. **Stateful Debouncing & 5-Minute Recovery Hysteresis:**
   - Fires Amazon SNS **only** on worsening transitions (`SAFE → AT_RISK`, `SAFE → MISSED`, `AT_RISK → MISSED`) or true recovery to `SAFE` with `margin >= +25m` (5-minute deadband prevents flapping alerts around `+20m`).
   - Duplicate states are suppressed and explicitly shown in the UI's **Alert History**.
5. **Cross-Midnight Fallback Rollover:**
   - Daily `"HH:MM"` fallback timetables automatically roll over to `+1 day` when a delayed late-night train arrives near or past midnight, always returning the **next 2 reachable trains/buses** departing `>= effective_arrival + transfer_buffer`.
6. **Hybrid Live + Replay Telemetry with Explicit `data_source` Badges:**
   - Supports live RailRadar (`GET /v1/trains/{number}/live` via `RAILRADAR_API_KEY`) and Lokox (`POST /api/v1/train/live/status`) with a strict 4-second timeout and graceful fallback to cache or deterministic replay, surfacing `LIVE_API`, `FALLBACK_CACHE`, or `REPLAY_SIMULATION` in every API response and UI banner.

---

## 4. Local Development Quickstart

### Backend (In-Memory Local Server, No AWS Account Needed)
```powershell
# Optional: copy .env.example to .env and add RAILRADAR_API_KEY for live train queries
Copy-Item .env.example .env

python backend/local_server.py
# Listening on http://127.0.0.1:8000 (seeded fallbacks + offline SNS DRY_RUN)
```

### Frontend (Next.js App Router)
```powershell
cd frontend
npm ci
npm run dev
# Opens http://localhost:3000 (defaults NEXT_PUBLIC_API_URL to http://localhost:8000)
```

### Run Tests & Build Checks
```powershell
# Backend unit + handler + fixture tests (49 tests)
python -m pytest -p no:httpbin -v backend/tests/

# Frontend typecheck, lint, and production build
cd frontend
npm run typecheck
npm run lint
npm run build
```

---

## 5. Step-by-Step AWS Deployment Guide

### Step 1: Build & Deploy Serverless Backend (AWS SAM)
```powershell
sam build -t infra/template.yaml
sam deploy --guided --template-file .aws-sam/build/template.yaml
```
- Stack name: e.g. `fog-mode`
- Region: e.g. `ap-south-1`
- Optional parameter `RailRadarApiKey`: paste your key (hidden with `NoEcho: true`) or leave blank to use Lokox/Replay.
- Note the CloudFormation **Outputs** printed at the end:
  - `ApiBaseUrl`
  - `TripsTableName`
  - `FallbacksTableName`
  - `AlertsTopicArn`

### Step 2: Seed Curated Fallback Routes into DynamoDB
Run the idempotent seeder using the `FallbacksTableName` output:
```powershell
python backend/scripts/seed_fallbacks.py --table-name <FallbacksTableName> --region ap-south-1
```

### Step 3: Confirm Amazon SNS Email Subscription
When you create a trip with an email address (or subscribe via AWS Console on `AlertsTopicArn`), open the **"AWS Notification - Subscription Confirmation"** email and click **Confirm subscription** so live SNS alerts deliver during your demo.

### Step 4: Deploy Frontend on AWS Amplify
1. Push this repository to GitHub (`.env`, `node_modules/`, `.next/`, `.aws-sam/` are ignored by `.gitignore`).
2. In **AWS Amplify Console** → **Create new app** → Connect your GitHub repo.
3. Amplify auto-detects [amplify.yml](amplify.yml) (`appRoot: frontend`, Node 20, `.next` SSR build).
4. Under **Environment variables**, add:
   - `NEXT_PUBLIC_API_URL` = `<ApiBaseUrl>` (from Step 1, e.g. `https://xxxx.execute-api.ap-south-1.amazonaws.com/prod`)
5. Click **Save and deploy**.

---

## 6. 2-Minute Demo Script (YouTube Submission)

| Time | Screen / Action | Talking Point |
| :--- | :--- | :--- |
| **0:00 – 0:20** | Landing view (`TripSetupForm`) | *"Raw train delay apps don't tell you if you'll make your connecting train in winter fog. Fog Mode evaluates your real transfer margin under patchy GPS telemetry."* Click **Delhi → Kanpur → Varanasi (Family & Luggage +25m)**. |
| **0:20 – 0:40** | Hero Banner (`SAFE`, `+45 min`) + Connection Time Breakdown | Highlight IST times, `REPLAY_SIMULATION` / `Signal Fresh` badge, and how scheduled layover minus delay and transfer buffer leaves `+45m` spare. |
| **0:40 – 1:05** | Bottom **Hackathon Demo Simulator** → Click **Next Fog Event** (`FOG_SPIKE`) | Status flips to **AT RISK** (`+18 min`). Point out the **Next Reachable Backup Trains & Buses** hero cards (`10:15 AM IST` Chauri Chaura Express & `11:00 AM IST` UPSRTC Bus) and **Alert History** showing **Alert Sent**. |
| **1:05 – 1:30** | Click **Next Fog Event** (`TELEMETRY_DROPOUT`), then click again (`MISSED_CONNECTION`) | First click: 48-minute ping dropout triggers **Signal Stale** + **Signal Uncertainty Buffer** (`−24.8m`), flipping to **MISSED** and firing a second SNS alert. Second click: still **MISSED**, so **Alert History** displays **Duplicate Alert Skipped** (hysteresis anti-spam in action). |
| **1:30 – 1:55** | Click **Next Fog Event** (`RECOVERED`), then toggle **LIVE** | Recovery clears the `+25m` hysteresis band → **SAFE** + recovery alert. Flip to **LIVE** to show real RailRadar telemetry (`LIVE_API` badge) with graceful fallback if offline. |
| **1:55 – 2:10** | Quick flash of `infra/template.yaml` / Architecture diagram | *"100% AWS Free Tier serverless: Amplify, HTTP API Gateway, Python 3.12 Lambdas, DynamoDB, EventBridge 5-min polling, and SNS—backed by 49 automated tests."* |
