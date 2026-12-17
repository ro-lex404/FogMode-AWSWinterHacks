"use client";

import { useState } from "react";
import { AlertCircle, CloudFog, RefreshCw, Server } from "lucide-react";
import { AlertActivityLog } from "@/components/AlertActivityLog";
import { FallbackRoutesList } from "@/components/FallbackRoutesList";
import { FogSimulatorControls } from "@/components/FogSimulatorControls";
import { MarginBreakdownCard } from "@/components/MarginBreakdownCard";
import { RiskStatusBanner } from "@/components/RiskStatusBanner";
import { TripSetupForm } from "@/components/TripSetupForm";
import { API_BASE_URL, createTrip, stepTrip } from "@/lib/api";
import type {
  ActivityLogEntry,
  CreateTripPayload,
  ReplayScenarioName,
  TelemetryMode,
  TripApiResponse,
} from "@/lib/types";

function buildActivityEntry(res: TripApiResponse): ActivityLogEntry {
  const { evaluation, telemetry, alert } = res;
  const notif = evaluation.notification;

  let suppressedType: ActivityLogEntry["suppressedType"] = "NONE";
  if (!notif.should_notify) {
    if (notif.previous_notified_state === null && evaluation.risk_state === "SAFE") {
      suppressedType = "INITIAL_SAFE";
    } else if (
      evaluation.risk_state === "SAFE" &&
      notif.previous_notified_state !== "SAFE"
    ) {
      suppressedType = "HYSTERESIS";
    } else {
      suppressedType = "DUPLICATE";
    }
  }

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString().slice(11, 19) + " UTC",
    scenarioLabel: telemetry.scenario_name ?? telemetry.source,
    riskState: evaluation.risk_state,
    previousNotifiedState: notif.previous_notified_state,
    newNotifiedState: notif.new_notified_state,
    marginMins: evaluation.margin_mins,
    confidence: evaluation.telemetry_confidence,
    shouldNotify: notif.should_notify,
    reason: notif.reason,
    dryRun: Boolean(alert?.dry_run),
    suppressedType,
    note: telemetry.note,
  };
}

export default function FogModeDashboard() {
  const [activeData, setActiveData] = useState<TripApiResponse | null>(null);
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreateTrip = async (payload: CreateTripPayload) => {
    setLoading(true);
    setError(null);
    try {
      const res = await createTrip(payload);
      setActiveData(res);
      setActivityLog([buildActivityEntry(res)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create trip");
    } finally {
      setLoading(false);
    }
  };

  const handleStep = async (options?: {
    scenario?: ReplayScenarioName;
    telemetry_mode?: TelemetryMode;
  }) => {
    if (!activeData) return;
    setLoading(true);
    setError(null);
    try {
      const res = await stepTrip(activeData.trip.trip_id, options);
      setActiveData(res);
      setActivityLog((prev) => [buildActivityEntry(res), ...prev].slice(0, 12));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to evaluate step");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080d18] text-slate-100">
      {/* Top Transit-Control Header */}
      <header className="border-b border-slate-800/90 bg-slate-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-sky-500/40 bg-sky-950/60 text-sky-400">
              <CloudFog className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-100">
                FOG MODE
                <span className="ml-2 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-normal text-sky-300">
                  AWS WINTER HACKS
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                2-Leg Winter Train Connection Risk &amp; Fallback Console
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
            <Server className="h-3.5 w-3.5 text-slate-500" />
            <span>API:</span>
            <span className="rounded bg-slate-900 px-2 py-0.5 text-slate-300">
              {API_BASE_URL}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {error && (
          <div className="flex items-start gap-2.5 rounded-md border border-rose-700/80 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div>
              <span className="font-semibold">API Error:</span> {error}
              <span className="ml-2 text-rose-300/80">
                (Ensure backend is running at {API_BASE_URL})
              </span>
            </div>
          </div>
        )}

        <TripSetupForm loading={loading} onSubmit={handleCreateTrip} />

        {activeData ? (
          <div className="space-y-5">
            <RiskStatusBanner
              trip={activeData.trip}
              evaluation={activeData.evaluation}
              telemetry={activeData.telemetry}
            />

            <FogSimulatorControls
              currentScenario={activeData.telemetry.scenario_name}
              currentStep={activeData.trip.replay_step}
              telemetryMode={activeData.trip.telemetry_mode}
              loading={loading}
              onStepNext={() => handleStep()}
              onJumpScenario={(scenario) => handleStep({ scenario })}
              onSwitchMode={(telemetry_mode) => handleStep({ telemetry_mode })}
            />

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <MarginBreakdownCard
                trip={activeData.trip}
                evaluation={activeData.evaluation}
              />
              <FallbackRoutesList
                trip={activeData.trip}
                evaluation={activeData.evaluation}
              />
            </div>

            <AlertActivityLog entries={activityLog} />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-800 bg-slate-900/30 px-6 py-12 text-center">
            <RefreshCw className="mb-3 h-6 w-6 text-slate-600" />
            <p className="text-sm font-medium text-slate-300">
              No active trip monitored yet
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              Select a 1-click winter fog preset above or enter your two-leg train schedule
              to start evaluating connection margin, staleness penalties, and fallback routes.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
