"use client";

import { useMemo } from "react";
import { findStation, STATIONS } from "@/lib/stations";
import type { RiskState } from "@/lib/types";

interface CorridorMiniMapProps {
  junctionCode: string;
  destinationCode: string;
  riskState?: RiskState;
  compact?: boolean;
}

const HUB_CODES = [
  "NDLS",
  "CNB",
  "BSB",
  "LKO",
  "SBC",
  "MAS",
  "ERS",
  "CSMT",
  "HWH",
  "HYB",
  "BZA",
  "TVC",
  "NGP",
];

// Projection box aligned to real India lat/lng bounds
const MIN_LNG = 68.0;
const MAX_LNG = 97.5;
const MIN_LAT = 6.5;
const MAX_LAT = 35.8;
const VIEW_W = 220;
const VIEW_H = 210;
const PAD = 14;

function project(lat: number, lng: number): { x: number; y: number } {
  const x =
    PAD + ((lng - MIN_LNG) / (MAX_LNG - MIN_LNG)) * (VIEW_W - PAD * 2);
  const y =
    PAD + ((MAX_LAT - lat) / (MAX_LAT - MIN_LAT)) * (VIEW_H - PAD * 2);
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

// Simplified recognizable India coastline in real [lat, lng] coordinates,
// projected through the exact same function as the station dots.
const INDIA_COAST_LATLNG: Array<[number, number]> = [
  [35.2, 74.8], [34.4, 77.8], [32.7, 79.0], [30.2, 80.3], [28.7, 81.2],
  [27.5, 84.8], [26.7, 88.1], [27.9, 88.9], [27.5, 91.8], [28.8, 95.8],
  [27.8, 97.0], [25.6, 95.1], [23.8, 93.3], [22.2, 92.9], [24.8, 92.2],
  [25.2, 89.9], [22.0, 88.9], [21.5, 87.2], [19.8, 85.8], [17.7, 83.3],
  [15.8, 80.9], [13.1, 80.3], [10.3, 79.8], [8.1, 77.55], [8.5, 76.9],
  [10.0, 76.2], [12.9, 74.8], [15.4, 73.8], [19.0, 72.8], [21.7, 72.6],
  [20.7, 70.9], [22.5, 69.0], [23.7, 68.7], [24.7, 71.0], [26.8, 70.1],
  [29.9, 73.9], [32.3, 74.6], [34.2, 73.8],
];

const INDIA_PATH =
  INDIA_COAST_LATLNG.map(([lat, lng], idx) => {
    const pt = project(lat, lng);
    return `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`;
  }).join(" ") + " Z";

const ARC_COLOR: Record<RiskState, string> = {
  SAFE: "#157347",
  AT_RISK: "#c27803",
  MISSED: "#b91c1c",
};

export function CorridorMiniMap({
  junctionCode,
  destinationCode,
  riskState = "AT_RISK",
  compact = false,
}: CorridorMiniMapProps) {
  const jCode = junctionCode.trim().toUpperCase();
  const dCode = destinationCode.trim().toUpperCase();

  const hubs = useMemo(() => {
    const codeSet = new Set([...HUB_CODES, jCode, dCode]);
    return STATIONS.filter(
      (s) => codeSet.has(s.code) && s.lat !== undefined && s.lng !== undefined
    ).map((s) => ({
      code: s.code,
      name: s.name,
      ...project(s.lat!, s.lng!),
    }));
  }, [jCode, dCode]);

  const jStation = findStation(jCode);
  const dStation = findStation(dCode);
  const jPt =
    jStation?.lat !== undefined && jStation?.lng !== undefined
      ? project(jStation.lat, jStation.lng)
      : null;
  const dPt =
    dStation?.lat !== undefined && dStation?.lng !== undefined
      ? project(dStation.lat, dStation.lng)
      : null;

  let arcPath: string | null = null;
  if (jPt && dPt) {
    const mx = (jPt.x + dPt.x) / 2;
    const my = (jPt.y + dPt.y) / 2;
    const dx = dPt.x - jPt.x;
    const dy = dPt.y - jPt.y;
    const cx = mx - dy * 0.25;
    const cy = my + dx * 0.25;
    arcPath = `M ${jPt.x} ${jPt.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${dPt.x} ${dPt.y}`;
  }

  // Dynamic label offsets so close pairs (like CNB & BSB) never overlap
  const getEndpointLabelOffset = (
    code: string,
    pt: { x: number; y: number }
  ): { dx: number; dy: number; anchor: "start" | "end" } => {
    if (jPt && dPt) {
      const other = code === jCode ? dPt : jPt;
      const isLeft = pt.x <= other.x;
      const isAbove = pt.y <= other.y;
      return {
        dx: isLeft ? -6 : 6,
        dy: isAbove ? -4 : 9,
        anchor: isLeft ? "end" : "start",
      };
    }
    return {
      dx: pt.x > 145 ? -6 : 6,
      dy: 3,
      anchor: pt.x > 145 ? "end" : "start",
    };
  };

  const strokeColor = ARC_COLOR[riskState];

  return (
    <div
      className={`tactile-recessed relative overflow-hidden rounded-lg ${
        compact ? "p-2" : "p-2.5"
      }`}
    >
      <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#6b6356]">
        <span className="font-semibold uppercase tracking-wider">India Corridor</span>
        <span className="font-bold text-[#1b61c6]">
          {jCode} → {dCode}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className={compact ? "h-32 w-full" : "h-36 w-full"}
        role="img"
        aria-label={`India railway corridor map highlighting ${jCode} to ${dCode}`}
      >
        {/* Subtle instrument coordinate grid */}
        <g stroke="#dcd6ca" strokeWidth="0.55" strokeDasharray="2 3">
          <line x1="55" y1="10" x2="55" y2="200" />
          <line x1="110" y1="10" x2="110" y2="200" />
          <line x1="165" y1="10" x2="165" y2="200" />
          <line x1="14" y1="60" x2="206" y2="60" />
          <line x1="14" y1="115" x2="206" y2="115" />
          <line x1="14" y1="170" x2="206" y2="170" />
        </g>

        {/* Simplified India coastline projected from real lat/lng */}
        <path
          d={INDIA_PATH}
          fill="#eae4d8"
          stroke="#b9b0a0"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />

        {/* Animated dashed corridor arc */}
        {arcPath && (
          <path
            d={arcPath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.1"
            strokeDasharray="5 3"
            strokeLinecap="round"
            className="animate-dash-flow"
          />
        )}

        {/* Major hub dots */}
        {hubs.map((hub) => {
          const isEndpoint = hub.code === jCode || hub.code === dCode;
          const labelPos = isEndpoint
            ? getEndpointLabelOffset(hub.code, hub)
            : { dx: 4, dy: 2.5, anchor: "start" as const };

          return (
            <g key={hub.code}>
              {isEndpoint && (
                <circle
                  cx={hub.x}
                  cy={hub.y}
                  r="5.5"
                  fill={strokeColor}
                  opacity="0.22"
                />
              )}
              <circle
                cx={hub.x}
                cy={hub.y}
                r={isEndpoint ? 3.2 : 1.7}
                fill={isEndpoint ? strokeColor : "#8d8577"}
                stroke={isEndpoint ? "#fbfaf6" : "none"}
                strokeWidth={isEndpoint ? 1.1 : 0}
              />
              {(isEndpoint || !compact) && (
                <text
                  x={hub.x + labelPos.dx}
                  y={hub.y + labelPos.dy}
                  textAnchor={labelPos.anchor}
                  className="font-mono"
                  fontSize={isEndpoint ? "7.5" : "5.8"}
                  fontWeight={isEndpoint ? "700" : "500"}
                  fill={isEndpoint ? "#1c1915" : "#7c7467"}
                >
                  {hub.code}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
