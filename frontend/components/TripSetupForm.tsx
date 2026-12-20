"use client";

import { FormEvent, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Mail,
  MessageSquareText,
  Rocket,
  Ticket,
  TrainFront,
  Zap,
} from "lucide-react";
import type { LiveStationDepartureRow } from "@/lib/api";
import { parseIrctcSms, SAMPLE_IRCTC_SMS } from "@/lib/smsParser";
import {
  formatTimeIST,
  getTodayISTDateString,
  isoToISTInputTime,
  istInputTimeToIso,
} from "@/lib/time";
import type {
  CreateTripPayload,
  RoutesBetweenTrain,
  TransferProfile,
} from "@/lib/types";
import { DestinationPlannerTab } from "./DestinationPlannerTab";
import { StationCombobox } from "./StationCombobox";

interface TripSetupFormProps {
  loading: boolean;
  onSubmit: (payload: CreateTripPayload) => Promise<void>;
}

export interface DemoPreset {
  id: string;
  label: string;
  subtitle: string;
  timeSummary: string;
  badge?: string;
  payload: CreateTripPayload;
}

function buildPresetForToday(
  leg1HHMM: string,
  leg2HHMM: string
): { leg1_scheduled_arrival: string; leg2_scheduled_departure: string } {
  const todayIST = getTodayISTDateString();
  const crossesMidnight = leg2HHMM < leg1HHMM;
  return {
    leg1_scheduled_arrival: istInputTimeToIso(leg1HHMM, todayIST, false),
    leg2_scheduled_departure: istInputTimeToIso(leg2HHMM, todayIST, crossesMidnight),
  };
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "fog-corridor",
    label: "Delhi → Kanpur → Varanasi",
    subtitle: "Family & Luggage: +25m extra (35m total)",
    timeSummary: "8:30 AM → 9:55 AM IST",
    badge: "North Fog",
    payload: {
      leg1_train: "12302",
      leg2_train: "22436",
      ...buildPresetForToday("08:30", "09:55"),
      junction_code: "CNB",
      destination_code: "BSB",
      transfer_profile: "family_luggage",
      base_transfer_mins: 10,
      telemetry_mode: "REPLAY",
    },
  },
  {
    id: "sbc-verified",
    label: "Ernakulam → Bengaluru → Chennai",
    subtitle: "26652 VB → 16022 Kaveri (PF 5) · Solo 20m vs Family 35m",
    timeSummary: "11:00 PM → 11:51 PM IST",
    badge: "Verified SBC Fixture",
    payload: {
      leg1_train: "26652",
      leg2_train: "16022",
      ...buildPresetForToday("23:00", "23:51"),
      junction_code: "SBC",
      destination_code: "MAS",
      transfer_profile: "family_luggage",
      base_transfer_mins: 10,
      telemetry_mode: "REPLAY",
    },
  },
  {
    id: "kanpur-lucknow",
    label: "Kanpur → Lucknow Shuttle",
    subtitle: "Elderly / Wheelchair: +35m extra (45m total)",
    timeSummary: "7:45 AM → 9:10 AM IST",
    badge: "North Fog",
    payload: {
      leg1_train: "12418",
      leg2_train: "12004",
      ...buildPresetForToday("07:45", "09:10"),
      junction_code: "CNB",
      destination_code: "LKO",
      transfer_profile: "elderly_wheelchair",
      base_transfer_mins: 10,
      telemetry_mode: "REPLAY",
    },
  },
  {
    id: "kanpur-prayagraj",
    label: "Kanpur → Prayagraj Express",
    subtitle: "Solo Light: +10m extra (20m total)",
    timeSummary: "7:30 AM → 8:50 AM IST",
    badge: "North Fog",
    payload: {
      leg1_train: "12302",
      leg2_train: "12418",
      ...buildPresetForToday("07:30", "08:50"),
      junction_code: "CNB",
      destination_code: "PRYJ",
      transfer_profile: "solo_light",
      base_transfer_mins: 10,
      telemetry_mode: "REPLAY",
    },
  },
  {
    id: "ndls-jammu",
    label: "New Delhi → Jammu Winter",
    subtitle: "Inter-Station Cab: +50m extra (60m total)",
    timeSummary: "8:00 AM → 9:45 AM IST",
    badge: "North Fog",
    payload: {
      leg1_train: "12951",
      leg2_train: "22439",
      ...buildPresetForToday("08:00", "09:45"),
      junction_code: "NDLS",
      destination_code: "JAT",
      transfer_profile: "inter_station_cab",
      base_transfer_mins: 10,
      telemetry_mode: "REPLAY",
    },
  },
];

