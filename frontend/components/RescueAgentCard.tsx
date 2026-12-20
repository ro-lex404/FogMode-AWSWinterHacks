"use client";

import { useEffect, useState } from "react";
import {
  Bot,
  Clock,
  ExternalLink,
  IndianRupee,
  LocateFixed,
  MapPin,
  RefreshCw,
  TrainFront,
} from "lucide-react";
import { assistAgent } from "@/lib/api";
import { IRCTC_SEARCH_URL } from "@/lib/stations";
import type {
  AgentBrief,
  AgentSynthesizer,
  EvaluationResult,
  TripRecord,
} from "@/lib/types";

interface RescueAgentCardProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
}

export function formatSynthesizerLabel(synthesizer: AgentSynthesizer): {
  label: string;
  className: string;
} {
  switch (synthesizer) {
    case "BEDROCK_NOVA_MICRO":
      return {
        label: "AI Brief · Bedrock Nova",
        className: "border-[#8ec09f] bg-[#e7f3eb] text-[#14532d]",
      };
    case "GEMINI_FLASH_LITE":
      return {
        label: "AI Brief · Gemini Flash-Lite",
        className: "border-[#89ade0] bg-[#e8f0fc] text-[#134691]",
      };
    default:
      return {
        label: "Smart Brief · Grounded Engine",
        className: "border-[#bfb7a8] bg-[#e9e4da] text-[#4b453b]",
      };
  }
}

function formatConnectionSourceBadge(source: string): string {
  if (source === "RAILRADAR_BETWEEN") return "RAILRADAR SCHEDULE";
  if (source === "FIXTURE_BETWEEN") return "VERIFIED FIXTURE";
  return "CURATED FALLBACK";
}

