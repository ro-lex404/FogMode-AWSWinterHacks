"use client";

import { AlertTriangle, Database, Radio, ShieldCheck, Wifi } from "lucide-react";
import { formatProviderName } from "@/lib/time";
import type {
  DataSourceType,
  TelemetryConfidence,
  TelemetrySnapshot,
} from "@/lib/types";

interface TelemetryFreshnessBadgeProps {
  confidence: TelemetryConfidence;
  ageMins: number;
  telemetry: TelemetrySnapshot;
}

const CONFIDENCE_STYLES: Record<
  TelemetryConfidence,
  { container: string; dot: string; label: string }
> = {
  HIGH: {
    container: "bg-[#e7f3eb] border-[#9ec5ab] text-[#14532d]",
    dot: "bg-[#16a34a]",
    label: "Signal Fresh",
  },
  DEGRADED: {
    container: "bg-[#fcf2db] border-[#d4aa5b] text-[#7c3d0b]",
    dot: "bg-[#d97706]",
    label: "Signal Delayed",
  },
  STALE: {
    container: "bg-[#fbe7e7] border-[#d69191] text-[#881313]",
    dot: "bg-[#dc2626] animate-pulse",
    label: "Signal Stale",
  },
};

const DATA_SOURCE_STYLES: Record<DataSourceType, string> = {
  LIVE_API: "border-[#8ec09f] bg-[#e7f3eb] text-[#14532d]",
  FALLBACK_CACHE: "border-[#d4aa5b] bg-[#fcf2db] text-[#7c3d0b]",
  REPLAY_SIMULATION: "border-[#bfb7a8] bg-[#e9e4da] text-[#4b453b]",
};

export function TelemetryFreshnessBadge({
  confidence,
  ageMins,
  telemetry,
}: TelemetryFreshnessBadgeProps) {
  const style = CONFIDENCE_STYLES[confidence];
  const dataSource: DataSourceType =
    telemetry.data_source ?? "REPLAY_SIMULATION";
  const roundedAge = Math.round(ageMins);

  const sourceLabel =
    dataSource === "LIVE_API"
      ? `Live Feed · ${formatProviderName(telemetry.source)}`
      : dataSource === "FALLBACK_CACHE"
      ? "Fallback Cache"
      : "Replay Simulation";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        className={`inline-flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1 text-xs shadow-[inset_0_1px_2px_rgba(35,30,22,0.08)] ${style.container}`}
      >
        <span className={`h-2 w-2 rounded-full ${style.dot}`} />
        {confidence === "HIGH" ? (
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        ) : confidence === "DEGRADED" ? (
          <Radio className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="font-semibold">{style.label}</span>
        <span className="opacity-85">• Updated {roundedAge}m ago</span>
        {confidence !== "HIGH" && (
          <span className="text-[11px] opacity-90">
            — ETA uncertain, extra buffer applied
          </span>
        )}
      </div>

      <span
        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold shadow-[inset_0_1px_2px_rgba(35,30,22,0.08)] ${DATA_SOURCE_STYLES[dataSource]}`}
        title={`Telemetry source: ${sourceLabel}`}
      >
        <span
          className={`h-2 w-2 rounded-full animate-pulse ${
            dataSource === "LIVE_API"
              ? "bg-[#16a34a]"
              : dataSource === "FALLBACK_CACHE"
              ? "bg-[#d97706]"
              : "bg-[#1b61c6]"
          }`}
        />
        {dataSource === "LIVE_API" ? (
          <Wifi className="h-3.5 w-3.5 text-[#15803d]" />
        ) : dataSource === "FALLBACK_CACHE" ? (
          <Database className="h-3.5 w-3.5 text-[#b45309]" />
        ) : (
          <Radio className="h-3.5 w-3.5 text-[#1b61c6]" />
        )}
        {sourceLabel}
      </span>
    </div>
  );
}
