import { findStation } from "./stations";

export type VisibilityTier = "DENSE_FOG" | "MIST" | "CLEAR";

export interface StationVisibility {
  stationCode: string;
  visibilityMeters: number;
  weatherCode: number | null;
  tier: VisibilityTier;
  formatted: string;
  fetchedAt: number;
}

const VISIBILITY_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const FETCH_TIMEOUT_MS = 3500;

function formatVisibility(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  if (meters < 10000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }
  return "10+ km";
}

function classifyVisibility(
  visibilityMeters: number,
  weatherCode: number | null
): VisibilityTier {
  if (visibilityMeters < 500 || weatherCode === 45 || weatherCode === 48) {
    return "DENSE_FOG";
  }
  if (visibilityMeters <= 2000) {
    return "MIST";
  }
  return "CLEAR";
}

function readCache(stationCode: string): StationVisibility | null {
  if (typeof window === "undefined" || !window.sessionStorage) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(`fogmode_vis_${stationCode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StationVisibility;
    if (
      typeof parsed?.visibilityMeters !== "number" ||
      typeof parsed?.fetchedAt !== "number"
    ) {
      return null;
    }
    if (Date.now() - parsed.fetchedAt >= VISIBILITY_CACHE_TTL_MS) {
      window.sessionStorage.removeItem(`fogmode_vis_${stationCode}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(entry: StationVisibility): void {
  if (typeof window === "undefined" || !window.sessionStorage) {
    return;
  }
  try {
    window.sessionStorage.setItem(
      `fogmode_vis_${entry.stationCode}`,
      JSON.stringify(entry)
    );
  } catch {
    // Ignore storage quota or privacy-mode errors silently
  }
}

/**
 * Fetch real live visibility near a railway station via keyless Open-Meteo.
 * Strictly fail-silent: returns null on missing coords, timeout, non-200, or parse errors.
 */
export async function fetchStationVisibility(
  stationCode: string
): Promise<StationVisibility | null> {
  const code = stationCode.trim().toUpperCase();
  if (!code) return null;

  const station = findStation(code);
  if (
    !station ||
    typeof station.lat !== "number" ||
    typeof station.lng !== "number" ||
    !Number.isFinite(station.lat) ||
    !Number.isFinite(station.lng)
  ) {
    return null;
  }

  const cached = readCache(code);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${encodeURIComponent(String(station.lat))}` +
      `&longitude=${encodeURIComponent(String(station.lng))}` +
      `&current=weather_code&hourly=visibility&forecast_hours=1&timezone=Asia%2FKolkata`;

    const resp = await fetch(url, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });
    if (!resp.ok) return null;

    const data = await resp.json();
    const rawVis = data?.hourly?.visibility?.[0];
    if (
      typeof rawVis !== "number" ||
      !Number.isFinite(rawVis) ||
      rawVis < 0
    ) {
      return null;
    }

    const rawCode = data?.current?.weather_code;
    const weatherCode =
      typeof rawCode === "number" && Number.isFinite(rawCode) ? rawCode : null;

    const result: StationVisibility = {
      stationCode: code,
      visibilityMeters: rawVis,
      weatherCode,
      tier: classifyVisibility(rawVis, weatherCode),
      formatted: formatVisibility(rawVis),
      fetchedAt: Date.now(),
    };
    writeCache(result);
    return result;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