function formatDuration(mins: number): string {
  if (!mins || mins <= 0) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function RescueAgentCard({ trip, evaluation }: RescueAgentCardProps) {
  const threshold = trip.delay_threshold_min ?? 30;
  const shouldActivate =
    evaluation.risk_state === "AT_RISK" ||
    evaluation.risk_state === "MISSED" ||
    evaluation.reported_delay_mins >= threshold;

  const [brief, setBrief] = useState<AgentBrief | null>(trip.agent_brief ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  // Sync cached brief from backend when trip state updates
  useEffect(() => {
    setBrief(trip.agent_brief ?? null);
    setError(null);
  }, [trip.trip_id, trip.agent_brief, evaluation.risk_state]);

  const handleRefresh = async (coords?: { lat: number; lng: number }) => {
    setLoading(true);
    setError(null);
    try {
      const updated = await assistAgent({
        trip_id: trip.trip_id,
        junction_code: trip.junction_code,
        destination_code: trip.destination_code,
        earliest_iso: evaluation.earliest_reachable_departure,
        user_lat: coords?.lat,
        user_lng: coords?.lng,
        include_live_lookup: trip.telemetry_mode === "LIVE",
        telemetry_mode: trip.telemetry_mode,
      });
      setBrief(updated);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not refresh the rescue brief right now."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleUseMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Location access is not available in this browser.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        void handleRefresh({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        setLocating(false);
        setError("Location permission declined — showing junction hubs instead.");
      },
      { timeout: 6000 }
    );
  };

  if (!shouldActivate) {
    return (
      <section className="tactile-subframe flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs text-[#4f483d]">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[#1b61c6]" />
          <span>
            Rescue Agent standing by — activates at <strong>AT RISK</strong> or{" "}
            <strong>≥ {threshold}m delay</strong>.
          </span>
        </div>
        <span className="rounded border border-[#c4bdb0] bg-[#e9e4da] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#5c5549]">
          STANDBY
        </span>
      </section>
    );
  }

  const synthBadge = formatSynthesizerLabel(
    brief?.synthesizer ?? "DETERMINISTIC_FALLBACK"
  );
  const topConn = brief?.next_connections?.[0];
  const fare = topConn?.indicative_fare;
  const boardingPoints = brief?.boarding_points ?? [];

  return (
    <section className="tactile-panel overflow-hidden rounded-xl ring-1 ring-[#1b61c6]/25">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Bot className="h-4 w-4 text-[#1b61c6]" />
          <h3 className="text-sm font-semibold text-[#23201b]">
            Rescue Agent Brief
          </h3>
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold shadow-[inset_0_1px_1px_rgba(35,30,22,0.08)] ${synthBadge.className}`}
          >
            {synthBadge.label}
          </span>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleRefresh()}
          className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#1b61c6] ${loading ? "animate-spin" : ""}`} />
          {brief ? "Refresh Brief" : "Generate Brief"}
        </button>
      </div>

      <div className="space-y-4 p-5">
        {error && (
          <p className="rounded border border-[#d4aa5b] bg-[#fcf2db] px-3 py-2 text-xs text-[#7c3d0b]">
            {error}
          </p>
        )}

        {brief ? (
          <>
            <p className="tactile-recessed rounded-lg px-4 py-3 text-sm leading-relaxed text-[#25221d]">
              {brief.summary}
            </p>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              {/* Tile 1: Closest Catchable Option */}
              <div className="tactile-subframe flex flex-col justify-between gap-3 rounded-lg p-3.5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1f1d1a]">
                      <TrainFront className="h-3.5 w-3.5 text-[#1b61c6]" />
                      Closest Catchable Option
                    </span>
                    {topConn && (
                      <span className="rounded border border-[#bfb7a8] bg-[#e9e4da] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#4b453b]">
                        {formatConnectionSourceBadge(topConn.source)}
                      </span>
                    )}
                  </div>

                  {topConn ? (
                    <>
                      <div className="text-sm font-semibold text-[#1f1d1a]">
                        <span className="font-mono text-[#1b61c6]">
                          {topConn.train_number}
                        </span>{" "}
                        {topConn.train_name}
                      </div>
                      <div className="font-mono text-[11px] text-[#3c372f]">
                        {topConn.date_label} · {topConn.departure_label} →{" "}
                        {topConn.arrival_label}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#645d50]">
                        {topConn.duration_min > 0 && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Clock className="h-3 w-3" />
                            {formatDuration(topConn.duration_min)}
                          </span>
                        )}
                        {topConn.total_halts > 0 && (
                          <span>{topConn.total_halts} halts</span>
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-[#5c5549]">
                      No matching trains cached in this window yet.
                    </p>
                  )}
                </div>

                <a
                  href={
                    topConn
                      ? `https://www.confirmtkt.com/train-seat-availability/${topConn.train_number}`
                      : IRCTC_SEARCH_URL
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-btn inline-flex w-fit items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold"
                >
                  Book →
                  <ExternalLink className="h-3 w-3 text-[#645d50]" />
                </a>
              </div>

              {/* Tile 2: Approx. Fare Range */}
              <div className="tactile-subframe flex flex-col justify-between gap-2.5 rounded-lg p-3.5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1f1d1a]">
                      <IndianRupee className="h-3.5 w-3.5 text-[#157347]" />
                      Approx. Fare Range
                    </span>
                    <span className="rounded border border-[#bfb7a8] bg-[#e9e4da] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#4b453b]">
                      ESTIMATED · DISTANCE
                    </span>
                  </div>

                  {fare ? (
                    <>
                      <div className="font-mono text-lg font-bold text-[#1f1d1a]">
                        ₹{fare.min_inr} – ₹{fare.max_inr}
                      </div>
                      <div className="font-mono text-xs text-[#4a4439]">
                        Classes: {fare.classes_label}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-[#5c5549]">
                      Fare estimate appears once a backup train is matched.
                    </p>
                  )}
                </div>

                <p className="text-[11px] text-[#756d5f]">
                  Indicative estimate — verify live fare on IRCTC/ConfirmTkt.
                </p>
              </div>

              {/* Tile 3: Nearest Boarding Point(s) */}
              <div className="tactile-subframe flex flex-col justify-between gap-2.5 rounded-lg p-3.5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1f1d1a]">
                      <MapPin className="h-3.5 w-3.5 text-[#1b61c6]" />
                      Nearest Boarding Point(s)
                    </span>
                    <button
                      type="button"
                      disabled={locating || loading}
                      onClick={handleUseMyLocation}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1b61c6] hover:underline disabled:opacity-50"
                    >
                      <LocateFixed className="h-3 w-3" />
                      {locating ? "Locating..." : "Use my location"}
                    </button>
                  </div>

                  <ul className="space-y-1.5 text-xs">
                    {boardingPoints.slice(0, 3).map((bp) => (
                      <li
                        key={bp.code}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-[#2c2822]">
                          <strong className="font-mono">{bp.code}</strong> {bp.name}
                          {bp.platform ? ` (PF ${bp.platform})` : ""}
                        </span>
                        <a
                          href={bp.maps_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 whitespace-nowrap font-mono text-[10px] font-semibold text-[#1b61c6] hover:underline"
                        >
                          {bp.distance_km === 0 ? "Maps ↗" : `${bp.distance_km} km ↗`}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-[#5c5549]">
            Click <strong>Generate Brief</strong> to fetch grounded backup trains,
            indicative fares, and nearest boarding points.
          </p>
        )}
      </div>
    </section>
  );
}
