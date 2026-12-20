"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Bus,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  TrainFront,
} from "lucide-react";
import { IRCTC_SEARCH_URL, REDBUS_URL } from "@/lib/stations";
import { formatMins, formatScheduleTimeIST, formatTimeIST } from "@/lib/time";
import type { EvaluationResult, FallbackRoute, TripRecord } from "@/lib/types";

interface FallbackRoutesListProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
}

function formatDuration(mins: number): string {
  if (!mins || mins <= 0) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function getSourceBadge(fb: FallbackRoute): { label: string; className: string } {
  const src = (fb.source || "").toUpperCase();
  if (src === "LIVE_DEPARTURE") {
    return {
      label: "LIVE DEPARTURE",
      className: "border-[#8ec09f] bg-[#e7f3eb] text-[#14532d]",
    };
  }
  if (src === "SCHEDULED_BUS" || fb.mode.toUpperCase() === "BUS") {
    return {
      label: "SCHEDULED BUS",
      className: "border-[#d4aa5b] bg-[#fcf2db] text-[#7c3d0b]",
    };
  }
  return {
    label: "CURATED FALLBACK",
    className: "border-[#bfb7a8] bg-[#e9e4da] text-[#4b453b]",
  };
}

function getBookingLink(fb: FallbackRoute): { href: string; label: string } {
  if (fb.mode.toUpperCase() === "BUS") {
    return { href: REDBUS_URL, label: "redBus" };
  }
  const match = fb.service_name.match(/\b(\d{5})\b/);
  if (match) {
    return {
      href: `https://www.confirmtkt.com/train-seat-availability/${match[1]}`,
      label: "ConfirmTkt",
    };
  }
  return { href: IRCTC_SEARCH_URL, label: "IRCTC" };
}

function buildRescuePlanText(trip: TripRecord, evaluation: EvaluationResult): string {
  const top = evaluation.fallbacks[0];
  const eta = formatTimeIST(evaluation.effective_arrival);
  const delay = formatMins(evaluation.reported_delay_mins);
  const buffer = formatMins(evaluation.transfer_buffer_mins);
  const margin = formatMins(evaluation.margin_mins, { signed: true });

  const lines = [
    `Fog Mode Rescue Plan — Train ${trip.leg1_train} -> ${trip.junction_code} -> ${trip.leg2_train} (${trip.destination_code})`,
    `Status: ${evaluation.risk_state} (${margin} min spare) | Delay: ${delay} min | Updated ETA: ${eta} | Transfer Buffer: ${buffer} min`,
  ];
  if (top) {
    const dep = formatScheduleTimeIST(top.departure_time);
    const pf = top.platform ? ` (PF ${top.platform})` : "";
    const mismatch = top.terminus_mismatch && top.terminus
      ? ` [Heads toward ${top.terminus} — confirm stop]`
      : "";
    lines.push(`Top Backup: ${top.service_name} at ${dep}${pf}${mismatch}`);
  } else {
    lines.push(`No reachable backup listed yet after ${formatTimeIST(evaluation.earliest_reachable_departure)}.`);
  }
  return lines.join("\n");
}

export function FallbackRoutesList({
  trip,
  evaluation,
}: FallbackRoutesListProps) {
  const [copied, setCopied] = useState(false);
  const corridor = `${trip.junction_code} → ${trip.destination_code}`;
  const earliestIST = formatTimeIST(evaluation.earliest_reachable_departure);
  const isUrgent = evaluation.risk_state !== "SAFE";

  const handleCopyPlan = async () => {
    try {
      await navigator.clipboard.writeText(buildRescuePlanText(trip, evaluation));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      className={`tactile-panel overflow-hidden rounded-xl ${
        isUrgent ? "ring-2 ring-[#1b61c6]/35" : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-[#1b61c6]" />
          <h3 className="text-sm font-semibold text-[#23201b]">
            {isUrgent ? "Next Reachable Backup Trains & Buses" : "Backup Trains & Buses"}
          </h3>
          <span className="rounded border border-[#c4bdb0] bg-[#e9e4da] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#4b453b] shadow-[inset_0_1px_2px_rgba(35,30,22,0.08)]">
            {corridor}
          </span>
        </div>

        {isUrgent && (
          <button
            type="button"
            onClick={handleCopyPlan}
            className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#157347]" />
                Copied!
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#1b61c6]" />
                Copy Rescue Plan
              </>
            )}
          </button>
        )}
      </div>

      <div className="p-5">
        {evaluation.risk_state === "SAFE" ? (
          <div className="tactile-recessed flex items-start gap-3 rounded-lg px-4 py-3.5 text-xs text-[#2d4a38]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#157347]" />
            <div>
              <p className="font-semibold text-[#14532d]">
                No backup needed right now
              </p>
              <p className="mt-0.5 text-[#544d42]">
                If fog delays push your spare time below 20 minutes, the next 2 reachable
                trains or buses from {trip.junction_code} will automatically appear here.
              </p>
            </div>
          </div>
        ) : evaluation.fallbacks.length === 0 ? (
          <div className="tactile-recessed space-y-1 rounded-lg p-4 text-xs text-[#5c5549]">
            <p>
              No scheduled backup services found after{" "}
              <span className="font-mono font-semibold text-[#1f1d1a]">{earliestIST}</span>{" "}
              for <span className="font-mono font-semibold text-[#1f1d1a]">{corridor}</span>.
            </p>
            <p className="text-[11px] text-[#756d5f]">
              Check the Rescue Hub below for hotels, buses, cabs, and live IRCTC / ConfirmTkt searches.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-[#544d42]">
              Catchable after{" "}
              <strong className="font-mono text-[#1b61c6]">{earliestIST}</strong>{" "}
              (includes your {formatMins(evaluation.transfer_buffer_mins)} min transfer time):
            </p>
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {evaluation.fallbacks.map((fb, idx) => {
                const isBus = fb.mode.toUpperCase() === "BUS";
                const badge = getSourceBadge(fb);
                const dur = formatDuration(fb.duration_mins);
                return (
                  <div
                    key={`${fb.route_key}-${fb.departure_time}-${idx}`}
                    className="tactile-recessed flex flex-col justify-between gap-3 rounded-lg p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase shadow-[inset_0_1px_1px_rgba(35,30,22,0.08)] ${badge.className}`}
                          >
                            {isBus ? (
                              <Bus className="h-3 w-3" />
                            ) : (
                              <TrainFront className="h-3 w-3" />
                            )}
                            {badge.label}
                          </span>
                          {fb.platform && (
                            <span className="rail-board rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide">
                              PF {fb.platform}
                            </span>
                          )}
                          {fb.delay_minutes !== undefined && fb.delay_minutes !== null && (
                            <span className="rounded border border-[#d4aa5b] bg-[#fcf2db] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#7c3d0b]">
                              {fb.delay_minutes === 0
                                ? "On time"
                                : fb.delay_minutes > 0
                                ? `+${fb.delay_minutes}m late`
                                : `${Math.abs(fb.delay_minutes)}m early`}
                            </span>
                          )}
                        </div>
                        {dur && (
                          <span className="inline-flex items-center gap-1 font-mono text-xs text-[#645d50]">
                            <Clock className="h-3 w-3" />
                            {dur}
                          </span>
                        )}
                      </div>

                      <div className="text-sm font-semibold text-[#1f1d1a]">
                        {fb.service_name}
                      </div>

                      {fb.terminus_mismatch && fb.terminus ? (
                        <div className="flex items-start gap-1.5 rounded border border-[#d4aa5b] bg-[#fcf2db] px-2.5 py-1.5 text-[11px] text-[#7c3d0b]">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            Live departure toward <strong>{fb.terminus}</strong> — confirm
                            intermediate stop before boarding.
                          </span>
                        </div>
                      ) : (
                        <p className="text-xs text-[#5c5549]">{fb.station_note}</p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#d8d2c6] pt-2.5">
                      <div>
                        <span className="block text-[10px] font-medium uppercase text-[#6e6659]">
                          Departs
                        </span>
                        <span className="font-mono text-base font-bold text-[#1b61c6]">
                          {formatScheduleTimeIST(fb.departure_time)}
                        </span>
                      </div>
                      {(() => {
                        const book = getBookingLink(fb);
                        return (
                          <a
                            href={book.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`External redirect to ${book.label} (opens in a new tab — live seat availability is verified there)`}
                            className="tactile-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold"
                          >
                            Book →
                            <ExternalLink className="h-3 w-3 text-[#645d50]" />
                          </a>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-[#756d5f]">
              &ldquo;Book →&rdquo; opens ConfirmTkt, IRCTC, or redBus in a new tab — live seat availability is verified externally.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
