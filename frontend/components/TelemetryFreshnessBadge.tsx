"use client";

import { AlertTriangle, Radio, ShieldCheck } from "lucide-react";
import type { TelemetryConfidence, TelemetrySnapshot } from "@/lib/types";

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
    label: "HIGH CONFIDENCE",
  },
  DEGRADED: {
    container: "bg-amber-950/80 border-amber-600/70 text-amber-200",
    dot: "bg-amber-400",
    label: "DEGRADED TELEMETRY",
  },
  STALE: {
    container: "bg-rose-950/80 border-rose-600/80 text-rose-200",
    dot: "bg-rose-400 animate-pulse",
    label: "STALE TELEMETRY",
  },
};

export function TelemetryFreshnessBadge({
  confidence,
  ageMins,
  telemetry,
}: TelemetryFreshnessBadgeProps) {
  const style = CONFIDENCE_STYLES[confidence];
  const roundedAge = Math.round(ageMins);

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-mono ${style.container}`}
    >
      <span className={`h-2 w-2 rounded-full ${style.dot}`} />
      {confidence === "HIGH" ? (
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
      ) : confidence === "DEGRADED" ? (
        <Radio className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="font-semibold tracking-wide">{style.label}</span>
      <span className="opacity-80">• Ping {roundedAge}m ago</span>
      <span className="rounded bg-slate-900/70 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
        {telemetry.source}
      </span>
      {confidence !== "HIGH" && (
        <span className="text-[11px] font-sans opacity-90">
          — ETA uncertain, staleness penalty active
        </span>
      )}
    </div>
  );
}