const TRAIN_HINTS = [
  { num: "12302", label: "Howrah Rajdhani Express" },
  { num: "22436", label: "NDLS–Varanasi Vande Bharat" },
  { num: "26652", label: "Ernakulam–KSR Bengaluru Vande Bharat" },
  { num: "16022", label: "Kaveri Express (SBC → MAS)" },
  { num: "12658", label: "MGR Chennai Central SF Mail" },
  { num: "12418", label: "Prayagraj Express" },
  { num: "12004", label: "Lucknow Swarna Shatabdi" },
  { num: "12951", label: "Mumbai–New Delhi Rajdhani" },
  { num: "22439", label: "SVDK Vande Bharat Express" },
];

const CURATED_REPLAY_CORRIDORS = new Set([
  "CNB#BSB",
  "CNB#LKO",
  "CNB#PRYJ",
  "NDLS#JAT",
]);

const PROFILE_OPTIONS: Array<{
  value: TransferProfile;
  label: string;
  detail: string;
}> = [
  {
    value: "solo_light",
    label: "Solo Light (20m total)",
    detail: "10m base + 10m extra = 20m total",
  },
  {
    value: "family_luggage",
    label: "Family & Luggage (35m total)",
    detail: "10m base + 25m extra = 35m total",
  },
  {
    value: "elderly_wheelchair",
    label: "Elderly / Wheelchair (45m total)",
    detail: "10m base + 35m extra = 45m total",
  },
  {
    value: "inter_station_cab",
    label: "Inter-Station Cab (60m total)",
    detail: "10m base + 50m extra = 60m total",
  },
];

