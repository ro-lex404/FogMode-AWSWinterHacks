"use client";

import {
  BedDouble,
  Bus,
  Car,
  Compass,
  ExternalLink,
  Moon,
  Ticket,
  TrainFront,
  Utensils,
} from "lucide-react";
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  findStation,
  IRCTC_RETIRING_ROOMS_URL,
  IRCTC_SEARCH_URL,
  REDBUS_URL,
} from "@/lib/stations";
import { formatMins } from "@/lib/time";
import type { EvaluationResult, TripRecord } from "@/lib/types";

interface DelayRescuePanelProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
}

function getIstHour(iso: string): number {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 12;
  const istMs = d.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).getUTCHours();
}

function computeWaitMinutes(
  effectiveArrivalIso: string,
  firstBackupDep?: string
): number | null {
  if (!firstBackupDep) return null;
  const arr = new Date(effectiveArrivalIso);
  if (Number.isNaN(arr.getTime())) return null;

  let dep: Date;
  if (/^\d{2}:\d{2}$/.test(firstBackupDep.trim())) {
    const [h, m] = firstBackupDep.trim().split(":").map(Number);
    const istArr = new Date(arr.getTime() + 5.5 * 60 * 60 * 1000);
    const dateStr = istArr.toISOString().slice(0, 10);
    dep = new Date(
      `${dateStr}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`
    );
    if (dep.getTime() < arr.getTime()) {
      dep = new Date(dep.getTime() + 24 * 60 * 60 * 1000);
    }
  } else {
    dep = new Date(firstBackupDep);
  }
  if (Number.isNaN(dep.getTime())) return null;
  return Math.max(0, Math.round((dep.getTime() - arr.getTime()) / 60000));
}

export function DelayRescuePanel({ trip, evaluation }: DelayRescuePanelProps) {
  if (evaluation.risk_state === "SAFE") return null;

  const junction = findStation(trip.junction_code);
  const destination = findStation(trip.destination_code);
  const junctionLabel = junction
    ? `${junction.name} (${junction.code})`
    : `${trip.junction_code} Railway Station`;
  const junctionQuery = junction
    ? `${junction.name} railway station ${junction.state}`
    : `${trip.junction_code} railway station India`;
  const destinationQuery = destination
    ? `${destination.name} railway station ${destination.state}`
    : `${trip.destination_code} railway station India`;

  const waitMins = computeWaitMinutes(
    evaluation.effective_arrival,
    evaluation.fallbacks[0]?.departure_time
  );
  const arrivalHourIst = getIstHour(evaluation.effective_arrival);
  const isNightHour = arrivalHourIst >= 22 || arrivalHourIst < 6;
  const isLongOrOvernight = isNightHour || (waitMins !== null && waitMins >= 240);

  let headerBadge = "Fast Transfer";
  let headerNote = "Short transfer window — head straight to the platform or alternate bay.";
  if (isLongOrOvernight) {
    headerBadge = "Long / Overnight Layover — Nearby Stays Recommended";
    headerNote =
      waitMins !== null
        ? `Estimated wait ~${formatMins(waitMins)} min (overnight/long gap at ${junctionLabel}).`
        : `Late-night or extended wait at ${junctionLabel}.`;
  } else if (waitMins !== null && waitMins >= 90) {
    headerBadge = "Station Wait & Alternate Modes";
    headerNote = `Estimated wait ~${formatMins(waitMins)} min at ${junctionLabel} — compare cabs, buses, or station lounges.`;
  }

  const hotelsGroup = (
    <div key="hotels" className="tactile-subframe space-y-2.5 rounded-lg p-3.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f1d1a]">
        <BedDouble className="h-4 w-4 text-[#1b61c6]" />
        Nearby Hotels &amp; Stays
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={buildGoogleMapsSearchUrl(`hotels near ${junctionQuery}`)}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
        >
          Hotels near {trip.junction_code}
          <ExternalLink className="h-3 w-3 text-[#645d50]" />
        </a>
        <a
          href={IRCTC_RETIRING_ROOMS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
        >
          IRCTC Retiring Rooms
          <ExternalLink className="h-3 w-3 text-[#645d50]" />
        </a>
      </div>
    </div>
  );

  const modesGroup = (
    <div key="modes" className="tactile-subframe space-y-2.5 rounded-lg p-3.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f1d1a]">
        <Car className="h-4 w-4 text-[#1b61c6]" />
        Other Connecting Modes
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={buildGoogleMapsDirectionsUrl(junctionQuery, destinationQuery, "driving")}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
        >
          <Car className="h-3.5 w-3.5 text-[#1b61c6]" />
          Cab / Drive Route
          <ExternalLink className="h-3 w-3 text-[#645d50]" />
        </a>
        <a
          href={buildGoogleMapsDirectionsUrl(junctionQuery, destinationQuery, "transit")}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
        >
          <TrainFront className="h-3.5 w-3.5 text-[#1b61c6]" />
          Transit Directions
          <ExternalLink className="h-3 w-3 text-[#645d50]" />
        </a>
        <a
          href={buildGoogleMapsSearchUrl(`food and waiting lounge near ${junctionQuery}`)}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
        >
          <Utensils className="h-3.5 w-3.5 text-[#b45309]" />
          Food &amp; Lounges
          <ExternalLink className="h-3 w-3 text-[#645d50]" />
        </a>
      </div>
    </div>
  );

  const bookGroup = (
    <div key="book" className="tactile-subframe space-y-2.5 rounded-lg p-3.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f1d1a]">
        <Ticket className="h-4 w-4 text-[#1b61c6]" />
        Book / Verify Externally
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={IRCTC_SEARCH_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
        >
          IRCTC Train Search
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
          href={buildGoogleMapsSearchUrl(junctionQuery)}
          target="_blank"
          rel="noopener noreferrer"
          className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
        >
          <Compass className="h-3.5 w-3.5 text-[#157347]" />
          Station Map
          <ExternalLink className="h-3 w-3 text-[#645d50]" />
        </a>
      </div>
    </div>
  );

  const groups = isLongOrOvernight
    ? [hotelsGroup, modesGroup, bookGroup]
    : [modesGroup, bookGroup, hotelsGroup];

  return (
    <section className="tactile-panel overflow-hidden rounded-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3">
        <div className="flex items-center gap-2">
          {isLongOrOvernight ? (
            <Moon className="h-4 w-4 text-[#b45309]" />
          ) : (
            <Compass className="h-4 w-4 text-[#1b61c6]" />
          )}
          <h3 className="text-sm font-semibold text-[#23201b]">
            What to Do If Delayed
          </h3>
        </div>
        <span className="rounded border border-[#c4bdb0] bg-[#e9e4da] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#4b453b] shadow-[inset_0_1px_2px_rgba(35,30,22,0.08)]">
          {headerBadge}
        </span>
      </div>

      <div className="space-y-3.5 p-5">
        <p className="text-xs text-[#544d42]">{headerNote}</p>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">{groups}</div>
        <p className="text-[11px] text-[#756d5f]">
          Opens external map &amp; booking sites — live room/seat pricing is verified there.
        </p>
      </div>
    </section>
  );
}
