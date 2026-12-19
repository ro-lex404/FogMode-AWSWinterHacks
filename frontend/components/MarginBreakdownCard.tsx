"use client";

import { Calculator, Info } from "lucide-react";
import { formatMins } from "@/lib/time";
import type { EvaluationResult, TransferProfile, TripRecord } from "@/lib/types";

interface MarginBreakdownCardProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
}

const PROFILE_LABELS: Record<TransferProfile, string> = {
  solo_light: "Solo Light: +10m extra",
  family_luggage: "Family & Luggage: +25m extra",
  elderly_wheelchair: "Elderly / Wheelchair: +35m extra",
  inter_station_cab: "Inter-Station Cab: +50m extra",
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
    Math.max(0, evaluation.reported_delay_mins) +
      evaluation.staleness_penalty_mins +
      evaluation.transfer_buffer_mins,
    1
  );

  const delayPct = Math.min(
    100,
    (Math.max(0, evaluation.reported_delay_mins) / totalBudget) * 100
  );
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
      ? "text-[#157347]"
      : evaluation.risk_state === "AT_RISK"
      ? "text-[#b45309]"
      : "text-[#b91c1c]";

  const uncertaintyTooltip = `Last GPS ping was ${Math.round(
    evaluation.telemetry_age_mins
  )} min ago. Formula: 0m if <= 15m; otherwise min(45m, (age - 15) × 0.75).`;

  const delayDisplay =
    Math.abs(evaluation.reported_delay_mins) < 0.05
      ? "0 min"
      : evaluation.reported_delay_mins > 0
      ? `−${formatMins(evaluation.reported_delay_mins)} min`
      : `+${formatMins(Math.abs(evaluation.reported_delay_mins))} min (early)`;

  const uncertaintyDisplay =
    evaluation.staleness_penalty_mins < 0.05
      ? "0 min"
      : `−${formatMins(evaluation.staleness_penalty_mins)} min`;

  return (
    <section className="tactile-panel overflow-hidden rounded-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-[#1b61c6]" />
          <h3 className="text-sm font-semibold text-[#23201b]">
            Connection Time Breakdown
          </h3>
        </div>
        <span className="text-xs text-[#645d50]">Safe ≥ 20m • Tight 0–19m</span>
      </div>

      <div className="p-5">
        <div className="mb-5">
          <div className="tactile-track flex h-3.5 w-full overflow-hidden rounded-full p-[1px]">
            <div
              style={{ width: `${delayPct}%` }}
              className="bg-gradient-to-b from-[#e09326] to-[#b96b08] transition-all duration-500 ease-out"
              title={`Train 1 Delay: ${formatMins(evaluation.reported_delay_mins)}m`}
            />
            <div
              style={{ width: `${stalePct}%` }}
              className="bg-gradient-to-b from-[#dc4c4c] to-[#b02626] transition-all duration-500 ease-out"
              title={`Signal Uncertainty Buffer: ${formatMins(evaluation.staleness_penalty_mins)}m`}
            />
            <div
              style={{ width: `${bufferPct}%` }}
              className="bg-gradient-to-b from-[#3b89ef] to-[#1b61c6] transition-all duration-500 ease-out"
              title={`Transfer Time Needed: ${formatMins(evaluation.transfer_buffer_mins)}m`}
            />
            <div
              style={{ width: `${remainingPct}%` }}
              className="bg-gradient-to-b from-[#2ca365] to-[#157347] transition-all duration-500 ease-out"
              title={`Time to Spare: ${formatMins(Math.max(0, evaluation.margin_mins))}m`}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-[#5c5549]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#c87a10]" /> Train Delay
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#c93333]" /> Signal Uncertainty
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#1b61c6]" /> Transfer Time
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#157347]" /> Time to Spare
            </span>
          </div>
        </div>

        <dl className="tactile-subframe divide-y divide-[#d4cec2] rounded-lg px-4 text-sm">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[#4a4439]">Scheduled Layover</dt>
            <dd className="shrink-0 whitespace-nowrap font-mono font-semibold tabular-nums text-[#1f1d1a]">
              {formatMins(scheduledLayover, { signed: true })} min
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[#4a4439]">Incoming Train Delay</dt>
            <dd className="shrink-0 whitespace-nowrap font-mono font-semibold tabular-nums text-[#b45309]">
              {delayDisplay}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="inline-flex items-center gap-1.5 text-[#4a4439]">
              <span>Signal Uncertainty Buffer</span>
              <span
                title={uncertaintyTooltip}
                className="inline-flex cursor-help items-center text-[#7c7467] hover:text-[#1b61c6]"
                aria-label={uncertaintyTooltip}
              >
                <Info className="h-3.5 w-3.5" />
              </span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap font-mono font-semibold tabular-nums text-[#b91c1c]">
              {uncertaintyDisplay}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-[#4a4439]">
              Transfer Time Needed
              <span className="ml-2 text-xs text-[#736b5e]">
                ({PROFILE_LABELS[trip.transfer_profile] ?? trip.transfer_profile},{" "}
                {formatMins(evaluation.transfer_buffer_mins)}m total)
              </span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap font-mono font-semibold tabular-nums text-[#1b61c6]">
              −{formatMins(evaluation.transfer_buffer_mins)} min
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-3 font-semibold">
            <dt className="text-[#1c1915]">Time to Spare</dt>
            <dd className={`shrink-0 whitespace-nowrap font-mono text-base tabular-nums ${marginTone}`}>
              {formatMins(evaluation.margin_mins, { signed: true })} min
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
