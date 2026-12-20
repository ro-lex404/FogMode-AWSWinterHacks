"use client";

import { useEffect, useRef, useState } from "react";
import { CloudFog, Info, SunMedium } from "lucide-react";
import {
  fetchStationVisibility,
  type StationVisibility,
  type VisibilityTier,
} from "@/lib/weather";

interface VisibilityPillProps {
  stationCode: string;
  stationName: string;
}

const TIER_STYLES: Record<
  VisibilityTier,
  { pill: string; label: string }
> = {
  DENSE_FOG: {
    pill: "border-[#d69191] bg-[#fbe7e7] text-[#881313]",
    label: "Dense Fog",
  },
  MIST: {
    pill: "border-[#d4aa5b] bg-[#fcf2db] text-[#7c3d0b]",
    label: "Mist",
  },
  CLEAR: {
    pill: "border-[#bfb7a8] bg-[#e9e4da] text-[#4b453b]",
    label: "Clear",
  },
};

export function VisibilityPill({
  stationCode,
  stationName,
}: VisibilityPillProps) {
  const [visibility, setVisibility] = useState<StationVisibility | null>(null);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setVisibility(null);
    setOpen(false);

    void fetchStationVisibility(stationCode).then((result) => {
      if (active) {
        setVisibility(result);
      }
    });

    return () => {
      active = false;
    };
  }, [stationCode]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  // Strict fail-silent rule: render nothing while loading or when unavailable
  if (!visibility) {
    return null;
  }

  const style = TIER_STYLES[visibility.tier];
  const isClear = visibility.tier === "CLEAR";
  const displayName = stationName || stationCode;
  const codeUpper = stationCode.trim().toUpperCase();

  return (
    <div
      ref={containerRef}
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        onFocus={() => setOpen(true)}
        onBlur={(e) => {
          if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
            setOpen(false);
          }
        }}
        aria-expanded={open}
        aria-label={`Live visibility at ${displayName}: ${visibility.formatted}, ${style.label}. Activate for fog safety details.`}
        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold shadow-[inset_0_1px_2px_rgba(35,30,22,0.08)] transition focus:outline-none focus:ring-2 focus:ring-[#1b61c6]/40 ${style.pill}`}
      >
        {isClear ? (
          <SunMedium className="h-3.5 w-3.5 shrink-0 opacity-80" />
        ) : (
          <CloudFog className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="whitespace-nowrap">
          Visibility: {visibility.formatted} · {style.label}
        </span>
        <Info className="h-3 w-3 shrink-0 opacity-75" />
      </button>

      {open && (
        <div
          role="tooltip"
          className="tactile-panel absolute bottom-full left-0 z-30 mb-2 w-72 max-w-[calc(100vw-2.5rem)] rounded-lg p-3 text-left text-xs text-[#2c2822]"
        >
          <div className="mb-1.5 font-mono text-[11px] font-bold text-[#1f1d1a]">
            Live Visibility · {displayName} ({codeUpper})
          </div>
          <p className="leading-relaxed text-[#4f483d]">
            {isClear
              ? `Skies are currently clear near ${displayName} (${visibility.formatted} visibility), so local fog isn't slowing trains here — though North-originating trains can still carry cascading delays from fog zones where Indian Railways rules (G&SR) cap speeds to 60–75 km/h (30 km/h on caution signals).`
              : `Low visibility (${visibility.formatted}) detected near ${displayName}. Under Indian Railways fog safety rules (G&SR), loco pilots cap speeds at 60–75 km/h (and 30 km/h on caution signals), which frequently stretches arrival times.`}
          </p>
          <div className="mt-2 border-t border-[#d4cec2] pt-1.5 font-mono text-[10px] text-[#756d5f]">
            Live via Open-Meteo · Updates every 15m
          </div>
        </div>
      )}
    </div>
  );
}
