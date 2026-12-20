"use client";

import { useMemo } from "react";
import { INDIA_OUTLINE } from "@/data/indiaOutline";
import { findStation, STATIONS } from "@/lib/stations";
import type { RiskState } from "@/lib/types";

interface CorridorMiniMapProps {
  junctionCode: string;
  destinationCode: string;
  originCode?: string;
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

// Survey of India composite bounding box with cos(22°) equirectangular aspect correction
const MIN_LNG = 68.0;
const MAX_LNG = 97.5;
const MIN_LAT = 6.5;
const MAX_LAT = 37.2;
const COS_MID_LAT = Math.cos((22 * Math.PI) / 180);
const DATA_W = (MAX_LNG - MIN_LNG) * COS_MID_LAT;
const DATA_H = MAX_LAT - MIN_LAT;

const VIEW_W = 220;
const VIEW_H = 240;
const PAD = 12;
const SCALE = Math.min((VIEW_W - PAD * 2) / DATA_W, (VIEW_H - PAD * 2) / DATA_H);
const OFFSET_X = (VIEW_W - DATA_W * SCALE) / 2;
const OFFSET_Y = (VIEW_H - DATA_H * SCALE) / 2;

function project(lat: number, lng: number): { x: number; y: number } {
  const x = OFFSET_X + (lng - MIN_LNG) * COS_MID_LAT * SCALE;
  const y = OFFSET_Y + (MAX_LAT - lat) * SCALE;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

// Simplified mainland India outline from DataMeet (CC BY 4.0, Survey of India boundaries).
// Both outline and station dots share the exact same project() function.
const INDIA_PATH =
  INDIA_OUTLINE.map(([lng, lat], idx) => {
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
  originCode,
  riskState = "AT_RISK",
  compact = false,
}: CorridorMiniMapProps) {
  const jCode = junctionCode.trim().toUpperCase();
  const dCode = destinationCode.trim().toUpperCase();
  const oCode = originCode?.trim().toUpperCase() || "";
  const hasDistinctOrigin = Boolean(oCode && oCode !== jCode && oCode !== dCode);

  const hubs = useMemo(() => {
    const codeSet = new Set([...HUB_CODES, jCode, dCode, ...(hasDistinctOrigin ? [oCode] : [])]);
    return STATIONS.filter(
      (s) => codeSet.has(s.code) && s.lat !== undefined && s.lng !== undefined
    ).map((s) => ({
      code: s.code,
      name: s.name,
      ...project(s.lat!, s.lng!),
    }));
  }, [jCode, dCode, oCode, hasDistinctOrigin]);

  const jStation = findStation(jCode);
  const dStation = findStation(dCode);
  const oStation = hasDistinctOrigin ? findStation(oCode) : undefined;
  const jPt =
    jStation?.lat !== undefined && jStation?.lng !== undefined
      ? project(jStation.lat, jStation.lng)
      : null;
  const dPt =
    dStation?.lat !== undefined && dStation?.lng !== undefined
      ? project(dStation.lat, dStation.lng)
      : null;
  const oPt =
    oStation?.lat !== undefined && oStation?.lng !== undefined
      ? project(oStation.lat, oStation.lng)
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

  let leg1ArcPath: string | null = null;
  if (oPt && jPt) {
    const mx = (oPt.x + jPt.x) / 2;
    const my = (oPt.y + jPt.y) / 2;
    const dx = jPt.x - oPt.x;
    const dy = jPt.y - oPt.y;
    const cx = mx - dy * 0.2;
    const cy = my + dx * 0.2;
    leg1ArcPath = `M ${oPt.x} ${oPt.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${jPt.x} ${jPt.y}`;
  }

  // Dynamic label offsets so close pairs (like CNB & BSB) never overlap
  const getEndpointLabelOffset = (
    code: string,
    pt: { x: number; y: number }
  ): { dx: number; dy: number; anchor: "start" | "end" } => {
    if (jPt && dPt) {
      const other = code === jCode ? dPt : code === dCode ? jPt : jPt;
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
  const headerCorridor = hasDistinctOrigin
    ? `${oCode} → ${jCode} → ${dCode}`
    : `${jCode} → ${dCode}`;

  return (
    <div
      className={`tactile-recessed relative overflow-hidden rounded-lg ${
        compact ? "p-2" : "p-2.5"
      }`}
    >
      <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[10px] text-[#6b6356]">
        <span className="shrink-0 font-semibold uppercase tracking-wider">India Corridor</span>
        <span className="truncate font-bold text-[#1b61c6]">{headerCorridor}</span>
      </div>

      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className={compact ? "h-36 w-full" : "h-40 w-full"}
        role="img"
        aria-label={`India railway corridor map highlighting ${headerCorridor}`}
      >
        {/* Subtle instrument coordinate grid */}
        <g stroke="#dcd6ca" strokeWidth="0.55" strokeDasharray="2 3">
          <line x1="55" y1="10" x2="55" y2="230" />
          <line x1="110" y1="10" x2="110" y2="230" />
          <line x1="165" y1="10" x2="165" y2="230" />
          <line x1="14" y1="60" x2="206" y2="60" />
          <line x1="14" y1="120" x2="206" y2="120" />
          <line x1="14" y1="180" x2="206" y2="180" />
        </g>

        {/* Simplified Survey of India outline projected from real lat/lng */}
        <path
          d={INDIA_PATH}
          fill="#eae4d8"
          stroke="#b9b0a0"
          strokeWidth="1.05"
          strokeLinejoin="round"
        />

        {/* Optional Leg 1 incoming arc */}
        {leg1ArcPath && (
          <path
            d={leg1ArcPath}
            fill="none"
            stroke="#1b61c6"
            strokeWidth="1.6"
            strokeDasharray="3 3"
            strokeLinecap="round"
            opacity="0.75"
          />
        )}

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
          const isOrigin = hasDistinctOrigin && hub.code === oCode;
          const labelPos =
            isEndpoint || isOrigin
              ? getEndpointLabelOffset(hub.code, hub)
              : { dx: 4, dy: 2.5, anchor: "start" as const };
          const dotColor = isEndpoint ? strokeColor : isOrigin ? "#1b61c6" : "#8d8577";

          return (
            <g key={hub.code}>
              {(isEndpoint || isOrigin) && (
                <circle
                  cx={hub.x}
                  cy={hub.y}
                  r={isEndpoint ? 5.5 : 4.5}
                  fill={dotColor}
                  opacity="0.22"
                />
              )}
              <circle
                cx={hub.x}
                cy={hub.y}
                r={isEndpoint ? 3.2 : isOrigin ? 2.6 : 1.7}
                fill={dotColor}
                stroke={isEndpoint || isOrigin ? "#fbfaf6" : "none"}
                strokeWidth={isEndpoint || isOrigin ? 1.1 : 0}
              />
              {(isEndpoint || isOrigin || !compact) && (
                <text
                  x={hub.x + labelPos.dx}
                  y={hub.y + labelPos.dy}
                  textAnchor={labelPos.anchor}
                  className="font-mono"
                  fontSize={isEndpoint ? "7.5" : isOrigin ? "6.8" : "5.8"}
                  fontWeight={isEndpoint || isOrigin ? "700" : "500"}
                  fill={isEndpoint || isOrigin ? "#1c1915" : "#7c7467"}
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
