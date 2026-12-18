"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, FlaskConical, Play, Radio, RefreshCw } from "lucide-react";
import type { ReplayScenarioName, TelemetryMode } from "@/lib/types";

interface FogSimulatorControlsProps {
  currentScenario: string | null;
  currentStep: number;
  telemetryMode: TelemetryMode;
  loading: boolean;
  onStepNext: () => void;
  onJumpScenario: (scenario: ReplayScenarioName) => void;
  onSwitchMode: (mode: TelemetryMode) => void;
}

const SCENARIO_BUTTONS: Array<{
  name: ReplayScenarioName;
  label: string;
  hint: string;
}> = [
  { name: "NORMAL", label: "Normal", hint: "Clear run" },
  { name: "FOG_SPIKE", label: "Fog Delay", hint: "At Risk" },
  { name: "TELEMETRY_DROPOUT", label: "Signal Lost", hint: "Stale GPS" },
  { name: "MISSED_CONNECTION", label: "Severe Hold", hint: "Missed" },
  { name: "RECOVERED", label: "Fog Cleared", hint: "Recovered" },
];

export function FogSimulatorControls({
  currentScenario,
  currentStep,
  telemetryMode,
  loading,
  onStepNext,
  onJumpScenario,
  onSwitchMode,
}: FogSimulatorControlsProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <aside className="tactile-panel rounded-xl p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-2 text-left text-xs font-semibold text-[#332e27] hover:text-[#1b61c6]"
        >
          <FlaskConical className="h-4 w-4 text-[#1b61c6]" />
          <span>Hackathon Demo Simulator</span>
          <span className="tactile-pill rounded px-2 py-0.5 font-mono text-[10px] font-medium">
            {telemetryMode === "LIVE" ? "LIVE" : `Stage ${currentStep + 1} of 5`}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-[#6b6356]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[#6b6356]" />
          )}
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Recessed Toggle Switch */}
          <div className="tactile-recessed inline-flex rounded-md p-0.5 font-mono text-[11px]">
            <button
              type="button"
              disabled={loading}
              onClick={() => onSwitchMode("REPLAY")}
              className={`rounded px-2.5 py-1 font-semibold transition ${
                telemetryMode === "REPLAY"
                  ? "tactile-btn-primary"
                  : "text-[#5c5549] hover:text-[#1f1d1a]"
              }`}
            >
              REPLAY
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => onSwitchMode("LIVE")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold transition ${
                telemetryMode === "LIVE"
                  ? "tactile-btn-primary"
                  : "text-[#5c5549] hover:text-[#1f1d1a]"
              }`}
            >
              <Radio className="h-3 w-3" /> LIVE
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onStepNext}
            className="tactile-btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {loading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            Simulate Fog Step →
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-[#c5beb0] pt-3 sm:grid-cols-5">
          {SCENARIO_BUTTONS.map((btn) => {
            const isActive = currentScenario === btn.name;
            return (
              <button
                key={btn.name}
                type="button"
                disabled={loading}
                onClick={() => onJumpScenario(btn.name)}
                className={`flex flex-col items-start rounded-lg px-3 py-2 text-left disabled:opacity-50 ${
                  isActive ? "tactile-btn-primary" : "tactile-btn"
                }`}
              >
                <span className="text-xs font-semibold">{btn.label}</span>
                <span
                  className={`text-[10px] ${
                    isActive ? "text-blue-100" : "text-[#6a6255]"
                  }`}
                >
                  {btn.hint}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}
