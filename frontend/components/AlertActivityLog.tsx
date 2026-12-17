"use client";

import { BellOff, BellRing, History, Shield } from "lucide-react";
import type { ActivityLogEntry, RiskState } from "@/lib/types";

interface AlertActivityLogProps {
  entries: ActivityLogEntry[];
}

const STATE_PILL: Record<RiskState, string> = {
  SAFE: "text-emerald-300 bg-emerald-950/70 border-emerald-700/60",
  AT_RISK: "text-amber-300 bg-amber-950/70 border-amber-700/60",
  MISSED: "text-rose-300 bg-rose-950/70 border-rose-700/60",
};

export function AlertActivityLog({ entries }: AlertActivityLogProps) {
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            SNS Alert &amp; Hysteresis Activity Log
          </h3>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          {entries.length} tick{entries.length === 1 ? "" : "s"}
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="text-xs text-slate-400">
          Step the simulator to inspect SNS alert triggers vs. hysteresis suppression.
        </p>
      ) : (
        <ol className="space-y-2.5">
          {entries.map((entry) => {
            const transition = entry.previousNotifiedState
              ? `${entry.previousNotifiedState} → ${entry.newNotifiedState}`
              : `INIT → ${entry.newNotifiedState}`;

            return (
              <li
                key={entry.id}
                className="rounded-md border border-slate-800/90 bg-slate-950/70 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${STATE_PILL[entry.riskState]}`}
                    >
                      {entry.riskState}
                    </span>
                    <span className="font-mono font-semibold text-slate-200">
                      {entry.scenarioLabel}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      ({entry.marginMins >= 0 ? "+" : ""}
                      {entry.marginMins.toFixed(1)}m)
                    </span>
                  </div>

                  {entry.shouldNotify ? (
                    <span className="inline-flex items-center gap-1 rounded border border-sky-500/60 bg-sky-950/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-200">
                      <BellRing className="h-3 w-3 text-sky-400" />
                      {entry.dryRun ? "SNS ALERT FIRED (DRY RUN)" : "SNS ALERT FIRED"} •{" "}
                      {entry.reason}
                    </span>
                  ) : entry.suppressedType === "HYSTERESIS" ? (
                    <span className="inline-flex items-center gap-1 rounded border border-amber-700/60 bg-amber-950/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                      <Shield className="h-3 w-3" />
                      HYSTERESIS HELD (&lt; +25m)
                    </span>
                  ) : entry.suppressedType === "DUPLICATE" ? (
                    <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                      <BellOff className="h-3 w-3 text-slate-400" />
                      DUPLICATE SUPPRESSED
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900/70 px-2 py-0.5 font-mono text-[10px] text-slate-400">
                      BASELINE SAFE (NO ALERT)
                    </span>
                  )}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span className="font-mono">
                    Notified State: <strong className="text-slate-300">{transition}</strong> •
                    Confidence: {entry.confidence}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {entry.timestamp}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
