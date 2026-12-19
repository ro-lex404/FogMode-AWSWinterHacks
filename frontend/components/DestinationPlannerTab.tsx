"use client";

import { useState } from "react";
import {
  ArrowRight,
  Bus,
  Compass,
  ExternalLink,
  Info,
  Radio,
  RefreshCw,
  Rocket,
  Ticket,
  TrainFront,
} from "lucide-react";
import {
  fetchStationDepartures,
  type LiveStationDepartureRow,
} from "@/lib/api";
import {
  buildGoogleMapsDirectionsUrl,
  findStation,
  IRCTC_SEARCH_URL,
  REDBUS_URL,
} from "@/lib/stations";
import { formatScheduleTimeIST } from "@/lib/time";
import type { TransferProfile } from "@/lib/types";
import { StationCombobox } from "./StationCombobox";
import type { DemoPreset } from "./TripSetupForm";

interface DestinationPlannerTabProps {
  presets: DemoPreset[];
  profile: TransferProfile;
  profileOptions: Array<{ value: TransferProfile; label: string; detail: string }>;
  loading: boolean;
  onChangeProfile: (profile: TransferProfile) => void;
  onLaunchPreset: (preset: DemoPreset) => Promise<void>;
  onSelectLiveTrain: (
    junctionCode: string,
    destinationCode: string,
    dep: LiveStationDepartureRow
  ) => void;
  onSwitchToTicketTab: (junctionCode: string, destinationCode: string) => void;
}

const CONFIRMTKT_URL = "https://www.confirmtkt.com/rbooking-d/trains";

const CITY_CHIPS = [
  { code: "CNB", label: "Kanpur" },
  { code: "BSB", label: "Varanasi" },
  { code: "SBC", label: "Bengaluru" },
  { code: "MAS", label: "Chennai" },
  { code: "NDLS", label: "New Delhi" },
  { code: "JAT", label: "Jammu" },
];

const PRESET_ORIGINS: Record<string, string[]> = {
  "fog-corridor": ["CNB", "NDLS", "DLI"],
  "sbc-verified": ["SBC", "ERS", "ERN"],
  "kanpur-lucknow": ["CNB", "NDLS"],
  "kanpur-prayagraj": ["CNB", "NDLS"],
  "ndls-jammu": ["NDLS", "BCT", "MMCT"],
};

