"use client";

import { useState } from "react";
import {
  ArrowRight,
  Bus,
  Clock,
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
  fetchRoutesBetween,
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
import type {
  RoutesBetweenResponse,
  RoutesBetweenTrain,
  TransferProfile,
} from "@/lib/types";
import { StationCombobox } from "./StationCombobox";
import type { DemoPreset } from "./TripSetupForm";

interface DestinationPlannerTabProps {
  presets: DemoPreset[];
  profile: TransferProfile;
  profileOptions: Array<{ value: TransferProfile; label: string; detail: string }>;
  loading: boolean;
  onChangeProfile: (profile: TransferProfile) => void;
  onLaunchPreset: (preset: DemoPreset) => Promise<void>;
  onSelectDirectTrain: (
    junctionCode: string,
    destinationCode: string,
    train: RoutesBetweenTrain
  ) => void;
  onSelectLiveTrain: (
    junctionCode: string,
    destinationCode: string,
    dep: LiveStationDepartureRow,
    usedActualTerminus: boolean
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

function formatDuration(mins: number): string {
  if (!mins || mins <= 0) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatBetweenSource(source: string): string {
  if (source === "RAILRADAR_BETWEEN") return "RAILRADAR SCHEDULE";
  if (source === "FIXTURE_BETWEEN") return "VERIFIED FIXTURE";
  return "CURATED FALLBACK";
}

export function DestinationPlannerTab({
  presets,
  profile,
  profileOptions,
  loading,
  onChangeProfile,
  onLaunchPreset,
  onSelectDirectTrain,
  onSelectLiveTrain,
  onSwitchToTicketTab,
}: DestinationPlannerTabProps) {
  const [fromCode, setFromCode] = useState("CNB");
  const [toCode, setToCode] = useState("BSB");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [betweenResult, setBetweenResult] = useState<RoutesBetweenResponse | null>(null);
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

  const runBetweenSearch = async (from: string, to: string) => {
    const f = from.trim().toUpperCase();
    const t = to.trim().toUpperCase();
    if (!f || !t) return;

    const matched = findMatchingPreset(f, t);
    if (matched) {
      setBetweenResult(null);
      setSearchError(null);
      await onLaunchPreset({
        ...matched,
        payload: { ...matched.payload, transfer_profile: profile },
      });
      return;
    }

    setSearching(true);
    setSearchError(null);
    setBetweenResult(null);
    setDepartures([]);
    setBoardError(null);
    try {
      const resp = await fetchRoutesBetween(f, t);
      setBetweenResult(resp);
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : "Could not search direct trains."
      );
    } finally {
      setSearching(false);
    }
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

  const activeProfileDetail =
    profileOptions.find((opt) => opt.value === profile)?.detail ?? "";

  const displayFrom = betweenResult?.from_code ?? fromCode;
  const displayTo = betweenResult?.to_code ?? toCode;
  const fromStation = findStation(displayFrom);
  const toStation = findStation(displayTo);
  const fromName = fromStation?.name ?? displayFrom;
  const toName = toStation?.name ?? displayTo;
  const originQuery = `${fromName} railway station`;
  const destQuery = `${toName} railway station`;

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
              setBetweenResult(null);
              setSearchError(null);
            }}
          />
          <StationCombobox
            label="Final Destination"
            value={toCode}
            placeholder="e.g. Varanasi, Madras, MAS"
            onChange={(code) => {
              setToCode(code);
              setBetweenResult(null);
              setSearchError(null);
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
                  setBetweenResult(null);
                  setSearchError(null);
                }}
                className="rounded border border-[#c4bdb0] bg-[#e9e4da] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#3f3a31] hover:border-[#1b61c6] hover:text-[#1b61c6]"
              >
                {chip.label} ({chip.code})
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading || searching || !fromCode.trim() || !toCode.trim()}
            onClick={() => void runBetweenSearch(fromCode, toCode)}
            className="tactile-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {searching ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Rocket className="h-3.5 w-3.5" />
            )}
            {searching || loading ? "Checking Corridor..." : "Find Connections & Protect"}
          </button>
        </div>
      </div>

      {searchError && (
        <p className="rounded-lg border border-[#d4aa5b] bg-[#fcf2db] px-3.5 py-2.5 text-xs text-[#7c3d0b]">
          {searchError}
        </p>
      )}

      {/* Real Direct Trains Result or Honest Empty State */}
      {betweenResult && (
        <div className="tactile-recessed space-y-3.5 rounded-lg p-4">
          {betweenResult.direct_trains.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#1f1d1a]">
                  Direct Trains ({betweenResult.from_code}{" "}
                  <ArrowRight className="inline h-3 w-3" />{" "}
                  {betweenResult.to_code})
                </h3>
                <span className="rounded border border-[#bfb7a8] bg-[#e9e4da] px-2 py-0.5 font-mono text-[10px] font-bold text-[#4b453b]">
                  {formatBetweenSource(betweenResult.source)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {betweenResult.direct_trains.map((train) => (
                  <button
                    key={`${train.train_number}-${train.departure_iso}`}
                    type="button"
                    onClick={() =>
                      onSelectDirectTrain(
                        betweenResult.from_code,
                        betweenResult.to_code,
                        train
                      )
                    }
                    className="tactile-btn flex flex-col justify-between gap-2 rounded-lg p-3 text-left"
                  >
                    <div className="w-full space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[#1f1d1a]">
                          <span className="font-mono text-[#1b61c6]">
                            {train.train_number}
                          </span>{" "}
                          {train.train_name}
                        </span>
                        {train.duration_min > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-[#645d50]">
                            <Clock className="h-3 w-3" />
                            {formatDuration(train.duration_min)}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] font-semibold text-[#1b61c6]">
                        {train.date_label} · {train.departure_label} →{" "}
                        {train.arrival_label}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#645d50]">
                        <span>Runs: {train.run_days.join(", ").toUpperCase()}</span>
                        <span className="font-mono font-semibold text-[#2b2721]">
                          Est. ₹{train.fare.min_inr}–₹{train.fare.max_inr} (
                          {train.fare.classes_label})
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-start gap-2.5 text-xs text-[#3c372f]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1b61c6]" />
                <div className="space-y-1">
                  <p className="font-semibold text-[#1f1d1a]">
                    No direct trains run between {fromName} ({betweenResult.from_code}) and{" "}
                    {toName} ({betweenResult.to_code}).
                  </p>
                  <p className="text-[11px] text-[#5c5549]">
                    Try a nearby major hub below, switch to &ldquo;I Have a Ticket&rdquo;,
                    or browse alternate booking links.
                  </p>
                </div>
              </div>

              {betweenResult.nearest_destination_hubs.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {betweenResult.nearest_destination_hubs.map((hub) => (
                    <button
                      key={hub.code}
                      type="button"
                      onClick={() => {
                        setToCode(hub.code);
                        void runBetweenSearch(betweenResult.from_code, hub.code);
                      }}
                      className="tactile-btn rounded-md px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      Try {hub.name} ({hub.code}) · {hub.distance_km} km away
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Secondary Explicit Unfiltered Live Departures Toggle */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[#d4cec2] pt-3">
            <button
              type="button"
              disabled={boardLoading}
              onClick={() => handleLoadStationBoard(betweenResult.from_code)}
              className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
            >
              {boardLoading ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#1b61c6]" />
              ) : (
                <Radio className="h-3.5 w-3.5 text-[#1b61c6]" />
              )}
              Browse all live departures at {betweenResult.from_code} (any destination)
            </button>
            <button
              type="button"
              onClick={() =>
                onSwitchToTicketTab(betweenResult.from_code, betweenResult.to_code)
              }
              className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-semibold"
            >
              <Ticket className="h-3.5 w-3.5 text-[#1b61c6]" />
              Switch to &ldquo;I Have a Ticket&rdquo;
            </button>
          </div>

          {boardError && (
            <p className="rounded border border-[#d4aa5b] bg-[#fcf2db] px-3 py-2 text-xs text-[#7c3d0b]">
              {boardError}
            </p>
          )}

          {departures.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {departures.slice(0, 6).map((dep) => (
                <button
                  key={`${dep.train_number}-${dep.departure_time}`}
                  type="button"
                  onClick={() => {
                    const actualDest = dep.terminus || betweenResult.to_code;
                    onSelectLiveTrain(
                      betweenResult.from_code,
                      actualDest,
                      dep,
                      Boolean(dep.terminus && dep.terminus !== betweenResult.to_code)
                    );
                  }}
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

          {/* External Search Links */}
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
              Google Maps Transit
              <ExternalLink className="h-3 w-3 text-[#645d50]" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
