"use client";

import { Calculator, Info } from "lucide-react";
import type { EvaluationResult, TransferProfile, TripRecord } from "@/lib/types";

interface MarginBreakdownCardProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
}

const PROFILE_LABELS: Record<TransferProfile, string> = {
  solo_light: "Solo Light",
  family_luggage: "Family & Luggage",
  elderly_wheelchair: "Elderly / Wheelchair",
  inter_station_cab: "Inter-Station Cab",
};

function computeScheduledLayoverMins(arrIso: string, depIso: string): number {
  const arr = new Date(arrIso).getTime();
  const dep = new Date(depIso).getTime();
  if (Number.isNaN(arr) || Number.isNaN(dep)) return 0;
  return Math.round(((dep - arr) / 60000) * 10) / 10;
}

export function MarginBreakdownCard({
  trip,
  evaluation,
}: MarginBreakdownCardProps) {
  const scheduledLayover = computeScheduledLayoverMins(
    trip.leg1_scheduled_arrival,
    trip.leg2_scheduled_departure
  );

  const totalBudget = Math.max(
    scheduledLayover,
    evaluation.reported_delay_mins +
      evaluation.staleness_penalty_mins +
      evaluation.transfer_buffer_mins,
    1
  );

  const delayPct = Math.min(100, (evaluation.reported_delay_mins / totalBudget) * 100);
  const stalePct = Math.min(
    100 - delayPct,
    (evaluation.staleness_penalty_mins / totalBudget) * 100
  );
  const bufferPct = Math.min(
    100 - delayPct - stalePct,
    (evaluation.transfer_buffer_mins / totalBudget) * 100
  );
  const remainingPct = Math.max(0, 100 - delayPct - stalePct - bufferPct);

  const marginTone =
    evaluation.risk_state === "SAFE"
      ? "text-emerald-300"
      : evaluation.risk_state === "AT_RISK"
      ? "text-amber-300"
      : "text-rose-300";

  const uncertaintyTooltip = `Last GPS ping was ${Math.round(
    evaluation.telemetry_age_mins
  )} min ago. Formula: 0m if <= 15m; otherwise min(45m, (age - 15) × 0.75).`;

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Connection Time Breakdown
          </h3>
        </div>
        <span className="text-xs text-slate-400">
          Safe ≥ 20m • Tight 0–19m
        </span>
      </div>

      {/* Stacked Consumption Bar */}
      <div className="mb-5">
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            style={{ width: `${delayPct}%` }}
            className="bg-amber-500 transition-all"
            title={`Train 1 Delay: ${evaluation.reported_delay_mins}m`}
          />
          <div
            style={{ width: `${stalePct}%` }}
            className="bg-rose-500 transition-all"
            title={`Signal Uncertainty Buffer: ${evaluation.staleness_penalty_mins}m`}
          />
          <div
            style={{ width: `${bufferPct}%` }}
            className="bg-sky-500 transition-all"
            title={`Transfer Time Needed: ${evaluation.transfer_buffer_mins}m`}
          />
          <div
            style={{ width: `${remainingPct}%` }}
            className="bg-emerald-500/80 transition-all"
            title={`Time to Spare: ${Math.max(0, evaluation.margin_mins)}m`}
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-500" /> Train Delay
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Signal Uncertainty
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sky-500" /> Transfer Time
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Time to Spare
          </span>
        </div>
      </div>

      {/* Breakdown Rows */}
      <dl className="divide-y divide-slate-800/80 text-sm">
        <div className="flex items-center justify-between py-2.5">
          <dt className="text-slate-300">Scheduled Layover</dt>
          <dd className="font-mono tabular-nums text-slate-100">
            +{scheduledLayover.toFixed(0)} min
          </dd>
        </div>
        <div className="flex items-center justify-between py-2.5">
          <dt className="text-slate-300">Incoming Train Delay</dt>
          <dd className="font-mono tabular-nums text-amber-300">
            −{evaluation.reported_delay_mins.toFixed(0)} min
          </dd>
        </div>
        <div className="flex items-center justify-between py-2.5">
          <dt className="inline-flex items-center gap-1.5 text-slate-300">
            <span>Signal Uncertainty Buffer</span>
            <span
              title={uncertaintyTooltip}
              className="inline-flex cursor-help items-center text-slate-500 hover:text-slate-300"
              aria-label={uncertaintyTooltip}
            >
              <Info className="h-3.5 w-3.5" />
            </span>
          </dt>
          <dd className="font-mono tabular-nums text-rose-300">
            −{evaluation.staleness_penalty_mins.toFixed(1)} min
          </dd>
        </div>
        <div className="flex items-center justify-between py-2.5">
          <dt className="text-slate-300">
            Transfer Time Needed
            <span className="ml-2 text-xs text-slate-500">
              ({PROFILE_LABELS[trip.transfer_profile] ?? trip.transfer_profile})
            </span>
          </dt>
          <dd className="font-mono tabular-nums text-sky-300">
            −{evaluation.transfer_buffer_mins.toFixed(0)} min
          </dd>
        </div>
        <div className="flex items-center justify-between pt-3 font-semibold">
          <dt className="text-slate-100">Time to Spare</dt>
          <dd className={`font-mono text-base tabular-nums ${marginTone}`}>
            {evaluation.margin_mins >= 0 ? "+" : ""}
            {evaluation.margin_mins.toFixed(1)} min
          </dd>
        </div>
      </dl>
    </section>
  );
}
