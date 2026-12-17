"use client";

import { AlertTriangle, Database, Radio, ShieldCheck, Wifi } from "lucide-react";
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
    container: "bg-emerald-950/80 border-emerald-700/60 text-emerald-200",
    dot: "bg-emerald-400",
    label: "Signal Fresh",
  },
  DEGRADED: {
    container: "bg-amber-950/80 border-amber-600/70 text-amber-200",
    dot: "bg-amber-400",
    label: "Signal Delayed",
  },
  STALE: {
    container: "bg-rose-950/80 border-rose-600/80 text-rose-200",
    dot: "bg-rose-400 animate-pulse",
    label: "Signal Stale",
  },
};

const DATA_SOURCE_STYLES: Record<
  DataSourceType,
  { badge: string; label: string }
> = {
  LIVE_API: {
    badge: "border-emerald-500/70 bg-emerald-950 text-emerald-200",
    label: "LIVE_API",
  },
  FALLBACK_CACHE: {
    badge: "border-amber-500/70 bg-amber-950 text-amber-200",
    label: "FALLBACK_CACHE",
  },
  REPLAY_SIMULATION: {
    badge: "border-sky-600/70 bg-slate-950 text-sky-200",
    label: "REPLAY_SIMULATION",
  },
};

export function TelemetryFreshnessBadge({
  confidence,
  ageMins,
  telemetry,
}: TelemetryFreshnessBadgeProps) {
  const style = CONFIDENCE_STYLES[confidence];
  const dataSource: DataSourceType =
    telemetry.data_source ?? "REPLAY_SIMULATION";
  const dsStyle = DATA_SOURCE_STYLES[dataSource];
  const roundedAge = Math.round(ageMins);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        className={`inline-flex flex-wrap items-center gap-2 rounded-md border px-3 py-1.5 text-xs ${style.container}`}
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
        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[11px] font-semibold tracking-wide ${dsStyle.badge}`}
        title={`Data source: ${dataSource} (${telemetry.source})`}
      >
        {dataSource === "LIVE_API" ? (
          <Wifi className="h-3.5 w-3.5 text-emerald-400" />
        ) : dataSource === "FALLBACK_CACHE" ? (
          <Database className="h-3.5 w-3.5 text-amber-400" />
        ) : (
          <Radio className="h-3.5 w-3.5 text-sky-400" />
        )}
        {dsStyle.label}
      </span>
    </div>
  );
}
