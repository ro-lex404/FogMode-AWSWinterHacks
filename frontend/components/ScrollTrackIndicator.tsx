"use client";

import { useEffect, useState } from "react";

/**
 * Slim (~10px) horizontal railway track pinned beneath the sticky navbar.
 * A minimal SVG locomotive glides left-to-right with scroll progress via
 * passive scroll listener + requestAnimationFrame (respects prefers-reduced-motion).
 */
export function ScrollTrackIndicator() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    let rafId = 0;
    const update = () => {
      rafId = 0;
      const doc = document.documentElement;
      const scrollable = Math.max(1, doc.scrollHeight - window.innerHeight);
      const pct = Math.min(1, Math.max(0, window.scrollY / scrollable));
      setProgress(pct);
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="relative h-[10px] w-full overflow-hidden border-t border-[#d6cfc2] bg-[#eae5db]"
    >
      {/* Subtle sleeper ticks */}
      <div
        className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 opacity-45"
        style={{
          backgroundImage:
            "repeating-linear-gradient(90deg, #8f8778 0px, #8f8778 2px, transparent 2px, transparent 10px)",
        }}
      />
      {/* Active rail fill */}
      <div
        className="absolute left-0 top-1/2 h-[2px] -translate-y-1/2 bg-[#1b61c6]"
        style={{ width: `${(progress * 100).toFixed(2)}%` }}
      />
      {/* Minimal SVG Locomotive */}
      <div
        className="absolute top-1/2 -translate-y-1/2"
        style={{ left: `calc(${(progress * 100).toFixed(2)}% - 12px)` }}
      >
        <svg width="24" height="9" viewBox="0 0 24 9" fill="none">
          <rect x="1" y="2" width="17" height="5" rx="1.5" fill="#1b61c6" />
          <path d="M18 2.5H21.5L23 5.5V7H18V2.5Z" fill="#144996" />
          <rect x="4" y="3.2" width="3" height="1.8" rx="0.4" fill="#f6f3ec" />
          <rect x="9" y="3.2" width="3" height="1.8" rx="0.4" fill="#f6f3ec" />
          <circle cx="5.5" cy="7.5" r="1" fill="#2c2822" />
          <circle cx="15.5" cy="7.5" r="1" fill="#2c2822" />
          <circle cx="20.5" cy="7.5" r="1" fill="#2c2822" />
        </svg>
      </div>
    </div>
  );
}
