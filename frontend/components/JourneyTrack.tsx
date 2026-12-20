"use client";

import { TrainFront } from "lucide-react";
import { formatMins } from "@/lib/time";
import type { EvaluationResult, RiskState, TelemetrySnapshot, TripRecord } from "@/lib/types";

interface JourneyTrackProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
  telemetry: TelemetrySnapshot;
}

const NODE_COLORS: Record<
  RiskState,
  { fill: string; ring: string; pill: string; suffix: string }
> = {
  SAFE: {
    fill: "bg-[#157347]",
    ring: "ring-[#157347]/25",
    pill: "border-[#9ec5ab] bg-[#e6f3eb] text-[#14532d]",
    suffix: "spare",
  },
  AT_RISK: {
    fill: "bg-[#c27803]",
    ring: "ring-[#c27803]/25",
    pill: "border-[#d4aa5b] bg-[#fcf2db] text-[#7c3d0b]",
    suffix: "tight",
  },
  MISSED: {
    fill: "bg-[#b91c1c]",
    ring: "ring-[#b91c1c]/25",
    pill: "border-[#d69191] bg-[#fbe7e7] text-[#881313]",
    suffix: "missed",
  },
};

function computeTrainPercent(step: number, delayMins: number, riskState: RiskState): number {
  // Position train along Leg 1 (14% to 84% of Leg 1 span) reacting smoothly to replay stage & delay
  const stepBase = [28, 52, 66, 44, 80][Math.max(0, Math.min(4, step))] ?? 48;
  const delayDrag = Math.min(20, Math.max(0, delayMins) * 0.14);
  const riskAdjust = riskState === "MISSED" ? -8 : riskState === "SAFE" ? 6 : 0;
  return Math.max(14, Math.min(84, Math.round(stepBase - delayDrag + riskAdjust)));
}

