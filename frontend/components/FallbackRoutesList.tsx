"use client";

import { Bus, CheckCircle2, Clock, Compass, TrainFront } from "lucide-react";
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
  const earliestUtc = evaluation.earliest_reachable_departure.slice(11, 16);

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Actionable Fallback Routing
          </h3>
        </div>
        <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-sky-300">
          {corridor}
        </span>
      </div>

      {evaluation.risk_state === "SAFE" ? (
        <div className="flex items-start gap-3 rounded-md border border-emerald-900/60 bg-emerald-950/25 p-3.5 text-xs text-emerald-200/90">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div>
            <p className="font-semibold text-emerald-200">
              Primary connection is SAFE — fallbacks on standby
            </p>
            <p className="mt-0.5 text-slate-400">
              If margin drops below +20 min, Fog Mode automatically attaches the next 2
              reachable trains/buses departing after your effective arrival + transfer buffer.
            </p>
          </div>
        </div>
      ) : evaluation.fallbacks.length === 0 ? (
        <div className="rounded-md border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-400">
          No curated fallback departures found after{" "}
          <span className="font-mono text-slate-200">{earliestUtc} UTC</span> for{" "}
          <span className="font-mono text-slate-200">{corridor}</span>.
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-400">
            Next 2 reachable alternatives departing at or after{" "}
            <span className="font-mono text-slate-200">{earliestUtc} UTC</span> (effective
            arrival + {evaluation.transfer_buffer_mins}m transfer buffer):
          </p>
          {evaluation.fallbacks.map((fb, idx) => {
            const isBus = fb.mode.toUpperCase() === "BUS";
            return (
              <div
                key={`${fb.route_key}-${fb.departure_time}-${idx}`}
                className="flex flex-col gap-2 rounded-md border border-slate-700/80 bg-slate-950/80 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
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
                    <span className="text-sm font-semibold text-slate-100">
                      {fb.service_name}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{fb.station_note}</p>
                </div>

                <div className="flex shrink-0 items-center gap-4 border-t border-slate-800 pt-2 font-mono sm:border-t-0 sm:pt-0">
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-slate-500">Departs</div>
                    <div className="text-base font-bold text-slate-100">
                      {fb.departure_time}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-slate-500">Duration</div>
                    <div className="inline-flex items-center gap-1 text-xs text-slate-300">
                      <Clock className="h-3 w-3 text-slate-500" />
                      {formatDuration(fb.duration_mins)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
