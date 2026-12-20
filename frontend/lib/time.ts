/** IST (Asia/Kolkata) formatting and conversion helpers for passenger-facing UI. */

const IST_TIME_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const IST_24H_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Format an ISO-8601 timestamp as e.g. "1:00 PM IST". */
export function formatTimeIST(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${IST_TIME_FORMATTER.format(date).toUpperCase()} IST`;
}

/** Format a "HH:MM" schedule string (or ISO timestamp) as e.g. "10:15 AM IST". */
export function formatScheduleTimeIST(value: string): string {
  const trimmed = value.trim();
  if (/^\d{2}:\d{2}$/.test(trimmed)) {
    const [hStr, mStr] = trimmed.split(":");
    const hour24 = Number(hStr);
    const minute = Number(mStr);
    const period = hour24 >= 12 ? "PM" : "AM";
    const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
    return `${hour12}:${String(minute).padStart(2, "0")} ${period} IST`;
  }
  return formatTimeIST(trimmed);
}

/** Convert an ISO string into "HH:MM" (24h IST) for HTML <input type="time">. */
export function isoToISTInputTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "13:00";
  return IST_24H_FORMATTER.format(date);
}

/** Return today's date in IST (Asia/Kolkata) as "YYYY-MM-DD". */
export function getTodayISTDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/** Convert an HTML <input type="time"> ("HH:MM" IST) to an ISO-8601 string with +05:30 offset. */
export function istInputTimeToIso(
  hhmm: string,
  baseDate = getTodayISTDateString(),
  nextDay = false
): string {
  const safe = /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : "13:00";
  if (!nextDay) {
    return `${baseDate}T${safe}:00+05:30`;
  }
  const d = new Date(`${baseDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  const nextDateStr = d.toISOString().slice(0, 10);
  return `${nextDateStr}T${safe}:00+05:30`;
}

/**
 * Format minute values cleanly:
 * - Never renders "-0" or "-0.0"
 * - Drops trailing ".0" on whole numbers (e.g., 0 -> "0", -197.0 -> "-197", 24.75 -> "24.8")
 */
export function formatMins(
  value: number,
  options?: { signed?: boolean }
): string {
  const rounded = Math.round(value * 10) / 10;
  const clean = Math.abs(rounded) < 0.05 ? 0 : rounded;
  const isWhole = Math.abs(clean - Math.round(clean)) < 0.001;
  const formatted = isWhole ? String(Math.round(clean)) : clean.toFixed(1);
  if (options?.signed && clean > 0) {
    return `+${formatted}`;
  }
  return formatted;
}

/** Map internal provider identifiers to human-friendly names. */
export function formatProviderName(source: string): string {
  switch (source.toUpperCase()) {
    case "LIVE_RAILRADAR":
      return "RailRadar";
    case "LIVE_LOKOX":
      return "Lokox";
    case "LIVE_FALLBACK_CACHE":
      return "Cached Live Feed";
    case "LIVE_FALLBACK_REPLAY":
      return "Simulated Fallback";
    case "REPLAY":
      return "Fog Replay";
    default:
      return source;
  }
}

/** Replace internal provider tags in telemetry note text with human-readable names. */
export function formatTelemetryNote(note: string): string {
  return note
    .replace(/\bLIVE_RAILRADAR\b/g, "RailRadar")
    .replace(/\bLIVE_LOKOX\b/g, "Lokox");
}
