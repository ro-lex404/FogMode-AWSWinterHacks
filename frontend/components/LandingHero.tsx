"use client";

import {
  ArrowDown,
  ArrowRight,
  Compass,
  Play,
  Radio,
  ShieldCheck,
  TrainFront,
  Users,
} from "lucide-react";
import { CorridorMiniMap } from "./CorridorMiniMap";

interface LandingHeroProps {
  loading: boolean;
  onLaunchDemo: () => void;
  onScrollToSetup: () => void;
}

const PILLARS = [
  {
    icon: Users,
    title: "Personal Transfer Buffer",
    body: "10m base plus your profile: family luggage +25m extra (35m total), wheelchair +35m extra (45m total), or cab +50m extra (60m total).",
  },
  {
    icon: Radio,
    title: "Signal Uncertainty Guard",
    body: "When dense fog silences live GPS pings past 15 minutes, an automatic uncertainty buffer protects your ETA.",
  },
  {
    icon: Compass,
    title: "Instant Backup Routes",
    body: "The moment a connection turns tight or missed, Fog Mode surfaces the next 2 reachable trains or buses.",
  },
];

export function LandingHero({
  loading,
  onLaunchDemo,
  onScrollToSetup,
}: LandingHeroProps) {
  return (
    <div className="space-y-8">
      {/* Split Hero */}
      <section className="grid grid-cols-1 items-center gap-8 pt-2 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <span className="tactile-pill inline-flex items-center gap-2 rounded-full px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider">
            <span className="h-2 w-2 rounded-full bg-emerald-600" />
            Winter Rail Protection · Live + Replay
          </span>

          <h1 className="font-serif text-4xl font-semibold leading-[1.1] tracking-tight text-[#1c1915] sm:text-5xl">
            Know if fog will break your train connection — before you&apos;re
            stranded.
          </h1>

          <p className="max-w-xl font-serif text-lg italic leading-relaxed text-[#5c5549]">
            Standard trackers only show raw minutes late. Fog Mode factors in
            your walking buffer, stale GPS dropouts, and the next reachable
            backup train or bus.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={loading}
              onClick={onLaunchDemo}
              className="tactile-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" />
              {loading ? "Starting Demo..." : "Launch Winter Fog Demo"}
            </button>

            <button
              type="button"
              onClick={onScrollToSetup}
              className="tactile-btn inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold"
            >
              Check My Connection
              <ArrowDown className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tactile Hardware-Style Preview Card */}
        <div className="lg:col-span-5">
          <div className="tactile-panel overflow-hidden rounded-xl">
            {/* Window Title Bar */}
            <div className="flex items-center justify-between border-b border-[#b7afa0] bg-gradient-to-b from-[#f5f2eb] to-[#e4dfd5] px-4 py-2.5">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border border-rose-700/40 bg-[#e05d4f]" />
                <span className="h-2.5 w-2.5 rounded-full border border-amber-700/40 bg-[#e3a83b]" />
                <span className="h-2.5 w-2.5 rounded-full border border-emerald-700/40 bg-[#4ea85c]" />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#474137]">
                Connection Monitor · CNB
              </span>
              <span className="font-mono text-[10px] text-[#7a7264]">IST</span>
            </div>

            {/* Inner Beveled Frame */}
            <div className="p-4">
              <div className="tactile-subframe space-y-3.5 rounded-lg p-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#2a2620]">
                    <TrainFront className="h-3.5 w-3.5 text-[#1b61c6]" />
                    <span>12302</span>
                    <ArrowRight className="h-3 w-3 text-[#8a8274]" />
                    <span className="rounded bg-[#ded8cb] px-1.5 py-0.5 text-[11px]">
                      CNB
                    </span>
                    <ArrowRight className="h-3 w-3 text-[#8a8274]" />
                    <span>22436</span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded border border-amber-700/35 bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
                    AT RISK
                  </span>
                </div>

                {/* Recessed Time-to-Spare Meter */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#544d42]">
                      Transfer Window Used
                    </span>
                    <span className="font-mono font-bold text-amber-800">
                      +18 min spare
                    </span>
                  </div>
                  <div className="tactile-track h-3 w-full overflow-hidden rounded-full p-[1px]">
                    <div
                      className="h-full rounded-full bg-gradient-to-b from-[#3b89ef] to-[#1b61c6]"
                      style={{ width: "74%" }}
                    />
                  </div>
                </div>

                {/* Minimalist India Corridor Mini-Map */}
                <CorridorMiniMap
                  junctionCode="CNB"
                  destinationCode="BSB"
                  riskState="AT_RISK"
                  compact
                />

                {/* Recessed Backup Preview */}
                <div className="tactile-recessed flex items-center justify-between rounded-md px-3 py-2 text-xs">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-[#756d5f]">
                      Next Reachable Backup
                    </div>
                    <div className="font-semibold text-[#23201b]">
                      15004 Chauri Chaura Exp
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold text-[#1b61c6]">
                    10:15 AM IST
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[#665e52]">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    Anti-spam alerts
                  </span>
                  <span className="whitespace-nowrap font-mono font-medium">
                    Family · 35m total
                  </span>
                </div>
              </div>
            </div>

            {/* Sleek signature track line with gliding SVG train on mount */}
            <div
              aria-hidden="true"
              className="relative flex h-5 items-center border-t border-[#c5beb0] bg-[#e5e0d6] px-4"
            >
              <div
                className="h-[2px] w-full opacity-55"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(90deg, #8a8274 0px, #8a8274 3px, transparent 3px, transparent 9px)",
                }}
              />
              <div className="animate-train-glide absolute right-5 top-1/2 -translate-y-1/2">
                <svg width="34" height="11" viewBox="0 0 34 11" fill="none">
                  <rect x="1" y="2.5" width="24" height="6" rx="1.5" fill="#1b61c6" />
                  <path d="M25 3H30.5L33 6.5V8.5H25V3Z" fill="#144996" />
                  <rect x="4.5" y="4" width="4" height="2" rx="0.5" fill="#f6f3ec" />
                  <rect x="11" y="4" width="4" height="2" rx="0.5" fill="#f6f3ec" />
                  <rect x="17.5" y="4" width="4" height="2" rx="0.5" fill="#f6f3ec" />
                  <circle cx="6.5" cy="9.2" r="1.2" fill="#2c2822" />
                  <circle cx="18.5" cy="9.2" r="1.2" fill="#2c2822" />
                  <circle cx="29" cy="9.2" r="1.2" fill="#2c2822" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Tactile Value Pillars */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {PILLARS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="tactile-panel rounded-xl p-4"
            >
              <div className="mb-2.5 inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#b5ad9e] bg-[#f7f4ed] text-[#1b61c6] shadow-[inset_0_1px_0_#fff]">
                <Icon className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-semibold text-[#211e19]">
                {item.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#5c5549]">
                {item.body}
              </p>
            </div>
          );
        })}
      </section>
    </div>
  );
}
