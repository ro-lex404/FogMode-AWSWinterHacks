"use client";

import { useState } from "react";
import {
  BedDouble,
  Bus,
  Car,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  LifeBuoy,
  TrainFront,
} from "lucide-react";
import {
  buildGoogleMapsDirectionsUrl,
  findStation,
  IRCTC_RETIRING_ROOMS_URL,
  IRCTC_SEARCH_URL,
  REDBUS_URL,
} from "@/lib/stations";
import type { EvaluationResult, TripRecord } from "@/lib/types";

interface RescueActionsCardProps {
  trip: TripRecord;
  evaluation: EvaluationResult;
}

export function RescueActionsCard({
  trip,
  evaluation,
}: RescueActionsCardProps) {
  const isUrgent = evaluation.risk_state !== "SAFE";
  const [manualToggle, setManualToggle] = useState<boolean | null>(null);
  const expanded = manualToggle !== null ? manualToggle : isUrgent;

  const junction = findStation(trip.junction_code);
  const destination = findStation(trip.destination_code);

  const junctionName = junction?.name ?? trip.junction_code;
  const junctionCity = junction?.state ? `${junction.name} ${junction.state}` : junctionName;
  const destinationName = destination?.name ?? trip.destination_code;

  const googleHotelsUrl = `https://www.google.com/maps/search/hotels+near+${encodeURIComponent(
    `${junctionName} ${junction?.state ?? ""} railway station`.trim()
  )}`;
  const bookingUrl = `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(
    `${junctionName}, India`
  )}`;
  const makeMyTripUrl = "https://www.makemytrip.com/hotels/";
  const googleTransitUrl = buildGoogleMapsDirectionsUrl(
    `${junctionName} railway station`,
    `${destinationName} railway station`,
    "transit"
  );
  const googleDriveUrl = buildGoogleMapsDirectionsUrl(
    `${junctionName} railway station`,
    `${destinationName} railway station`,
    "driving"
  );

  return (
    <section className="tactile-panel overflow-hidden rounded-xl">
      <button
        type="button"
        onClick={() => setManualToggle(!expanded)}
        className="flex w-full flex-wrap items-center justify-between gap-2 border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3 text-left"
      >
        <div className="flex items-center gap-2">
          <LifeBuoy
            className={`h-4 w-4 ${isUrgent ? "text-[#b45309]" : "text-[#1b61c6]"}`}
          />
          <h3 className="text-sm font-semibold text-[#23201b]">
            What to do if delayed? — Rescue Hub
          </h3>
          <span className="rounded border border-[#c4bdb0] bg-[#e9e4da] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4b453b] shadow-[inset_0_1px_2px_rgba(35,30,22,0.08)]">
            {junctionName} ({trip.junction_code})
          </span>
        </div>

        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1b61c6]">
          {expanded ? "Hide options" : "View hotels & alternate transport"}
          {expanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="space-y-3.5 p-5">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {/* Tile A: Nearby Hotels */}
            <div className="tactile-subframe space-y-2.5 rounded-lg p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f1d1a]">
                <BedDouble className="h-4 w-4 text-[#1b61c6]" />
                Nearby Hotels at {junctionName}
              </div>
              <p className="text-[11px] text-[#5c5549]">
                For long or overnight fog holds near {junctionCity}.
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={googleHotelsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  Google Maps Hotels
                  <ExternalLink className="h-3 w-3 text-[#645d50]" />
                </a>
                <a
                  href={makeMyTripUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  MakeMyTrip
                  <ExternalLink className="h-3 w-3 text-[#645d50]" />
                </a>
                <a
                  href={bookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  Booking.com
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

            {/* Tile B: Other Transport Options */}
            <div className="tactile-subframe space-y-2.5 rounded-lg p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f1d1a]">
                <Car className="h-4 w-4 text-[#1b61c6]" />
                Other Transport ({junctionName} → {destinationName})
              </div>
              <p className="text-[11px] text-[#5c5549]">
                Compare intercity buses, cabs, and live transit routes.
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={googleTransitUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  <Compass className="h-3.5 w-3.5 text-[#157347]" />
                  Google Maps Transit
                  <ExternalLink className="h-3 w-3 text-[#645d50]" />
                </a>
                <a
                  href={googleDriveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  <Car className="h-3.5 w-3.5 text-[#1b61c6]" />
                  Cab / Drive Route
                  <ExternalLink className="h-3 w-3 text-[#645d50]" />
                </a>
                <a
                  href={REDBUS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  <Bus className="h-3.5 w-3.5 text-[#b45309]" />
                  redBus Intercity
                  <ExternalLink className="h-3 w-3 text-[#645d50]" />
                </a>
              </div>
            </div>

            {/* Tile C: Quick Rail Booking Redirects */}
            <div className="tactile-subframe space-y-2.5 rounded-lg p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f1d1a]">
                <TrainFront className="h-4 w-4 text-[#1b61c6]" />
                Quick Booking Redirects
              </div>
              <p className="text-[11px] text-[#5c5549]">
                Verify live seat availability and current-reservation charts externally.
              </p>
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
                  href="https://www.confirmtkt.com/rbooking-d/trains"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tactile-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  ConfirmTkt
                  <ExternalLink className="h-3 w-3 text-[#645d50]" />
                </a>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#756d5f]">
            External links open in a new tab — live room rates, cab fares, and seat
            availability are verified directly on those sites.
          </p>
        </div>
      )}
    </section>
  );
}
