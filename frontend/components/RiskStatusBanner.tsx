"use client";

import { AlertOctagon, AlertTriangle, ArrowRight, CheckCircle2, MapPin } from "lucide-react";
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
    marginColor: string;
    headline: string;
  }
> = {
  SAFE: {
    wrapper: "border-emerald-700/70 bg-emerald-950/35",
    badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    marginColor: "text-emerald-300",
    headline: "Connection Safe",
  },
  AT_RISK: {
    wrapper: "border-amber-600/80 bg-amber-950/35",
    badge: "bg-amber-500/20 text-amber-200 border-amber-500/50",
    marginColor: "text-amber-300",
    headline: "Connection At Risk",
  },
  MISSED: {
    wrapper: "border-rose-600/80 bg-rose-950/40",
    badge: "bg-rose-500/20 text-rose-200 border-rose-500/50",
    marginColor: "text-rose-300",
    headline: "Connection Missed",
  },
};

function formatTimeUtc(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().slice(11, 16) + " UTC";
}

export function RiskStatusBanner({
  trip,
  evaluation,
  telemetry,
}: RiskStatusBannerProps) {
  const style = BANNER_STYLES[evaluation.risk_state];
  const sign = evaluation.margin_mins >= 0 ? "+" : "";

  return (
    <section
      className={`rounded-lg border p-5 transition-colors ${style.wrapper}`}
      aria-live="polite"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-mono font-bold tracking-wider ${style.badge}`}
            >
              {evaluation.risk_state === "SAFE" && <CheckCircle2 className="h-3.5 w-3.5" />}
              {evaluation.risk_state === "AT_RISK" && <AlertTriangle className="h-3.5 w-3.5" />}
              {evaluation.risk_state === "MISSED" && <AlertOctagon className="h-3.5 w-3.5" />}
              {evaluation.risk_state}
            </span>
            <h2 className="text-xl font-semibold text-slate-100">{style.headline}</h2>
            <span className="rounded bg-slate-900/80 px-2 py-0.5 font-mono text-xs text-slate-400">
              {trip.trip_id}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
            <span className="font-mono font-semibold text-slate-100">
              Train {trip.leg1_train}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-sky-300">
              {trip.junction_code}
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
            <span className="font-mono font-semibold text-slate-100">
              Train {trip.leg2_train}
            </span>
            <span className="text-slate-400">({trip.destination_code})</span>
          </div>

          <TelemetryFreshnessBadge
            confidence={evaluation.telemetry_confidence}
            ageMins={evaluation.telemetry_age_mins}
            telemetry={telemetry}
          />

          <p className="flex items-center gap-1.5 text-xs text-slate-300/90">
            <MapPin className="h-3.5 w-3.5 text-sky-400 shrink-0" />
            <span>
              Last reported at <strong className="text-slate-100">{telemetry.last_station}</strong>
              {telemetry.note ? ` — ${telemetry.note}` : ""}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 flex-row items-baseline justify-between gap-6 rounded-md border border-slate-800/90 bg-slate-950/75 px-4 py-3 lg:flex-col lg:items-end lg:justify-center lg:gap-1">
          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Net Connection Margin
          </span>
          <div className={`font-mono text-3xl font-bold tabular-nums ${style.marginColor}`}>
            {sign}
            {evaluation.margin_mins.toFixed(1)}
            <span className="ml-1 text-base font-normal text-slate-400">min</span>
          </div>
          <div className="text-right font-mono text-[11px] text-slate-400">
            Eff. Arr {formatTimeUtc(evaluation.effective_arrival)} • Leg 2 Dep{" "}
            {formatTimeUtc(trip.leg2_scheduled_departure)}
          </div>
        </div>
      </div>
    </section>
  );
}