export function JourneyTrack({
  trip,
  evaluation,
  telemetry,
}: JourneyTrackProps) {
  const isDirect = trip.trip_type === "DIRECT";
  const node = NODE_COLORS[evaluation.risk_state];
  const trainPct = computeTrainPercent(
    trip.replay_step,
    evaluation.reported_delay_mins,
    evaluation.risk_state
  );

  const showFog =
    evaluation.risk_state !== "SAFE" || evaluation.staleness_penalty_mins > 0;
  const fogOpacity = !showFog
    ? 0
    : Math.min(
        0.9,
        0.3 +
          (evaluation.risk_state === "MISSED" ? 0.25 : 0.1) +
          (evaluation.staleness_penalty_mins / 45) * 0.35
      );

  const effectiveDelay =
    evaluation.reported_delay_mins + evaluation.staleness_penalty_mins;
  const junctionTag = isDirect
    ? `${formatMins(effectiveDelay, { signed: true })}m delay`
    : `${formatMins(evaluation.margin_mins, { signed: true })}m ${node.suffix}`;

  if (isDirect) {
    return (
      <div className="tactile-recessed relative overflow-hidden rounded-lg px-4 py-3.5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#645d50]">
          <span className="font-semibold text-[#23201b]">
            Direct Train {trip.leg2_train}
            <span className="ml-1.5 font-sans font-normal text-[#6b6356]">
              · {telemetry.last_station}
            </span>
          </span>
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold shadow-[inset_0_1px_1px_rgba(35,30,22,0.08)] ${node.pill}`}
          >
            {junctionTag}
          </span>
        </div>

        <div className="relative flex h-10 items-center">
          {showFog && (
            <div
              aria-hidden="true"
              style={{ opacity: fogOpacity }}
              className="animate-fog-drift pointer-events-none absolute inset-x-0 top-0 bottom-0 rounded-md bg-gradient-to-r from-[#cfd7e3]/20 via-[#b8c4d4]/75 to-[#cfd7e3]/20 blur-[3px] transition-opacity duration-500"
            />
          )}
          <span className="relative z-10 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[#1b61c6] bg-[#fbfaf6]" />
          <div className="relative mx-1.5 h-1.5 flex-1 overflow-hidden rounded-full bg-[#d3cdc1] shadow-[inset_0_1px_2px_rgba(0,0,0,0.2)]">
            <div
              style={{ width: `${trainPct}%` }}
              className="h-full rounded-full bg-gradient-to-r from-[#2c7be5] to-[#1b61c6] transition-all duration-700 ease-out"
            />
          </div>
          <div
            style={{ left: `calc(${trainPct}% - 12px)` }}
            className="absolute top-1/2 z-20 -translate-y-1/2 transition-all duration-700 ease-out"
          >
            <div className="flex h-6 w-6 items-center justify-center rounded-full border border-[#144996] bg-[#1b61c6] text-white shadow-md">
              <TrainFront className="h-3.5 w-3.5" />
            </div>
          </div>
          <span
            className={`relative z-20 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-[#fbfaf6] ring-4 ${node.fill} ${node.ring}`}
          />
        </div>

        <div className="mt-1 flex items-center justify-between text-[11px] font-mono">
          <span className="rail-board rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider">
            {trip.junction_code}
          </span>
          <span className="text-[10px] text-[#6b6356]">DIRECT SERVICE</span>
          <span className="rail-board rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider">
            {trip.destination_code}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="tactile-recessed relative overflow-hidden rounded-lg px-4 py-3.5">
      {/* Top micro-labels */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#645d50]">
        <span className="font-semibold text-[#23201b]">
          Train {trip.leg1_train}
          <span className="ml-1.5 font-sans font-normal text-[#6b6356]">
            · {telemetry.last_station}
          </span>
        </span>
        <span className="font-semibold text-[#23201b]">
          Train {trip.leg2_train} → {trip.destination_code}
        </span>
      </div>

      {/* Horizontal 2-Leg Railway Schematic */}
      <div className="relative flex items-center">
        {/* Leg 1 Track Container (55% width) */}
        <div className="relative flex h-10 w-[56%] items-center">
          {/* Atmospheric Fog Haze over Leg 1 */}
          {showFog && (
            <div
              aria-hidden="true"
              style={{ opacity: fogOpacity }}
              className="animate-fog-drift pointer-events-none absolute inset-x-0 top-0 bottom-0 rounded-md bg-gradient-to-r from-[#cfd7e3]/20 via-[#b8c4d4]/75 to-[#cfd7e3]/20 blur-[3px] transition-opacity duration-500"
            />
          )}

          {/* Origin pin */}
          <span className="relative z-10 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[#1b61c6] bg-[#fbfaf6]" />

          {/* Leg 1 Sleeper Track */}
          <div className="relative mx-1 h-1.5 flex-1 overflow-hidden rounded-full bg-[#d3cdc1] shadow-[inset_0_1px_2px_rgba(0,0,0,0.2)]">
            <div
              style={{ width: `${trainPct}%` }}
              className="h-full rounded-full bg-gradient-to-r from-[#2c7be5] to-[#1b61c6] transition-all duration-700 ease-out"
            />
          </div>

          {/* Animated Train Marker */}
          <div
            style={{ left: `calc(${trainPct}% - 12px)` }}
            className="absolute top-1/2 z-20 -translate-y-1/2 transition-all duration-700 ease-out"
            title={`Train ${trip.leg1_train} · Delay ${formatMins(evaluation.reported_delay_mins)}m`}
          >
            <div className="flex h-6 w-6 items-center justify-center rounded-full border border-[#144996] bg-[#1b61c6] text-white shadow-md">
              <TrainFront className="h-3.5 w-3.5" />
            </div>
          </div>
        </div>

        {/* Junction Handoff Node */}
        <div className="relative z-20 flex shrink-0 flex-col items-center px-1.5">
          <span
            className={`h-4 w-4 rounded-full border-2 border-[#fbfaf6] ring-4 transition-colors duration-500 ${node.fill} ${node.ring}`}
          />
        </div>

        {/* Leg 2 Track Container (remaining width) */}
        <div className="relative flex h-10 flex-1 items-center">
          <div className="mx-1 h-1.5 flex-1 rounded-full border-t border-dashed border-[#8a8274] bg-[#ded8cb]" />
          {/* Destination pin */}
          <span className="relative z-10 h-3 w-3 shrink-0 rounded-full border-2 border-[#3b362e] bg-[#efece4]" />
        </div>
      </div>

      {/* Bottom Station Labels + Junction Margin Pill */}
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono">
        <span className="text-[#6b6356]">LEG 1</span>

        <div className="flex items-center gap-1.5">
          <span className="rail-board rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider">
            {trip.junction_code}
          </span>
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold shadow-[inset_0_1px_1px_rgba(35,30,22,0.08)] ${node.pill}`}
          >
            {junctionTag}
          </span>
        </div>

        <span className="rail-board rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider">
          {trip.destination_code}
        </span>
      </div>
    </div>
  );
}
