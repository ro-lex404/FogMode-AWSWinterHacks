"use client";

import { Bus, CheckCircle2, Clock, Compass, TrainFront } from "lucide-react";
import { formatScheduleTimeIST, formatTimeIST } from "@/lib/time";
import type { EvaluationResult, TripRecord } from "@/lib/types";

interface FallbackRoutesListProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
}

function formatDuration(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function FallbackRoutesList({
  trip,
  evaluation,
}: FallbackRoutesListProps) {
  const corridor = `${trip.junction_code} → ${trip.destination_code}`;
  const earliestIST = formatTimeIST(evaluation.earliest_reachable_departure);
  const isUrgent = evaluation.risk_state !== "SAFE";

  return (
    <section
      className={`rounded-xl border p-5 transition-colors ${
        isUrgent
          ? "border-sky-500/60 bg-slate-900/90 shadow-lg"
          : "border-slate-800 bg-slate-900/70"
      }`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            {isUrgent ? "Next Reachable Backup Trains & Buses" : "Backup Trains & Buses"}
          </h3>
        </div>
        <span className="rounded bg-slate-800 px-2.5 py-0.5 font-mono text-xs text-sky-300">
          {corridor}
        </span>
      </div>

      {evaluation.risk_state === "SAFE" ? (
        <div className="flex items-start gap-3 rounded-lg border border-emerald-900/60 bg-emerald-950/25 p-4 text-xs text-emerald-200/90">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div>
            <p className="font-semibold text-emerald-200">
              No backup needed right now
            </p>
            <p className="mt-0.5 text-slate-400">
              If fog delays push your spare time below 20 minutes, the next 2 reachable
              trains or buses from {trip.junction_code} will automatically appear here.
            </p>
          </div>
        </div>
      ) : evaluation.fallbacks.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
          No scheduled backup services found after{" "}
          <span className="font-mono text-slate-200">{earliestIST}</span> for{" "}
          <span className="font-mono text-slate-200">{corridor}</span>.
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-slate-300">
            Catchable after <strong className="font-mono text-sky-300">{earliestIST}</strong>{" "}
            (includes your {evaluation.transfer_buffer_mins} min transfer time):
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {evaluation.fallbacks.map((fb, idx) => {
              const isBus = fb.mode.toUpperCase() === "BUS";
              return (
                <div
                  key={`${fb.route_key}-${fb.departure_time}-${idx}`}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-slate-700/80 bg-slate-950/85 p-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          isBus
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-sky-500/20 text-sky-300"
                        }`}
                      >
                        {isBus ? (
                          <Bus className="h-3 w-3" />
                        ) : (
                          <TrainFront className="h-3 w-3" />
                        )}
                        {fb.mode}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-400">
                        <Clock className="h-3 w-3" />
                        {formatDuration(fb.duration_mins)}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-100">
                      {fb.service_name}
                    </div>
                    <p className="text-xs text-slate-400">{fb.station_note}</p>
                  </div>

                  <div className="flex items-baseline justify-between border-t border-slate-800 pt-2.5">
                    <span className="text-[11px] text-slate-500">Departs</span>
                    <span className="font-mono text-base font-bold text-sky-300">
                      {formatScheduleTimeIST(fb.departure_time)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