export function DestinationPlannerTab({
  presets,
  profile,
  profileOptions,
  loading,
  onChangeProfile,
  onLaunchPreset,
  onSelectLiveTrain,
  onSwitchToTicketTab,
}: DestinationPlannerTabProps) {
  const [fromCode, setFromCode] = useState("CNB");
  const [toCode, setToCode] = useState("BSB");
  const [searchedPair, setSearchedPair] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [departures, setDepartures] = useState<LiveStationDepartureRow[]>([]);

  const findMatchingPreset = (from: string, to: string): DemoPreset | null => {
    const f = from.trim().toUpperCase();
    const t = to.trim().toUpperCase();
    if (!f || !t) return null;
    return (
      presets.find((p) => {
        const origins = PRESET_ORIGINS[p.id] ?? [p.payload.junction_code];
        return origins.includes(f) && p.payload.destination_code === t;
      }) ?? null
    );
  };

  const handleFindAndProtect = async () => {
    const f = fromCode.trim().toUpperCase();
    const t = toCode.trim().toUpperCase();
    if (!f || !t) return;

    const matched = findMatchingPreset(f, t);
    if (matched) {
      setSearchedPair(null);
      await onLaunchPreset({
        ...matched,
        payload: { ...matched.payload, transfer_profile: profile },
      });
      return;
    }

    setSearchedPair({ from: f, to: t });
    setDepartures([]);
    setBoardError(null);
  };

  const handleLoadStationBoard = async (junction: string) => {
    if (!junction) return;
    setBoardLoading(true);
    setBoardError(null);
    try {
      const resp = await fetchStationDepartures(junction);
      if (!resp.available) {
        setDepartures([]);
        setBoardError(resp.reason || "Live station board unavailable right now.");
      } else {
        setDepartures(resp.departures);
      }
    } catch (err) {
      setDepartures([]);
      setBoardError(
        err instanceof Error ? err.message : "Could not load live station board."
      );
    } finally {
      setBoardLoading(false);
    }
  };

  const fromStation = findStation(searchedPair?.from ?? fromCode);
  const toStation = findStation(searchedPair?.to ?? toCode);
  const originQuery = fromStation
    ? `${fromStation.name} railway station`
    : `${fromCode || "New Delhi"} railway station`;
  const destQuery = toStation
    ? `${toStation.name} railway station`
    : `${toCode || "Varanasi"} railway station`;

  const activeProfileDetail =
    profileOptions.find((opt) => opt.value === profile)?.detail ?? "";

  return (
    <div className="space-y-4">
      <div className="tactile-subframe space-y-4 rounded-lg p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_1.45fr]">
          <StationCombobox
            label="Starting / Junction Station"
            value={fromCode}
            placeholder="e.g. Kanpur, Bangalore, SBC"
            onChange={(code) => {
              setFromCode(code);
              setSearchedPair(null);
            }}
          />
          <StationCombobox
            label="Final Destination"
            value={toCode}
            placeholder="e.g. Varanasi, Madras, MAS"
            onChange={(code) => {
              setToCode(code);
              setSearchedPair(null);
            }}
          />
          <label className="block text-xs font-medium text-[#464037]">
            Who is travelling?
            <select
              value={profile}
              onChange={(e) => onChangeProfile(e.target.value as TransferProfile)}
              className="tactile-btn mt-1 w-full rounded-md px-2.5 py-1.5 text-xs font-medium text-[#1f1d1a] focus:border-[#1b61c6] focus:outline-none"
            >
              {profileOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {activeProfileDetail && (
              <span className="mt-0.5 block text-[10px] font-normal text-[#6b6356]">
                {activeProfileDetail}
              </span>
            )}
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-medium text-[#645d50]">Popular hubs:</span>
            {CITY_CHIPS.map((chip) => (
              <button
                key={chip.code}
                type="button"
                onClick={() => {
                  if (!fromCode || (fromCode && toCode)) {
                    setFromCode(chip.code);
                    setToCode("");
                  } else if (chip.code !== fromCode) {
                    setToCode(chip.code);
                  }
                  setSearchedPair(null);
                }}
                className="rounded border border-[#c4bdb0] bg-[#e9e4da] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#3f3a31] hover:border-[#1b61c6] hover:text-[#1b61c6]"
              >
                {chip.label} ({chip.code})
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading || !fromCode.trim() || !toCode.trim()}
            onClick={handleFindAndProtect}
            className="tactile-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Rocket className="h-3.5 w-3.5" />
            {loading ? "Checking Corridor..." : "Find Connections & Protect"}
          </button>
        </div>
      </div>

      {/* Honest Fallback Notice when pair isn't in curated presets */}
      {searchedPair && (
        <div className="tactile-recessed space-y-3 rounded-lg p-4">
          <div className="flex items-start gap-2.5 text-xs text-[#3c372f]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1b61c6]" />
            <div className="space-y-1">
              <p className="font-semibold text-[#1f1d1a]">
                No curated 2-leg timetable cached for{" "}
                <span className="font-mono">{searchedPair.from}</span>{" "}
                <ArrowRight className="inline h-3 w-3" />{" "}
                <span className="font-mono">{searchedPair.to}</span> yet — jump
                straight to live station departures &amp; booking links below or
                switch to &ldquo;I Have a Ticket&rdquo;.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <button
                  type="button"
                  disabled={boardLoading}
                  onClick={() => handleLoadStationBoard(searchedPair.from)}
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  {boardLoading ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#1b61c6]" />
                  ) : (
                    <Radio className="h-3.5 w-3.5 text-[#1b61c6]" />
                  )}
                  Load Live Departures at {searchedPair.from}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onSwitchToTicketTab(searchedPair.from, searchedPair.to)
                  }
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  <Ticket className="h-3.5 w-3.5 text-[#1b61c6]" />
                  Switch to &ldquo;I Have a Ticket&rdquo;
                </button>
              </div>
            </div>
          </div>

          {boardError && (
            <p className="rounded border border-[#d4aa5b] bg-[#fcf2db] px-3 py-2 text-xs text-[#7c3d0b]">
              {boardError}
            </p>
          )}

          {departures.length > 0 && (
            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
              {departures.slice(0, 6).map((dep) => (
                <button
                  key={`${dep.train_number}-${dep.departure_time}`}
                  type="button"
                  onClick={() =>
                    onSelectLiveTrain(searchedPair.from, searchedPair.to, dep)
                  }
                  className="tactile-btn flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[#1f1d1a]">
                      <span className="font-mono text-[#1b61c6]">
                        {dep.train_number}
                      </span>{" "}
                      {dep.train_name}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#645d50]">
                      Toward <strong className="font-mono">{dep.terminus}</strong>
                      {dep.platform ? ` · PF ${dep.platform}` : ""}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-bold text-[#1b61c6]">
                    {formatScheduleTimeIST(dep.departure_time)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* 1-Click External Deep Links (Zero Dead Ends) */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[#d4cec2] pt-3">
            <a
              href={IRCTC_SEARCH_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
            >
              <TrainFront className="h-3.5 w-3.5 text-[#1b61c6]" />
              IRCTC Trains
              <ExternalLink className="h-3 w-3 text-[#645d50]" />
            </a>
            <a
              href={CONFIRMTKT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
            >
              ConfirmTkt
              <ExternalLink className="h-3 w-3 text-[#645d50]" />
            </a>
            <a
              href={REDBUS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
            >
              <Bus className="h-3.5 w-3.5 text-[#b45309]" />
              redBus
              <ExternalLink className="h-3 w-3 text-[#645d50]" />
            </a>
            <a
              href={buildGoogleMapsDirectionsUrl(originQuery, destQuery, "transit")}
              target="_blank"
              rel="noopener noreferrer"
              className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
            >
              <Compass className="h-3.5 w-3.5 text-[#157347]" />
              Google Maps Route
              <ExternalLink className="h-3 w-3 text-[#645d50]" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
