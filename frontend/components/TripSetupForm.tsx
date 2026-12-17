"use client";

import { FormEvent, useState } from "react";
import { Mail, Radio, Rocket, TrainFront, Zap } from "lucide-react";
import type {
  CreateTripPayload,
  TelemetryMode,
  TransferProfile,
} from "@/lib/types";

interface TripSetupFormProps {
  loading: boolean;
  onSubmit: (payload: CreateTripPayload) => Promise<void>;
}

interface DemoPreset {
  id: string;
  label: string;
  subtitle: string;
  payload: CreateTripPayload;
}

const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "fog-corridor",
    label: "Delhi → Kanpur → Varanasi",
    subtitle: "Fog Corridor • Family Luggage (+25m)",
    payload: {
      leg1_train: "12302",
      leg2_train: "22436",
      leg1_scheduled_arrival: "2026-12-18T07:30:00Z",
      leg2_scheduled_departure: "2026-12-18T08:55:00Z",
      junction_code: "CNB",
      destination_code: "BSB",
      transfer_profile: "family_luggage",
      base_transfer_mins: 10,
      telemetry_mode: "REPLAY",
    },
  },
  {
    id: "kanpur-lucknow",
    label: "Kanpur → Lucknow Shuttle",
    subtitle: "Tight Transfer • Elderly/Wheelchair (+35m)",
    payload: {
      leg1_train: "12418",
      leg2_train: "12004",
      leg1_scheduled_arrival: "2026-12-18T06:20:00Z",
      leg2_scheduled_departure: "2026-12-18T07:45:00Z",
      junction_code: "CNB",
      destination_code: "LKO",
      transfer_profile: "elderly_wheelchair",
      base_transfer_mins: 10,
      telemetry_mode: "REPLAY",
    },
  },
  {
    id: "ndls-jammu",
    label: "New Delhi → Jammu Winter",
    subtitle: "Cross-Terminal • Inter-Station Cab (+50m)",
    payload: {
      leg1_train: "12951",
      leg2_train: "22439",
      leg1_scheduled_arrival: "2026-12-18T07:15:00Z",
      leg2_scheduled_departure: "2026-12-18T09:00:00Z",
      junction_code: "NDLS",
      destination_code: "JAT",
      transfer_profile: "inter_station_cab",
      base_transfer_mins: 10,
      telemetry_mode: "REPLAY",
    },
  },
];

const PROFILE_OPTIONS: Array<{ value: TransferProfile; label: string }> = [
  { value: "solo_light", label: "Solo Light (+10 min)" },
  { value: "family_luggage", label: "Family & Luggage (+25 min)" },
  { value: "elderly_wheelchair", label: "Elderly / Wheelchair (+35 min)" },
  { value: "inter_station_cab", label: "Inter-Station Cab (+50 min)" },
];

export function TripSetupForm({ loading, onSubmit }: TripSetupFormProps) {
  const [form, setForm] = useState<CreateTripPayload>(DEMO_PRESETS[0].payload);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSubmit(form);
  };

  const launchPreset = async (preset: DemoPreset) => {
    const merged: CreateTripPayload = {
      ...preset.payload,
      user_email: form.user_email,
    };
    setForm(merged);
    await onSubmit(merged);
  };

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/75 p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <TrainFront className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
            Configure 2-Leg Connection
          </h2>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          Train A → Junction → Train B
        </span>
      </div>

      {/* 1-Click Demo Presets */}
      <div className="mb-5">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-sky-300">
          <Zap className="h-3.5 w-3.5" />
          1-Click Demo Presets
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {DEMO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={loading}
              onClick={() => launchPreset(preset)}
              className="rounded-md border border-slate-700/80 bg-slate-950/75 px-3 py-2 text-left transition hover:border-sky-500/80 hover:bg-slate-900 disabled:opacity-50"
            >
              <div className="text-xs font-semibold text-slate-100">
                {preset.label}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {preset.subtitle}
              </div>
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="block text-xs text-slate-300">
            Leg 1 Train
            <input
              required
              value={form.leg1_train}
              onChange={(e) => setForm({ ...form, leg1_train: e.target.value })}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Leg 2 Train
            <input
              required
              value={form.leg2_train}
              onChange={(e) => setForm({ ...form, leg2_train: e.target.value })}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Junction Code
            <input
              required
              value={form.junction_code}
              onChange={(e) =>
                setForm({ ...form, junction_code: e.target.value.toUpperCase() })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs uppercase text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Destination Code
            <input
              required
              value={form.destination_code}
              onChange={(e) =>
                setForm({ ...form, destination_code: e.target.value.toUpperCase() })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs uppercase text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-300">
            Leg 1 Scheduled Arrival (ISO UTC)
            <input
              required
              value={form.leg1_scheduled_arrival}
              onChange={(e) =>
                setForm({ ...form, leg1_scheduled_arrival: e.target.value })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Leg 2 Scheduled Departure (ISO UTC)
            <input
              required
              value={form.leg2_scheduled_departure}
              onChange={(e) =>
                setForm({ ...form, leg2_scheduled_departure: e.target.value })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block text-xs text-slate-300">
            Transfer Profile
            <select
              value={form.transfer_profile}
              onChange={(e) =>
                setForm({
                  ...form,
                  transfer_profile: e.target.value as TransferProfile,
                })
              }
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              {PROFILE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs text-slate-300">
            <span className="inline-flex items-center gap-1">
              <Mail className="h-3 w-3 text-slate-400" /> SNS Alert Email (Optional)
            </span>
            <input
              type="email"
              placeholder="passenger@example.com"
              value={form.user_email ?? ""}
              onChange={(e) => setForm({ ...form, user_email: e.target.value })}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            />
          </label>

          <div className="text-xs text-slate-300">
            Telemetry Mode
            <div className="mt-1 grid grid-cols-2 rounded border border-slate-700 bg-slate-950 p-0.5 font-mono">
              {(["REPLAY", "LIVE"] as TelemetryMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setForm({ ...form, telemetry_mode: mode })}
                  className={`inline-flex items-center justify-center gap-1 rounded py-1 text-[11px] transition ${
                    form.telemetry_mode === mode
                      ? "bg-sky-600 font-semibold text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {mode === "LIVE" && <Radio className="h-3 w-3" />}
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            <Rocket className="h-3.5 w-3.5" />
            {loading ? "Starting Monitor..." : "Start Monitoring Trip"}
          </button>
        </div>
      </form>
    </section>
  );
}
