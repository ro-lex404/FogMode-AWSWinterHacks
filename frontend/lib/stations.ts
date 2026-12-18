import stationsData from "@/data/stations.json";

export interface StationEntry {
  code: string;
  name: string;
  state: string;
  aliases: string[];
  lat?: number;
  lng?: number;
}

export const STATIONS = stationsData as StationEntry[];

export const IRCTC_SEARCH_URL = "https://www.irctc.co.in/nget/train-search";
export const REDBUS_URL = "https://www.redbus.in/";
export const IRCTC_RETIRING_ROOMS_URL = "https://www.rr.irctctourism.com/";

const MAJOR_HUB_CODES = new Set([
  "NDLS", "CNB", "PRYJ", "BSB", "LKO", "DDU", "PNBE", "HWH", "SDAH",
  "SBC", "YPR", "SMVB", "MAS", "MS", "CBE", "MDU", "ERS", "TVC",
  "SC", "HYB", "BZA", "VSKP", "NGP", "BPL", "JHS", "AGC", "JP",
  "ADI", "BRC", "ST", "CSMT", "BCT", "MMCT", "LTT", "PUNE", "KOTA",
  "JAT", "ASR", "UMB", "GKP", "BBS", "GHY", "UBL", "MAQ", "MYS",
]);

export function findStation(code: string): StationEntry | undefined {
  const clean = code.trim().toUpperCase();
  return STATIONS.find((s) => s.code === clean);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Compute up to `limit` real major railway transfer hubs near the midpoint
 * between `fromCode` and `toCode` using real DataMeet lat/lng coordinates.
 */
export function suggestTransferHubs(
  fromCode: string,
  toCode: string,
  limit = 3
): StationEntry[] {
  const from = findStation(fromCode);
  const to = findStation(toCode);
  if (
    !from ||
    !to ||
    from.code === to.code ||
    from.lat === undefined ||
    from.lng === undefined ||
    to.lat === undefined ||
    to.lng === undefined
  ) {
    return [];
  }

  const directKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
  const midLat = (from.lat + to.lat) / 2;
  const midLng = (from.lng + to.lng) / 2;

  const scored: Array<{ station: StationEntry; score: number }> = [];
  for (const s of STATIONS) {
    if (s.code === from.code || s.code === to.code) continue;
    if (s.lat === undefined || s.lng === undefined) continue;
    if (!MAJOR_HUB_CODES.has(s.code)) continue;

    const dFrom = haversineKm(from.lat, from.lng, s.lat, s.lng);
    const dTo = haversineKm(s.lat, s.lng, to.lat, to.lng);
    // Keep hubs reasonably along the corridor
    if (dFrom + dTo > directKm * 1.38 + 120) continue;

    const dMid = haversineKm(midLat, midLng, s.lat, s.lng);
    const detour = dFrom + dTo - directKm;
    scored.push({ station: s, score: dMid + detour * 0.6 });
  }

  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((item) => item.station);
}

export function buildGoogleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildGoogleMapsDirectionsUrl(
  origin: string,
  destination: string,
  mode: "driving" | "transit"
): string {
  const params = new URLSearchParams({
    api: "1",
    origin,
    destination,
    travelmode: mode,
  });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
