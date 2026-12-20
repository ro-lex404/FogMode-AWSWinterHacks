import type {
  AgentAssistPayload,
  AgentBrief,
  CreateTripPayload,
  ReplayScenarioName,
  RoutesBetweenResponse,
  TelemetryMode,
  TripApiResponse,
} from "./types";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data?.error === "string"
        ? data.error
        : `Request failed with HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export function createTrip(payload: CreateTripPayload): Promise<TripApiResponse> {
  return requestJson<TripApiResponse>("/trips", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getTrip(tripId: string): Promise<TripApiResponse> {
  return requestJson<TripApiResponse>(`/trips/${encodeURIComponent(tripId)}`, {
    method: "GET",
  });
}

export function stepTrip(
  tripId: string,
  options?: {
    scenario?: ReplayScenarioName;
    step?: number;
    telemetry_mode?: TelemetryMode;
  }
): Promise<TripApiResponse> {
  return requestJson<TripApiResponse>(
    `/trips/${encodeURIComponent(tripId)}/step`,
    {
      method: "POST",
      body: JSON.stringify(options ?? {}),
    }
  );
}

export interface LiveStationDepartureRow {
  train_number: string;
  train_name: string;
  train_type: string;
  station_code: string;
  terminus: string;
  departure_time: string;
  platform: string | null;
  delay_minutes: number | null;
  status: string;
  source: "LIVE_DEPARTURE";
}

export interface StationDeparturesResponse {
  station_code: string;
  available: boolean;
  reason?: string;
  source?: "LIVE_DEPARTURE";
  count?: number;
  departures: LiveStationDepartureRow[];
}

export function fetchStationDepartures(
  stationCode: string
): Promise<StationDeparturesResponse> {
  return requestJson<StationDeparturesResponse>(
    `/stations/${encodeURIComponent(stationCode.trim().toUpperCase())}/departures`,
    { method: "GET" }
  );
}

export function assistAgent(payload: AgentAssistPayload): Promise<AgentBrief> {
  return requestJson<AgentBrief>("/agent/assist", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchRoutesBetween(
  fromCode: string,
  toCode: string,
  earliestIso?: string
): Promise<RoutesBetweenResponse> {
  const params = new URLSearchParams({
    from: fromCode.trim().toUpperCase(),
    to: toCode.trim().toUpperCase(),
  });
  if (earliestIso) params.set("earliest_iso", earliestIso);
  return requestJson<RoutesBetweenResponse>(
    `/routes/between?${params.toString()}`,
    { method: "GET" }
  );
}

export function triggerEvaluateAll(): Promise<{
  evaluated_count: number;
  notified_count: number;
  evaluated_at: string;
}> {
  return requestJson("/evaluate-all", {
    method: "POST",
    body: JSON.stringify({}),
  });
}
