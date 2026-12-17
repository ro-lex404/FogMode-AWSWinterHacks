"use client";

import { CloudFog, Play, Radio, RefreshCw } from "lucide-react";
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
  { name: "NORMAL", label: "Normal", hint: "Step 0" },
  { name: "FOG_SPIKE", label: "Fog Spike", hint: "Step 1" },
  { name: "TELEMETRY_DROPOUT", label: "Telemetry Dropout", hint: "Step 2" },
  { name: "MISSED_CONNECTION", label: "Missed Conn.", hint: "Step 3" },
  { name: "RECOVERED", label: "Recovered", hint: "Step 4" },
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
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <CloudFog className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Fog Timeline Simulator
          </h3>
          <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
            Step {currentStep} / 4
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-700 bg-slate-950 p-0.5 text-xs font-mono">
            <button
              type="button"
              disabled={loading}
              onClick={() => onSwitchMode("REPLAY")}
              className={`rounded px-2.5 py-1 transition ${
                telemetryMode === "REPLAY"
                  ? "bg-sky-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              REPLAY
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => onSwitchMode("LIVE")}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 transition ${
                telemetryMode === "LIVE"
                  ? "bg-sky-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Radio className="h-3 w-3" /> LIVE
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onStepNext}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            {loading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Step Next (+1 Tick)
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {SCENARIO_BUTTONS.map((btn) => {
          const isActive = currentScenario === btn.name;
          return (
            <button
              key={btn.name}
              type="button"
              disabled={loading}
              onClick={() => onJumpScenario(btn.name)}
              className={`flex flex-col items-start rounded-md border px-3 py-2 text-left transition disabled:opacity-50 ${
                isActive
                  ? "border-sky-500 bg-sky-950/60 text-sky-100"
                  : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600 hover:bg-slate-900"
              }`}
            >
              <span className="text-xs font-semibold">{btn.label}</span>
              <span className="font-mono text-[10px] text-slate-400">{btn.hint}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