export function TripSetupForm({ loading, onSubmit }: TripSetupFormProps) {
  const [activeTab, setActiveTab] = useState<"destination" | "tickets">("destination");
  const [tripType, setTripType] = useState<"CONNECTION" | "DIRECT">("CONNECTION");
  const [form, setForm] = useState<CreateTripPayload>(DEMO_PRESETS[0].payload);
  const [showManualFields, setShowManualFields] = useState(false);
  const [showTimeEditor, setShowTimeEditor] = useState(false);
  const [smsText, setSmsText] = useState("");
  const [smsStatus, setSmsStatus] = useState<string | null>(null);
  const incomingTrainRef = useRef<HTMLInputElement>(null);

  const leg1TimeIST = isoToISTInputTime(form.leg1_scheduled_arrival);
  const leg2TimeIST = isoToISTInputTime(form.leg2_scheduled_departure);

  const updateTimes = (nextLeg1: string, nextLeg2: string) => {
    const todayIST = getTodayISTDateString();
    const crossesMidnight = nextLeg2 < nextLeg1;
    setForm((prev) => ({
      ...prev,
      leg1_scheduled_arrival: istInputTimeToIso(nextLeg1, todayIST, false),
      leg2_scheduled_departure: istInputTimeToIso(nextLeg2, todayIST, crossesMidnight),
    }));
  };

  const applySmsText = (text: string) => {
    setSmsText(text);
    const parsed = parseIrctcSms(text);
    const todayIST = getTodayISTDateString();
    setSmsStatus(parsed.summary);
    setForm((prev) => {
      const nextLeg1 = parsed.leg1ArrivalTime ?? isoToISTInputTime(prev.leg1_scheduled_arrival);
      const nextLeg2 = parsed.leg2DepartureTime ?? isoToISTInputTime(prev.leg2_scheduled_departure);
      const crossesMidnight = nextLeg2 < nextLeg1;
      return {
        ...prev,
        leg1_train: parsed.leg1Train ?? prev.leg1_train,
        leg2_train: parsed.leg2Train ?? prev.leg2_train,
        junction_code: parsed.junctionCode ?? prev.junction_code,
        destination_code: parsed.destinationCode ?? prev.destination_code,
        leg1_scheduled_arrival: parsed.leg1ArrivalTime
          ? istInputTimeToIso(nextLeg1, todayIST, false)
          : prev.leg1_scheduled_arrival,
        leg2_scheduled_departure: parsed.leg2DepartureTime
          ? istInputTimeToIso(nextLeg2, todayIST, crossesMidnight)
          : prev.leg2_scheduled_departure,
      };
    });
  };

  const focusIncomingTrain = () => {
    setTimeout(() => incomingTrainRef.current?.focus(), 60);
  };

  const handleSelectDirectTrain = (
    junctionCode: string,
    destinationCode: string,
    train: RoutesBetweenTrain
  ) => {
    const corridorKey = `${junctionCode.toUpperCase()}#${destinationCode.toUpperCase()}`;
    setTripType("DIRECT");
    setForm((prev) => ({
      ...prev,
      trip_type: "DIRECT",
      leg1_train: train.train_number,
      leg2_train: train.train_number,
      junction_code: junctionCode.toUpperCase(),
      destination_code: destinationCode.toUpperCase(),
      leg1_scheduled_arrival: train.departure_iso,
      leg2_scheduled_departure: train.departure_iso,
      telemetry_mode: CURATED_REPLAY_CORRIDORS.has(corridorKey)
        ? prev.telemetry_mode
        : "LIVE",
    }));
    setActiveTab("tickets");
    setShowManualFields(true);
    setSmsStatus(
      `Ready to monitor direct train ${train.train_number} (${train.train_name}) from ${junctionCode.toUpperCase()} → ${destinationCode.toUpperCase()}.`
    );
  };

  const handleSelectLiveTrain = (
    junctionCode: string,
    destinationCode: string,
    dep: LiveStationDepartureRow,
    usedActualTerminus: boolean
  ) => {
    const depDate = new Date(dep.departure_time);
    const estArr = new Date(depDate.getTime() - 60 * 60 * 1000);
    const corridorKey = `${junctionCode.toUpperCase()}#${destinationCode.toUpperCase()}`;
    const isCuratedReplay = CURATED_REPLAY_CORRIDORS.has(corridorKey);

    setForm((prev) => ({
      ...prev,
      leg1_train: "",
      leg2_train: dep.train_number,
      junction_code: junctionCode.toUpperCase(),
      destination_code: destinationCode.toUpperCase(),
      leg1_scheduled_arrival: Number.isNaN(estArr.getTime())
        ? prev.leg1_scheduled_arrival
        : estArr.toISOString(),
      leg2_scheduled_departure: dep.departure_time,
      telemetry_mode: isCuratedReplay ? prev.telemetry_mode : "LIVE",
    }));
    setActiveTab("tickets");
    setShowManualFields(true);
    setSmsStatus(
      usedActualTerminus
        ? `Selected ${dep.train_number} (${dep.train_name}) from ${junctionCode.toUpperCase()} — updated Final Destination to its actual terminus ${destinationCode.toUpperCase()}. Add your incoming train number.`
        : `Selected ${dep.train_number} (${dep.train_name}) from ${junctionCode.toUpperCase()} — add your incoming train number to monitor the connection.`
    );
    focusIncomingTrain();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const corridorKey = `${form.junction_code.toUpperCase()}#${form.destination_code.toUpperCase()}`;
    const safeMode = CURATED_REPLAY_CORRIDORS.has(corridorKey)
      ? form.telemetry_mode
      : "LIVE";
    await onSubmit({
      ...form,
      trip_type: tripType,
      leg1_train: tripType === "DIRECT" ? form.leg2_train : form.leg1_train,
      leg1_scheduled_arrival:
        tripType === "DIRECT"
          ? form.leg2_scheduled_departure
          : form.leg1_scheduled_arrival,
      telemetry_mode: safeMode,
    });
  };

  const launchPreset = async (preset: DemoPreset) => {
    const merged: CreateTripPayload = { ...preset.payload, user_email: form.user_email };
    setForm(merged);
    await onSubmit(merged);
  };

  return (
    <section id="trip-setup" className="tactile-panel scroll-mt-20 overflow-hidden rounded-xl">
      {/* Header + Tactile 2-Tab Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3">
        <div className="flex items-center gap-2">
          <TrainFront className="h-4 w-4 text-[#1b61c6]" />
          <h2 className="text-sm font-semibold text-[#23201b]">
            Check Your Connection
          </h2>
        </div>

        <div className="tactile-recessed inline-flex rounded-lg p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("destination")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
              activeTab === "destination"
                ? "tactile-btn-primary"
                : "text-[#544d42] hover:text-[#1f1d1a]"
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            Plan by Destination
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("tickets")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
              activeTab === "tickets"
                ? "tactile-btn-primary"
                : "text-[#544d42] hover:text-[#1f1d1a]"
            }`}
          >
            <Ticket className="h-3.5 w-3.5" />
            I Have a Ticket
          </button>
        </div>
      </div>

      <div className="space-y-5 p-5">
        {activeTab === "destination" ? (
          <DestinationPlannerTab
            presets={DEMO_PRESETS}
            profile={form.transfer_profile}
            profileOptions={PROFILE_OPTIONS}
            loading={loading}
            onChangeProfile={(transfer_profile) =>
              setForm((prev) => ({ ...prev, transfer_profile }))
            }
            onLaunchPreset={launchPreset}
            onSelectDirectTrain={handleSelectDirectTrain}
            onSelectLiveTrain={handleSelectLiveTrain}
            onSwitchToTicketTab={(junctionCode, destinationCode) => {
              const corridorKey = `${junctionCode.toUpperCase()}#${destinationCode.toUpperCase()}`;
              setForm((prev) => ({
                ...prev,
                leg1_train: CURATED_REPLAY_CORRIDORS.has(corridorKey) ? prev.leg1_train : "",
                leg2_train: CURATED_REPLAY_CORRIDORS.has(corridorKey) ? prev.leg2_train : "",
                junction_code: junctionCode.toUpperCase(),
                destination_code: destinationCode.toUpperCase(),
                telemetry_mode: CURATED_REPLAY_CORRIDORS.has(corridorKey)
                  ? prev.telemetry_mode
                  : "LIVE",
              }));
              setActiveTab("tickets");
              setShowManualFields(true);
              setSmsStatus(
                `Set corridor ${junctionCode.toUpperCase()} → ${destinationCode.toUpperCase()} — paste your IRCTC SMS or enter your train numbers below.`
              );
            }}
          />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Segmented Trip Type Switch */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="tactile-recessed inline-flex rounded-lg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTripType("CONNECTION")}
                  className={`rounded-md px-3 py-1 font-semibold transition ${
                    tripType === "CONNECTION"
                      ? "tactile-btn-primary"
                      : "text-[#544d42] hover:text-[#1f1d1a]"
                  }`}
                >
                  2-Leg Connection
                </button>
                <button
                  type="button"
                  onClick={() => setTripType("DIRECT")}
                  className={`rounded-md px-3 py-1 font-semibold transition ${
                    tripType === "DIRECT"
                      ? "tactile-btn-primary"
                      : "text-[#544d42] hover:text-[#1f1d1a]"
                  }`}
                >
                  Single Direct Train
                </button>
              </div>
              {tripType === "DIRECT" && (
                <button
                  type="button"
                  onClick={() => {
                    setTripType("CONNECTION");
                    setForm((prev) => ({ ...prev, leg1_train: "" }));
                    focusIncomingTrain();
                  }}
                  className="text-xs font-semibold text-[#1b61c6] hover:underline"
                >
                  + Connecting from an earlier train? Switch to 2-Leg Connection
                </button>
              )}
            </div>

            {/* Primary Flow in Tickets Tab: Paste IRCTC SMS */}
            <div className="tactile-subframe space-y-2.5 rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#23201b]">
                  <MessageSquareText className="h-4 w-4 text-[#1b61c6]" />
                  Paste IRCTC SMS (auto-fills trains, junction &amp; times)
                </span>
                <button
                  type="button"
                  onClick={() => applySmsText(SAMPLE_IRCTC_SMS)}
                  className="tactile-btn rounded px-2.5 py-1 text-[11px] font-semibold"
                >
                  Try Sample SMS
                </button>
              </div>
              <textarea
                rows={2}
                value={smsText}
                onChange={(e) => applySmsText(e.target.value)}
                placeholder="Paste your IRCTC booking SMS here..."
                className="tactile-recessed w-full rounded-md px-3 py-2 font-mono text-xs text-[#1f1d1a] placeholder:font-sans placeholder:text-[#968e80] focus:border-[#1b61c6] focus:outline-none"
              />
              {smsStatus && (
                <p className="font-mono text-[11px] text-[#1b61c6]">{smsStatus}</p>
              )}
            </div>

            {/* Profile + Delay Threshold + Email */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.2fr_0.9fr_1fr]">
              <label className="block text-xs font-medium text-[#464037]">
                Who is travelling? (10m base + profile)
                <select
                  value={form.transfer_profile}
                  onChange={(e) =>
                    setForm({ ...form, transfer_profile: e.target.value as TransferProfile })
                  }
                  className="tactile-btn mt-1 w-full rounded-md px-2.5 py-1.5 text-xs font-medium text-[#1f1d1a] focus:border-[#1b61c6] focus:outline-none"
                >
                  {PROFILE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-medium text-[#464037]">
                Rescue Agent Trigger
                <select
                  value={form.delay_threshold_min ?? 30}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      delay_threshold_min: Number(e.target.value),
                    })
                  }
                  className="tactile-btn mt-1 w-full rounded-md px-2.5 py-1.5 text-xs font-medium text-[#1f1d1a] focus:border-[#1b61c6] focus:outline-none"
                >
                  <option value={15}>AT RISK or ≥ 15m delay</option>
                  <option value={30}>AT RISK or ≥ 30m delay</option>
                  <option value={45}>AT RISK or ≥ 45m delay</option>
                  <option value={60}>AT RISK or ≥ 60m delay</option>
                </select>
              </label>

              <label className="block text-xs font-medium text-[#464037]">
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3 w-3 text-[#6c6456]" /> Email Alerts (Optional)
                </span>
                <input
                  type="email"
                  placeholder="you@example.com"
                  value={form.user_email ?? ""}
                  onChange={(e) => setForm({ ...form, user_email: e.target.value })}
                  className="tactile-recessed mt-1 w-full rounded-md px-2.5 py-1.5 text-xs text-[#1f1d1a] placeholder:text-[#968e80] focus:border-[#1b61c6] focus:outline-none"
                />
              </label>
            </div>

            {/* Collapsible Manual Train Entry */}
            <div className="tactile-subframe rounded-lg p-3.5">
              <button
                type="button"
                onClick={() => setShowManualFields((prev) => !prev)}
                className="flex w-full items-center justify-between text-xs font-semibold text-[#332e27]"
              >
                <span>
                  {tripType === "DIRECT"
                    ? `Direct train details (${form.leg2_train.trim() || "Train"} · ${form.junction_code} → ${form.destination_code})`
                    : `Enter train numbers manually (${form.leg1_train.trim() || "Incoming"} → ${form.junction_code} → ${form.leg2_train.trim() || "Connecting"})`}
                </span>
                {showManualFields ? (
                  <ChevronUp className="h-4 w-4 text-[#645d50]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#645d50]" />
                )}
              </button>

              {showManualFields && (
                <div className="mt-3 space-y-3 border-t border-[#d4cec2] pt-3">
                  <datalist id="train-hints">
                    {TRAIN_HINTS.map((t) => (
                      <option key={t.num} value={t.num}>
                        {t.num} — {t.label}
                      </option>
                    ))}
                  </datalist>
                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      tripType === "DIRECT" ? "sm:grid-cols-3" : "sm:grid-cols-4"
                    }`}
                  >
                    {tripType === "CONNECTION" && (
                      <label className="block text-xs font-medium text-[#464037]">
                        Incoming Train
                        <input
                          ref={incomingTrainRef}
                          required
                          list="train-hints"
                          placeholder="e.g. 12302"
                          value={form.leg1_train}
                          onChange={(e) => setForm({ ...form, leg1_train: e.target.value })}
                          className="tactile-recessed mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs text-[#1f1d1a] placeholder:font-sans placeholder:text-[#968e80] focus:border-[#1b61c6] focus:outline-none"
                        />
                      </label>
                    )}
                    <label className="block text-xs font-medium text-[#464037]">
                      {tripType === "DIRECT" ? "Train Number" : "Connecting Train"}
                      <input
                        required
                        list="train-hints"
                        placeholder={tripType === "DIRECT" ? "e.g. 20625" : "Enter connecting train"}
                        value={form.leg2_train}
                        onChange={(e) => setForm({ ...form, leg2_train: e.target.value })}
                        className="tactile-recessed mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs text-[#1f1d1a] placeholder:font-sans placeholder:text-[#968e80] focus:border-[#1b61c6] focus:outline-none"
                      />
                    </label>
                    <StationCombobox
                      label={tripType === "DIRECT" ? "Boarding Station" : "Junction Station"}
                      value={form.junction_code}
                      onChange={(code) => setForm({ ...form, junction_code: code })}
                    />
                    <StationCombobox
                      label="Destination"
                      value={form.destination_code}
                      onChange={(code) => setForm({ ...form, destination_code: code })}
                    />
                  </div>

                  <div className="tactile-recessed rounded-md px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-[#4a4439]">
                        <Clock className="h-3.5 w-3.5 text-[#1b61c6]" />
                        <strong className="font-mono text-[#1e1b17]">
                          {formatTimeIST(form.leg1_scheduled_arrival)}
                        </strong>{" "}
                        →{" "}
                        <strong className="font-mono text-[#1e1b17]">
                          {formatTimeIST(form.leg2_scheduled_departure)}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowTimeEditor((prev) => !prev)}
                        className="font-semibold text-[#1b61c6] hover:underline"
                      >
                        {showTimeEditor ? "Hide times" : "Edit times"}
                      </button>
                    </div>
                    {showTimeEditor && (
                      <div className="mt-2.5 grid grid-cols-1 gap-3 border-t border-[#d6d0c4] pt-2.5 sm:grid-cols-2">
                        <label className="block text-xs font-medium text-[#464037]">
                          Train 1 Arrival (IST)
                          <input
                            type="time"
                            required
                            value={leg1TimeIST}
                            onChange={(e) => updateTimes(e.target.value, leg2TimeIST)}
                            className="tactile-recessed mt-1 w-full rounded-md bg-white px-2.5 py-1.5 font-mono text-xs text-[#1f1d1a]"
                          />
                        </label>
                        <label className="block text-xs font-medium text-[#464037]">
                          Train 2 Departure (IST)
                          <input
                            type="time"
                            required
                            value={leg2TimeIST}
                            onChange={(e) => updateTimes(leg1TimeIST, e.target.value)}
                            className="tactile-recessed mt-1 w-full rounded-md bg-white px-2.5 py-1.5 font-mono text-xs text-[#1f1d1a]"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={loading}
                className="tactile-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Rocket className="h-3.5 w-3.5" />
                {loading
                  ? "Starting Monitor..."
                  : tripType === "DIRECT"
                  ? "Monitor Train"
                  : "Monitor Connection"}
              </button>
            </div>
          </form>
        )}

        {/* Quick Start Presets Strip */}
        <div className="border-t border-[#d4cec2] pt-4">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#554e42]">
            <Zap className="h-3.5 w-3.5 text-[#1b61c6]" />
            Verified Quick-Start Routes
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {DEMO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={loading}
                onClick={() => launchPreset(preset)}
                className="tactile-btn rounded-lg px-3.5 py-2 text-left disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1e1b17]">
                    {preset.label}
                  </span>
                  {preset.badge && (
                    <span className="rounded border border-[#c8c0b2] bg-[#ede8de] px-1.5 py-0.5 font-mono text-[10px] text-[#5c5549]">
                      {preset.badge}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#1b61c6]">
                  {preset.timeSummary}
                </div>
                <div className="text-[11px] text-[#645d50]">{preset.subtitle}</div>
              </button>
            ))}

            {/* 6th balanced action card to eliminate orphan grid slot */}
            <button
              type="button"
              onClick={() => {
                setActiveTab("tickets");
                setShowManualFields(false);
              }}
              className="tactile-subframe flex flex-col justify-between rounded-lg border-dashed border-[#a69e8f] px-3.5 py-2 text-left transition hover:border-[#1b61c6] hover:bg-[#f4f1ea]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1b61c6]">
                  <MessageSquareText className="h-3.5 w-3.5" />
                  Have an IRCTC SMS or ticket?
                </span>
                <span className="rounded border border-[#c8c0b2] bg-[#ede8de] px-1.5 py-0.5 font-mono text-[10px] text-[#5c5549]">
                  Any Route
                </span>
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-[#3b362e]">
                Paste your booking SMS or enter custom train numbers
              </div>
              <div className="text-[11px] text-[#645d50]">
                Switch to &ldquo;I Have a Ticket&rdquo; →
              </div>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
