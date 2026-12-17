"use client";

import { BellOff, BellRing, Clock, History, Shield } from "lucide-react";
import type { ActivityLogEntry, RiskState } from "@/lib/types";

interface AlertActivityLogProps {
  entries: ActivityLogEntry[];
}

const STATE_LABEL: Record<RiskState, string> = {
  SAFE: "Safe",
  AT_RISK: "At Risk",
  MISSED: "Missed",
};

const STATE_PILL: Record<RiskState, string> = {
  SAFE: "text-emerald-300 bg-emerald-950/70 border-emerald-700/60",
  AT_RISK: "text-amber-300 bg-amber-950/70 border-amber-700/60",
  MISSED: "text-rose-300 bg-rose-950/70 border-rose-700/60",
};

function describeTransition(entry: ActivityLogEntry): string {
  if (!entry.previousNotifiedState) {
    return `Started monitoring — status is ${STATE_LABEL[entry.newNotifiedState]}`;
  }
  if (entry.previousNotifiedState === entry.newNotifiedState) {
    return `Still ${STATE_LABEL[entry.riskState]} — no new alert needed`;
  }
  if (entry.reason === "RECOVERED") {
    return `Recovered from ${STATE_LABEL[entry.previousNotifiedState]} back to Safe`;
  }
  return `Changed from ${STATE_LABEL[entry.previousNotifiedState]} to ${STATE_LABEL[entry.newNotifiedState]}`;
}

export function AlertActivityLog({ entries }: AlertActivityLogProps) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-100">Alert History</h3>
        </div>
        <span className="text-xs text-slate-400">
          {entries.length} update{entries.length === 1 ? "" : "s"}
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="text-xs text-slate-400">
          Alerts will appear here whenever your connection risk changes.
        </p>
      ) : (
        <ol className="space-y-2.5">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="rounded-lg border border-slate-800/90 bg-slate-950/70 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${STATE_PILL[entry.riskState]}`}
                  >
                    {STATE_LABEL[entry.riskState].toUpperCase()}
                  </span>
                  <span className="font-medium text-slate-200">
                    {describeTransition(entry)}
                  </span>
                </div>

                {entry.shouldNotify ? (
                  <span className="inline-flex items-center gap-1 rounded border border-sky-500/60 bg-sky-950/80 px-2 py-0.5 text-[11px] font-semibold text-sky-200">
                    <BellRing className="h-3 w-3 text-sky-400" />
                    Alert Sent
                  </span>
                ) : entry.suppressedType === "HYSTERESIS" ? (
                  <span
                    title="Waits until spare time reaches +25 min before sending an all-clear alert"
                    className="inline-flex cursor-help items-center gap-1 rounded border border-amber-700/60 bg-amber-950/60 px-2 py-0.5 text-[11px] font-medium text-amber-200"
                  >
                    <Shield className="h-3 w-3" />
                    Waiting for Steady Recovery
                  </span>
                ) : entry.suppressedType === "DUPLICATE" ? (
                  <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                    <BellOff className="h-3 w-3 text-slate-400" />
                    Duplicate Alert Skipped
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900/70 px-2 py-0.5 text-[11px] text-slate-400">
                    Monitoring Active
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>
                  Spare time:{" "}
                  <strong className="font-mono text-slate-300">
                    {entry.marginMins >= 0 ? "+" : ""}
                    {entry.marginMins.toFixed(0)}m
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500">
                  <Clock className="h-3 w-3" />
                  {entry.timestamp}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
