"use client";

import { Calculator } from "lucide-react";
import type { EvaluationResult, TripRecord } from "@/lib/types";

interface MarginBreakdownCardProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
}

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

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Why Am I At Risk? — Margin Equation
          </h3>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          SAFE ≥ 20m • AT_RISK 0–19m • MISSED &lt; 0m
        </span>
      </div>

      {/* Stacked Consumption Bar */}
      <div className="mb-5">
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            style={{ width: `${delayPct}%` }}
            className="bg-amber-500 transition-all"
            title={`Reported Delay: ${evaluation.reported_delay_mins}m`}
          />
          <div
            style={{ width: `${stalePct}%` }}
            className="bg-rose-500 transition-all"
            title={`Staleness Penalty: ${evaluation.staleness_penalty_mins}m`}
          />
          <div
            style={{ width: `${bufferPct}%` }}
            className="bg-sky-500 transition-all"
            title={`Transfer Buffer: ${evaluation.transfer_buffer_mins}m`}
          />
          <div
            style={{ width: `${remainingPct}%` }}
            className="bg-emerald-500/80 transition-all"
            title={`Remaining Margin: ${Math.max(0, evaluation.margin_mins)}m`}
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-4 text-[11px] font-mono text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-500" /> Delay
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Staleness Penalty
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sky-500" /> Transfer Buffer
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Net Slack
          </span>
        </div>
      </div>

      {/* Equation Rows */}
      <dl className="divide-y divide-slate-800/80 font-mono text-sm">
        <div className="flex items-center justify-between py-2">
          <dt className="font-sans text-slate-300">Scheduled Layover</dt>
          <dd className="tabular-nums text-slate-100">+{scheduledLayover.toFixed(1)} min</dd>
        </div>
        <div className="flex items-center justify-between py-2">
          <dt className="font-sans text-slate-300">Reported Leg 1 Delay</dt>
          <dd className="tabular-nums text-amber-300">
            −{evaluation.reported_delay_mins.toFixed(1)} min
          </dd>
        </div>
        <div className="flex items-center justify-between py-2">
          <dt className="font-sans text-slate-300">
            Staleness Penalty
            <span className="ml-2 font-mono text-xs text-slate-500">
              (ping age {Math.round(evaluation.telemetry_age_mins)}m; &gt;15m × 0.75, cap 45m)
            </span>
          </dt>
          <dd className="tabular-nums text-rose-300">
            −{evaluation.staleness_penalty_mins.toFixed(1)} min
          </dd>
        </div>
        <div className="flex items-center justify-between py-2">
          <dt className="font-sans text-slate-300">
            Transfer Buffer
            <span className="ml-2 font-mono text-xs text-slate-500">
              (base {evaluation.base_transfer_mins}m + {trip.transfer_profile}{" "}
              {evaluation.profile_modifier_mins}m)
            </span>
          </dt>
          <dd className="tabular-nums text-sky-300">
            −{evaluation.transfer_buffer_mins.toFixed(1)} min
          </dd>
        </div>
        <div className="flex items-center justify-between pt-3 font-semibold">
          <dt className="font-sans text-slate-100">Resulting Connection Margin</dt>
          <dd className={`text-base tabular-nums ${marginTone}`}>
            {evaluation.margin_mins >= 0 ? "+" : ""}
            {evaluation.margin_mins.toFixed(1)} min
          </dd>
        </div>
      </dl>
    </section>
  );
}
