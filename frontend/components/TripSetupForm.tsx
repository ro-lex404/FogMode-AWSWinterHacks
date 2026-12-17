"use client";

import { FormEvent, useState } from "react";
import { ChevronDown, ChevronUp, Clock, Mail, Rocket, TrainFront, Zap } from "lucide-react";
import { formatTimeIST, isoToISTInputTime, istInputTimeToIso } from "@/lib/time";
import type { CreateTripPayload, TransferProfile } from "@/lib/types";

interface TripSetupFormProps {
  loading: boolean;
  onSubmit: (payload: CreateTripPayload) => Promise<void>;
}

interface DemoPreset {
  id: string;
  label: string;
  subtitle: string;
  timeSummary: string;
  payload: CreateTripPayload;
}

const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "fog-corridor",
    label: "Delhi → Kanpur → Varanasi",
    subtitle: "Family & Luggage (+25m)",
    timeSummary: "8:30 AM → 9:55 AM IST",
    payload: {
      leg1_train: "12302",
      leg2_train: "22436",
      leg1_scheduled_arrival: "2026-12-18T08:30:00+05:30",
      leg2_scheduled_departure: "2026-12-18T09:55:00+05:30",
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
    subtitle: "Elderly / Wheelchair (+35m)",
    timeSummary: "7:45 AM → 9:10 AM IST",
    payload: {
      leg1_train: "12418",
      leg2_train: "12004",
      leg1_scheduled_arrival: "2026-12-18T07:45:00+05:30",
      leg2_scheduled_departure: "2026-12-18T09:10:00+05:30",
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
    subtitle: "Inter-Station Cab (+50m)",
    timeSummary: "8:00 AM → 9:45 AM IST",
    payload: {
      leg1_train: "12951",
      leg2_train: "22439",
      leg1_scheduled_arrival: "2026-12-18T08:00:00+05:30",
      leg2_scheduled_departure: "2026-12-18T09:45:00+05:30",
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
  const [showTimeEditor, setShowTimeEditor] = useState(false);

  const leg1TimeIST = isoToISTInputTime(form.leg1_scheduled_arrival);
  const leg2TimeIST = isoToISTInputTime(form.leg2_scheduled_departure);

  const updateTimes = (nextLeg1: string, nextLeg2: string) => {
    const crossesMidnight = nextLeg2 < nextLeg1;
    setForm((prev) => ({
      ...prev,
      leg1_scheduled_arrival: istInputTimeToIso(nextLeg1, "2026-12-18", false),
      leg2_scheduled_departure: istInputTimeToIso(
        nextLeg2,
        "2026-12-18",
        crossesMidnight
      ),
    }));
  };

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
    <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-5 shadow-lg">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrainFront className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Track Your Connecting Trains
          </h2>
        </div>
        <span className="text-xs text-slate-400">
          Pick a popular winter route or enter your trains below
        </span>
      </div>

      {/* 1-Click Route Presets */}
      <div className="mb-5">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-sky-300">
          <Zap className="h-3.5 w-3.5" />
          Quick Start Routes
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {DEMO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={loading}
              onClick={() => launchPreset(preset)}
              className="rounded-lg border border-slate-700/80 bg-slate-950/80 px-3.5 py-2.5 text-left transition hover:border-sky-500/80 hover:bg-slate-900 disabled:opacity-50"
            >
              <div className="text-xs font-semibold text-slate-100">
                {preset.label}
              </div>
              <div className="mt-1 font-mono text-[11px] text-sky-300">
                {preset.timeSummary}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {preset.subtitle}
              </div>
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 border-t border-slate-800/80 pt-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="block text-xs text-slate-300">
            Incoming Train
            <input
              required
              value={form.leg1_train}
              onChange={(e) => setForm({ ...form, leg1_train: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Connecting Train
            <input
              required
              value={form.leg2_train}
              onChange={(e) => setForm({ ...form, leg2_train: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Junction Station
            <input
              required
              value={form.junction_code}
              onChange={(e) =>
                setForm({ ...form, junction_code: e.target.value.toUpperCase() })
              }
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs uppercase text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Final Destination
            <input
              required
              value={form.destination_code}
              onChange={(e) =>
                setForm({ ...form, destination_code: e.target.value.toUpperCase() })
              }
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs uppercase text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </label>
        </div>

        {/* Transfer Profile + Optional Email */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-300">
            Who is travelling? (Transfer Buffer)
            <select
              value={form.transfer_profile}
              onChange={(e) =>
                setForm({
                  ...form,
                  transfer_profile: e.target.value as TransferProfile,
                })
              }
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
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
              <Mail className="h-3 w-3 text-slate-400" /> Email Alerts (Optional)
            </span>
            <input
              type="email"
              placeholder="you@example.com"
              value={form.user_email ?? ""}
              onChange={(e) => setForm({ ...form, user_email: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            />
          </label>
        </div>

        {/* Collapsible IST Time Editor */}
        <div className="rounded-lg border border-slate-800/90 bg-slate-950/60 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Clock className="h-3.5 w-3.5 text-sky-400" />
              <span>
                Scheduled: <strong className="font-mono text-slate-100">{formatTimeIST(form.leg1_scheduled_arrival)}</strong>
                {" → "}
                <strong className="font-mono text-slate-100">{formatTimeIST(form.leg2_scheduled_departure)}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowTimeEditor((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300"
            >
              Edit times
              {showTimeEditor ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {showTimeEditor && (
            <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-800 pt-3 sm:grid-cols-2">
              <label className="block text-xs text-slate-300">
                Train 1 Scheduled Arrival (IST)
                <input
                  type="time"
                  required
                  value={leg1TimeIST}
                  onChange={(e) => updateTimes(e.target.value, leg2TimeIST)}
                  className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </label>
              <label className="block text-xs text-slate-300">
                Train 2 Scheduled Departure (IST)
                <input
                  type="time"
                  required
                  value={leg2TimeIST}
                  onChange={(e) => updateTimes(leg1TimeIST, e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </label>
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            <Rocket className="h-3.5 w-3.5" />
            {loading ? "Starting Monitor..." : "Monitor Connection"}
          </button>
        </div>
      </form>
    </section>
  );
}
