"use client";

import { AlertOctagon, AlertTriangle, ArrowRight, CheckCircle2, MapPin } from "lucide-react";
import { formatMins, formatTelemetryNote, formatTimeIST } from "@/lib/time";
import type { EvaluationResult, RiskState, TelemetrySnapshot, TripRecord } from "@/lib/types";
import { TelemetryFreshnessBadge } from "./TelemetryFreshnessBadge";

interface RiskStatusBannerProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
  telemetry: TelemetrySnapshot;
}

const BANNER_STYLES: Record<
  RiskState,
  {
    topBar: string;
    badge: string;
    badgeText: string;
    marginColor: string;
    headline: string;
    subline: string;
  }
> = {
  SAFE: {
    topBar: "bg-[#157347]",
    badge: "bg-[#e6f3eb] text-[#14532d] border-[#9ec5ab]",
    badgeText: "SAFE",
    marginColor: "text-[#157347]",
    headline: "You're on track for your connection",
    subline: "Comfortable transfer buffer available at the junction.",
  },
  AT_RISK: {
    topBar: "bg-[#c27803]",
    badge: "bg-[#fcf2db] text-[#7c3d0b] border-[#d4aa5b]",
    badgeText: "AT RISK",
    marginColor: "text-[#b45309]",
    headline: "Your connection is tight — keep backup options ready",
    subline: "Fog delay or signal uncertainty is eating into your transfer window.",
  },
  MISSED: {
    topBar: "bg-[#b91c1c]",
    badge: "bg-[#fbe7e7] text-[#881313] border-[#d69191]",
    badgeText: "MISSED",
    marginColor: "text-[#b91c1c]",
    headline: "You will likely miss your connecting train",
    subline: "Review the next reachable trains and buses immediately below.",
  },
};

export function RiskStatusBanner({
  trip,
  evaluation,
  telemetry,
}: RiskStatusBannerProps) {
  const style = BANNER_STYLES[evaluation.risk_state];
  const cleanNote = telemetry.note ? formatTelemetryNote(telemetry.note) : "";

  return (
    <section
      className="tactile-panel overflow-hidden rounded-xl"
      aria-live="polite"
    >
      <div className={`h-2 w-full ${style.topBar}`} />

      <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-bold tracking-wider shadow-[inset_0_1px_2px_rgba(35,30,22,0.08)] ${style.badge}`}
            >
              {evaluation.risk_state === "SAFE" && <CheckCircle2 className="h-3.5 w-3.5" />}
              {evaluation.risk_state === "AT_RISK" && <AlertTriangle className="h-3.5 w-3.5" />}
              {evaluation.risk_state === "MISSED" && <AlertOctagon className="h-3.5 w-3.5" />}
              {style.badgeText}
            </span>
            <h2 className="font-serif text-2xl font-semibold tracking-tight text-[#1c1915]">
              {style.headline}
            </h2>
          </div>

          <p className="text-sm text-[#564f44]">{style.subline}</p>

          <div className="flex flex-wrap items-center gap-2 text-sm text-[#3c372f]">
            <span className="font-mono font-semibold text-[#1f1d1a]">
              Train {trip.leg1_train}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#8a8274]" />
            <span className="rounded border border-[#c4bdb0] bg-[#e9e4da] px-2 py-0.5 font-mono text-xs font-semibold text-[#1b61c6] shadow-[inset_0_1px_2px_rgba(35,30,22,0.08)]">
              {trip.junction_code}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-[#8a8274]" />
            <span className="font-mono font-semibold text-[#1f1d1a]">
              Train {trip.leg2_train}
            </span>
            <span className="text-[#6a6255]">to {trip.destination_code}</span>
          </div>

          <TelemetryFreshnessBadge
            confidence={evaluation.telemetry_confidence}
            ageMins={evaluation.telemetry_age_mins}
            telemetry={telemetry}
          />

          <p className="flex items-center gap-1.5 text-xs text-[#544d42]">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1b61c6]" />
            <span>
              Last spotted at{" "}
              <strong className="text-[#1f1d1a]">{telemetry.last_station}</strong>
              {cleanNote ? ` — ${cleanNote}` : ""}
            </span>
          </p>
        </div>

        <div className="tactile-recessed flex shrink-0 flex-row items-baseline justify-between gap-6 rounded-lg px-5 py-4 lg:flex-col lg:items-end lg:justify-center lg:gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#6b6356]">
            Time to Spare
          </span>
          <div className={`font-mono text-4xl font-bold tabular-nums ${style.marginColor}`}>
            {formatMins(evaluation.margin_mins, { signed: true })}
            <span className="ml-1 text-base font-normal text-[#6b6356]">min</span>
          </div>
          <div className="space-y-0.5 text-right font-mono text-xs text-[#3b362e]">
            <div>Est. Arrival: {formatTimeIST(evaluation.effective_arrival)}</div>
            <div className="text-[#6b6356]">
              Next Train: {formatTimeIST(trip.leg2_scheduled_departure)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
