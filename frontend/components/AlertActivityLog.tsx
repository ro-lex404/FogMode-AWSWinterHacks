"use client";

import { BellOff, BellRing, Clock, History, Shield } from "lucide-react";
import { formatMins } from "@/lib/time";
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
  SAFE: "text-[#14532d] bg-[#e6f4ec] border-[#8cc2a0]",
  AT_RISK: "text-[#7c3d0b] bg-[#fef3dc] border-[#d9a648]",
  MISSED: "text-[#881313] bg-[#fde8e8] border-[#d98484]",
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
    <section className="tactile-panel overflow-hidden rounded-xl">
      <div className="flex items-center justify-between border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#1b61c6]" />
          <h3 className="text-sm font-semibold text-[#23201b]">Alert History</h3>
        </div>
        <span className="text-xs text-[#645d50]">
          {entries.length} update{entries.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="p-5">
        {entries.length === 0 ? (
          <p className="text-xs text-[#5c5549]">
            Alerts will appear here whenever your connection risk changes.
          </p>
        ) : (
          <ol className="space-y-2.5">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="tactile-recessed rounded-lg p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${STATE_PILL[entry.riskState]}`}
                    >
                      {STATE_LABEL[entry.riskState].toUpperCase()}
                    </span>
                    <span className="font-medium text-[#23201b]">
                      {describeTransition(entry)}
                    </span>
                  </div>

                  {entry.shouldNotify ? (
                    <span className="inline-flex items-center gap-1 rounded border border-[#1b61c6]/40 bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-[#134691]">
                      <BellRing className="h-3 w-3 text-[#1b61c6]" />
                      Alert Sent
                    </span>
                  ) : entry.suppressedType === "HYSTERESIS" ? (
                    <span
                      title="Waits until spare time reaches +25 min before sending an all-clear alert"
                      className="inline-flex cursor-help items-center gap-1 rounded border border-[#d9a648] bg-[#fef3dc] px-2 py-0.5 text-[11px] font-medium text-[#7c3d0b]"
                    >
                      <Shield className="h-3 w-3" />
                      Waiting for Steady Recovery
                    </span>
                  ) : entry.suppressedType === "DUPLICATE" ? (
                    <span className="inline-flex items-center gap-1 rounded border border-[#c0b8aa] bg-[#ebe6dc] px-2 py-0.5 text-[11px] font-medium text-[#544d42]">
                      <BellOff className="h-3 w-3 text-[#756d5f]" />
                      Duplicate Alert Skipped
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded border border-[#c7bfb2] bg-[#efebe2] px-2 py-0.5 text-[11px] text-[#5e574b]">
                      Monitoring Active
                    </span>
                  )}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#645d50]">
                  <span>
                    Spare time:{" "}
                    <strong className="font-mono text-[#23201b]">
                      {formatMins(entry.marginMins, { signed: true })}m
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#7a7264]">
                    <Clock className="h-3 w-3" />
                    {entry.timestamp}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
