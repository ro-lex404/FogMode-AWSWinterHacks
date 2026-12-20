"use client";

import { AlertOctagon, AlertTriangle, CheckCircle2, MapPin } from "lucide-react";
import { findStation } from "@/lib/stations";
import { formatMins, formatTelemetryNote, formatTimeIST } from "@/lib/time";
import type { EvaluationResult, RiskState, TelemetrySnapshot, TripRecord } from "@/lib/types";
import { CorridorMiniMap } from "./CorridorMiniMap";
import { JourneyTrack } from "./JourneyTrack";
import { TelemetryFreshnessBadge } from "./TelemetryFreshnessBadge";
import { VisibilityPill } from "./VisibilityPill";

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
  const isDirect = trip.trip_type === "DIRECT";
  const cleanNote = telemetry.note ? formatTelemetryNote(telemetry.note) : "";
  const effectiveDelay =
    evaluation.reported_delay_mins + evaluation.staleness_penalty_mins;
  const threshold = trip.delay_threshold_min ?? 30;
  const headline = isDirect
    ? evaluation.risk_state === "SAFE"
      ? "Your direct train is running on schedule"
      : evaluation.risk_state === "AT_RISK"
      ? "Delay threshold crossed — backup options ready"
      : "Severe delay — review alternate trains below"
    : style.headline;
  const subline = isDirect
    ? evaluation.risk_state === "SAFE"
      ? `Monitoring Train ${trip.leg2_train} against your ${threshold}m delay alert threshold.`
      : `Effective delay (${formatMins(effectiveDelay)}m) has crossed your ${threshold}m threshold.`
    : style.subline;

  const junctionStation = findStation(trip.junction_code);
  const junctionName = junctionStation?.name ?? trip.junction_code;

  return (
    <section
      className="tactile-panel relative rounded-xl"
      aria-live="polite"
    >
      <div className={`h-2 w-full rounded-t-[11px] ${style.topBar}`} />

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
              {headline}
            </h2>
          </div>

          <p className="text-sm text-[#564f44]">{subline}</p>

          <JourneyTrack
            trip={trip}
            evaluation={evaluation}
            telemetry={telemetry}
          />

          <div className="flex flex-wrap items-center gap-2">
            <TelemetryFreshnessBadge
              confidence={evaluation.telemetry_confidence}
              ageMins={evaluation.telemetry_age_mins}
              telemetry={telemetry}
            />
            <VisibilityPill
              stationCode={trip.junction_code}
              stationName={junctionName}
            />
          </div>

          <p className="flex items-center gap-1.5 text-xs text-[#544d42]">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1b61c6]" />
            <span>
              Last spotted at{" "}
              <strong className="text-[#1f1d1a]">{telemetry.last_station}</strong>
              {cleanNote ? ` — ${cleanNote}` : ""}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-3 lg:w-64">
          <div className="tactile-recessed flex min-w-[225px] flex-row items-baseline justify-between gap-4 rounded-lg px-4 py-4 lg:flex-col lg:items-end lg:justify-center lg:gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#6b6356]">
              {isDirect ? "Effective Delay" : "Time to Spare"}
            </span>
            <div className={`font-mono text-4xl font-bold tabular-nums ${style.marginColor}`}>
              {isDirect
                ? formatMins(effectiveDelay, { signed: true })
                : formatMins(evaluation.margin_mins, { signed: true })}
              <span className="ml-1 text-base font-normal text-[#6b6356]">min</span>
            </div>
            <div className="space-y-0.5 text-right font-mono text-[11px] text-[#3b362e]">
              {isDirect ? (
                <>
                  <div className="whitespace-nowrap">
                    Threshold: {threshold}m delay
                  </div>
                  <div className="whitespace-nowrap text-[#6b6356]">
                    Est. Dep: {formatTimeIST(evaluation.effective_arrival)}
                  </div>
                </>
              ) : (
                <>
                  <div className="whitespace-nowrap">
                    Est. Arrival: {formatTimeIST(evaluation.effective_arrival)}
                  </div>
                  <div className="whitespace-nowrap text-[#6b6356]">
                    Next Train: {formatTimeIST(trip.leg2_scheduled_departure)}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="hidden lg:block">
            <CorridorMiniMap
              junctionCode={trip.junction_code}
              destinationCode={trip.destination_code}
              originCode={
                trip.trip_type === "DIRECT"
                  ? undefined
                  : telemetry.last_station.match(/\(([A-Z]{2,5})\)/)?.[1]
              }
              riskState={evaluation.risk_state}
              compact
            />
          </div>
        </div>
      </div>
    </section>
  );
}
