"use client";

import {
  ArrowDown,
  Compass,
  Play,
  Radio,
  Users,
} from "lucide-react";
import { HeroTrainScene } from "./HeroTrainScene";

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

        {/* Custom Animated Train-in-Fog SVG Illustration */}
        <div className="lg:col-span-5">
          <HeroTrainScene />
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
