"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CloudFog,
  Layers,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { AlertActivityLog } from "@/components/AlertActivityLog";
import { ArchitectureModal } from "@/components/ArchitectureModal";
import { FallbackRoutesList } from "@/components/FallbackRoutesList";
import { FogSimulatorControls } from "@/components/FogSimulatorControls";
import { LandingHero } from "@/components/LandingHero";
import { MarginBreakdownCard } from "@/components/MarginBreakdownCard";
import { RescueActionsCard } from "@/components/RescueActionsCard";
import { RescueAgentCard } from "@/components/RescueAgentCard";
import { RiskStatusBanner } from "@/components/RiskStatusBanner";
import { ScrollTrackIndicator } from "@/components/ScrollTrackIndicator";
import { SupportAgentDrawer } from "@/components/SupportAgentDrawer";
import { DEMO_PRESETS, TripSetupForm } from "@/components/TripSetupForm";
import { createTrip, stepTrip } from "@/lib/api";
import { formatTimeIST } from "@/lib/time";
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
    timestamp: formatTimeIST(new Date().toISOString()),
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
  const [showSetupForm, setShowSetupForm] = useState(false);
  const [showArchModal, setShowArchModal] = useState(false);
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreateTrip = async (payload: CreateTripPayload) => {
    setLoading(true);
    setError(null);
    try {
      const res = await createTrip(payload);
      setActiveData(res);
      setShowSetupForm(false);
      setActivityLog([buildActivityEntry(res)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start trip monitoring");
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
      setError(err instanceof Error ? err.message : "Could not refresh train status");
    } finally {
      setLoading(false);
    }
  };

  const handleResetToLanding = () => {
    setActiveData(null);
    setShowSetupForm(false);
    setError(null);
  };

  const scrollToSetup = () => {
    const el = document.getElementById("trip-setup");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="min-h-screen text-[#1f1d1a]">
      {/* Tactile Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-[#c4bdb0] bg-[#f3efe6] shadow-[0_1px_0_rgba(255,255,255,0.8)]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={handleResetToLanding}
            className="flex items-center gap-3 text-left"
          >
            <div className="tactile-btn flex h-9 w-9 items-center justify-center rounded-lg text-[#1b61c6]">
              <CloudFog className="h-5 w-5" />
            </div>
            <div>
              <div className="font-serif text-lg font-bold leading-tight tracking-tight text-[#1c1915]">
                Fog Mode
              </div>
              <p className="text-[11px] text-[#645d50]">
                Winter Train Connection Protection
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2">
            {activeData ? (
              <>
                <button
                  type="button"
                  onClick={handleResetToLanding}
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Overview
                </button>
                <button
                  type="button"
                  onClick={() => setShowSetupForm((prev) => !prev)}
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  {showSetupForm ? (
                    <>
                      <X className="h-3.5 w-3.5" /> Close
                    </>
                  ) : (
                    <>
                      <SlidersHorizontal className="h-3.5 w-3.5" /> Change Trip
                    </>
                  )}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={scrollToSetup}
                className="tactile-btn-primary rounded-md px-3.5 py-1.5 text-xs font-semibold"
              >
                Open App
              </button>
            )}
          </div>
        </div>
        <ScrollTrackIndicator />
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-7 pb-8 sm:px-6">
        {error && (
          <div className="flex items-start gap-2.5 rounded-lg border border-[#d98484] bg-[#fdeaea] px-4 py-3 text-xs text-[#881313] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#b91c1c]" />
            <div>
              <span className="font-semibold">Unable to reach service:</span> {error}
            </div>
          </div>
        )}

        {!activeData ? (
          <>
            <LandingHero
              loading={loading}
              onLaunchDemo={() => handleCreateTrip(DEMO_PRESETS[0].payload)}
              onScrollToSetup={scrollToSetup}
            />
            <TripSetupForm loading={loading} onSubmit={handleCreateTrip} />
          </>
        ) : (
          <div className="space-y-5">
            {showSetupForm && (
              <TripSetupForm loading={loading} onSubmit={handleCreateTrip} />
            )}

            {/* Hero: Status Banner + Reachable Backup Trains */}
            <RiskStatusBanner
              trip={activeData.trip}
              evaluation={activeData.evaluation}
              telemetry={activeData.telemetry}
            />

            <RescueAgentCard
              trip={activeData.trip}
              evaluation={activeData.evaluation}
            />

            <FallbackRoutesList
              trip={activeData.trip}
              evaluation={activeData.evaluation}
            />

            <RescueActionsCard
              trip={activeData.trip}
              evaluation={activeData.evaluation}
            />

            {/* Details Grid */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <MarginBreakdownCard
                trip={activeData.trip}
                evaluation={activeData.evaluation}
              />
              <AlertActivityLog entries={activityLog} />
            </div>

            {/* Bottom Collapsible Hackathon Demo Simulator */}
            <FogSimulatorControls
              currentScenario={activeData.telemetry.scenario_name}
              currentStep={activeData.trip.replay_step}
              telemetryMode={activeData.trip.telemetry_mode}
              loading={loading}
              onStepNext={() => handleStep({ telemetry_mode: "REPLAY" })}
              onJumpScenario={(scenario) =>
                handleStep({ scenario, telemetry_mode: "REPLAY" })
              }
              onSwitchMode={(telemetry_mode) => handleStep({ telemetry_mode })}
            />
          </div>
        )}
      </main>

      <footer className="mt-6 border-t border-[#d6cfc2] py-5 pb-16 text-center text-xs text-[#736b5e] sm:pb-6">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-3 px-4">
          <span className="font-medium text-[#5c5549]">
            Fog Mode · Winter Rail Protection
          </span>
          <button
            type="button"
            onClick={() => setShowArchModal(true)}
            className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold"
          >
            <Layers className="h-3 w-3 text-[#1b61c6]" />
            Architecture &amp; AWS Stack
          </button>
        </div>
      </footer>

      <ArchitectureModal
        open={showArchModal}
        onClose={() => setShowArchModal(false)}
      />

      <SupportAgentDrawer
        activeTrip={activeData?.trip ?? null}
        activeEvaluation={activeData?.evaluation ?? null}
      />
    </div>
  );
}
