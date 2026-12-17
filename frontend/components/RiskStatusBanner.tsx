"use client";

import { AlertOctagon, AlertTriangle, ArrowRight, CheckCircle2, MapPin } from "lucide-react";
import { formatTimeIST } from "@/lib/time";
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
    wrapper: string;
    badge: string;
    badgeText: string;
    marginColor: string;
    headline: string;
    subline: string;
  }
> = {
  SAFE: {
    wrapper: "border-emerald-700/70 bg-emerald-950/35",
    badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    badgeText: "SAFE",
    marginColor: "text-emerald-300",
    headline: "You're on track for your connection",
    subline: "Comfortable buffer available at the junction.",
  },
  AT_RISK: {
    wrapper: "border-amber-600/80 bg-amber-950/35",
    badge: "bg-amber-500/20 text-amber-200 border-amber-500/50",
    badgeText: "AT RISK",
    marginColor: "text-amber-300",
    headline: "Your connection is tight — keep backup options ready",
    subline: "Fog delay or signal uncertainty is eating into your transfer window.",
  },
  MISSED: {
    wrapper: "border-rose-600/80 bg-rose-950/45",
    badge: "bg-rose-500/20 text-rose-200 border-rose-500/50",
    badgeText: "MISSED",
    marginColor: "text-rose-300",
    headline: "You will likely miss your connecting train",
    subline: "Review the next reachable trains and buses below.",
  },
};

export function RiskStatusBanner({
  trip,
  evaluation,
  telemetry,
}: RiskStatusBannerProps) {
  const style = BANNER_STYLES[evaluation.risk_state];
  const sign = evaluation.margin_mins >= 0 ? "+" : "";

  return (
    <section
      className={`rounded-xl border p-6 shadow-lg transition-colors ${style.wrapper}`}
      aria-live="polite"
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-bold tracking-wider ${style.badge}`}
            >
              {evaluation.risk_state === "SAFE" && <CheckCircle2 className="h-3.5 w-3.5" />}
              {evaluation.risk_state === "AT_RISK" && <AlertTriangle className="h-3.5 w-3.5" />}
              {evaluation.risk_state === "MISSED" && <AlertOctagon className="h-3.5 w-3.5" />}
              {style.badgeText}
            </span>
            <h2 className="text-xl font-bold tracking-tight text-slate-50">
              {style.headline}
            </h2>
          </div>

          <p className="text-sm text-slate-300">{style.subline}</p>

          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
            <span className="font-mono font-semibold text-slate-100">
              Train {trip.leg1_train}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
            <span className="rounded bg-slate-800/90 px-2 py-0.5 font-mono text-xs text-sky-300">
              {trip.junction_code}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
            <span className="font-mono font-semibold text-slate-100">
              Train {trip.leg2_train}
            </span>
            <span className="text-slate-400">to {trip.destination_code}</span>
          </div>

          <TelemetryFreshnessBadge
            confidence={evaluation.telemetry_confidence}
            ageMins={evaluation.telemetry_age_mins}
            telemetry={telemetry}
          />

          <p className="flex items-center gap-1.5 text-xs text-slate-300/90">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span>
              Last spotted at{" "}
              <strong className="text-slate-100">{telemetry.last_station}</strong>
              {telemetry.note ? ` — ${telemetry.note}` : ""}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 flex-row items-baseline justify-between gap-6 rounded-lg border border-slate-800/90 bg-slate-950/80 px-5 py-4 lg:flex-col lg:items-end lg:justify-center lg:gap-1.5">
          <span className="text-xs font-medium text-slate-400">
            Time to Spare
          </span>
          <div className={`font-mono text-4xl font-bold tabular-nums ${style.marginColor}`}>
            {sign}
            {evaluation.margin_mins.toFixed(0)}
            <span className="ml-1 text-base font-normal text-slate-400">min</span>
          </div>
          <div className="space-y-0.5 text-right font-mono text-xs text-slate-300">
            <div>Est. Arrival: {formatTimeIST(evaluation.effective_arrival)}</div>
            <div className="text-slate-400">
              Next Train: {formatTimeIST(trip.leg2_scheduled_departure)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
