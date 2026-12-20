"use client";

export function HeroTrainScene() {
  return (
    <div className="tactile-panel overflow-hidden rounded-2xl p-2.5">
      <div className="relative overflow-hidden rounded-xl border border-[#c5beb0] bg-[#f5f2eb] shadow-[inset_0_2px_6px_rgba(32,28,22,0.08)]">
        <svg
          viewBox="0 0 460 286"
          className="block h-auto w-full"
          role="img"
          aria-label="Animated illustration of an Indian express train gliding through winter fog past a colour-light signal"
        >
          <defs>
            {/* Subtle warm winter mist sky */}
            <linearGradient id="fogSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f8f6f0" />
              <stop offset="65%" stopColor="#ece8de" />
              <stop offset="100%" stopColor="#e2ddd2" />
            </linearGradient>

            {/* Golden headlight beam cutting through fog */}
            <linearGradient id="headlightBeam" x1="0" y1="0.5" x2="1" y2="0.5">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.62" />
              <stop offset="28%" stopColor="#fbbf24" stopOpacity="0.34" />
              <stop offset="70%" stopColor="#fde68a" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#fef3c7" stopOpacity="0" />
            </linearGradient>

            {/* Locomotive royal blue body gradient */}
            <linearGradient id="locoBlue" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2b74f0" />
              <stop offset="100%" stopColor="#1752ba" />
            </linearGradient>

            {/* Coach silver-cream roof */}
            <linearGradient id="coachCream" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fcfbf8" />
              <stop offset="100%" stopColor="#e5dfd3" />
            </linearGradient>

            {/* Embankment gradient */}
            <linearGradient id="ballastGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#cfc8b9" />
              <stop offset="100%" stopColor="#e6e1d6" />
            </linearGradient>

            {/* Subtle sky dot grid pattern */}
            <pattern
              id="sceneDots"
              width="16"
              height="16"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="2" cy="2" r="0.8" fill="#bfb7a7" opacity="0.45" />
            </pattern>
          </defs>

          {/* Sky backdrop + subtle dot grid */}
          <rect width="460" height="286" fill="url(#fogSky)" />
          <rect width="460" height="218" fill="url(#sceneDots)" />

          {/* Soft distant horizon ridges fading into fog */}
          <path
            d="M0 198 Q70 176 150 190 T310 182 T460 194 L460 222 L0 222 Z"
            fill="#ded8cb"
            opacity="0.7"
          />

          {/* Distant winter trees / poles hint */}
          <g fill="#cfc9ba" opacity="0.55">
            <circle cx="48" cy="186" r="14" />
            <circle cx="62" cy="190" r="11" />
            <circle cx="152" cy="184" r="13" />
            <circle cx="348" cy="188" r="12" />
          </g>

          {/* Back drifting fog bands */}
          <g className="animate-hero-fog-back" opacity="0.72">
            <ellipse cx="95" cy="126" rx="110" ry="18" fill="#ffffff" opacity="0.58" />
            <ellipse cx="260" cy="112" rx="135" ry="20" fill="#fbfaf6" opacity="0.52" />
            <ellipse cx="395" cy="138" rx="95" ry="16" fill="#ffffff" opacity="0.5" />
          </g>

          {/* Overhead Catenary (OHE) Masts & Wire */}
          <g stroke="#9a9284" strokeLinecap="round">
            {/* Left mast */}
            <line x1="68" y1="88" x2="68" y2="218" strokeWidth="3" />
            <line x1="68" y1="98" x2="102" y2="112" strokeWidth="1.8" />
            <line x1="68" y1="112" x2="104" y2="112" strokeWidth="1.4" />
            {/* Right mast */}
            <line x1="364" y1="88" x2="364" y2="218" strokeWidth="3" />
            <line x1="364" y1="98" x2="332" y2="112" strokeWidth="1.8" />
            <line x1="364" y1="112" x2="330" y2="112" strokeWidth="1.4" />
            {/* Catenary carrier + contact wire */}
            <path d="M0 98 Q230 104 460 98" fill="none" strokeWidth="1" opacity="0.65" />
            <line x1="0" y1="112" x2="460" y2="112" strokeWidth="1.25" opacity="0.85" />
          </g>

          {/* Minimal telemetry badge in top-left sky */}
          <g transform="translate(18, 18)">
            <rect
              x="0"
              y="0"
              width="124"
              height="24"
              rx="12"
              fill="#fbfaf6"
              stroke="#c5beb0"
              strokeWidth="1"
            />
            <circle cx="13" cy="12" r="3.5" fill="#d97706" className="animate-pulse" />
            <text
              x="23"
              y="15.5"
              fill="#3d372e"
              fontSize="9.5"
              fontWeight="700"
              className="font-mono"
            >
              VISIBILITY: 180m
            </text>
          </g>

          {/* Top-right subtle corridor label */}
          <g transform="translate(348, 18)">
            <rect
              x="0"
              y="0"
              width="94"
              height="24"
              rx="6"
              fill="#f9e69b"
              stroke="#b59638"
              strokeWidth="1"
            />
            <text
              x="47"
              y="15.5"
              textAnchor="middle"
              fill="#241e0d"
              fontSize="9.5"
              fontWeight="700"
              className="font-mono"
            >
              NDLS → CNB
            </text>
          </g>

          {/* Ballast embankment & steel rail track */}
          <rect x="0" y="218" width="460" height="68" fill="url(#ballastGrad)" />
          <line x1="0" y1="218" x2="460" y2="218" stroke="#6f685d" strokeWidth="2.4" />
          <line x1="0" y1="221" x2="460" y2="221" stroke="#b3ab9c" strokeWidth="1" />
          {/* Sleepers */}
          <g fill="#9e9585" opacity="0.72">
            {Array.from({ length: 24 }).map((_, idx) => (
              <rect
                key={idx}
                x={idx * 20 + 2}
                y={220}
                width="8"
                height="3.2"
                rx="0.8"
              />
            ))}
          </g>

          {/* Moving Train + Headlight Cone group */}
          <g className="animate-hero-train">
            {/* Warm golden headlight beam cutting forward into fog */}
            <polygon
              points="318,187 460,142 460,236 318,196"
              fill="url(#headlightBeam)"
            />

            {/* Soft under-train shadow */}
            <ellipse cx="176" cy="218" rx="152" ry="3.5" fill="#463f35" opacity="0.22" />

            {/* Pantograph reaching OHE contact wire */}
            <g stroke="#4b453b" strokeWidth="1.6" strokeLinecap="round" fill="none">
              <polyline points="262,158 273,136 266,113" />
              <line x1="254" y1="113" x2="278" y2="113" strokeWidth="2.2" />
            </g>

            {/* Coach 2 (leftmost passenger coach) */}
            <g transform="translate(22, 160)">
              <rect
                x="0"
                y="0"
                width="98"
                height="50"
                rx="6"
                fill="url(#coachCream)"
                stroke="#8d8577"
                strokeWidth="1.2"
              />
              {/* Royal blue roof & lower livery band */}
              <path d="M0 6 Q0 0 6 0 L92 0 Q98 0 98 6 L98 11 L0 11 Z" fill="#1d63ed" />
              <rect x="0" y="34" width="98" height="10" fill="#1b61c6" />
              <rect x="0" y="44" width="98" height="2.2" fill="#d97706" />
              {/* Windows */}
              <g fill="#2b3a4f" opacity="0.88">
                <rect x="10" y="17" width="14" height="11" rx="2" />
                <rect x="30" y="17" width="14" height="11" rx="2" />
                <rect x="50" y="17" width="14" height="11" rx="2" />
                <rect x="70" y="17" width="14" height="11" rx="2" />
              </g>
              {/* Warm cabin interior reflection */}
              <g fill="#fde68a" opacity="0.35">
                <rect x="11" y="18" width="5" height="9" rx="1" />
                <rect x="31" y="18" width="5" height="9" rx="1" />
                <rect x="51" y="18" width="5" height="9" rx="1" />
                <rect x="71" y="18" width="5" height="9" rx="1" />
              </g>
              {/* Bogies / wheels */}
              <circle cx="20" cy="53" r="4.5" fill="#2c2822" />
              <circle cx="32" cy="53" r="4.5" fill="#2c2822" />
              <circle cx="66" cy="53" r="4.5" fill="#2c2822" />
              <circle cx="78" cy="53" r="4.5" fill="#2c2822" />
            </g>

            {/* Gangway coupler 1 */}
            <rect x="120" y="170" width="8" height="32" rx="1" fill="#5c5549" />

            {/* Coach 1 (middle passenger coach) */}
            <g transform="translate(128, 160)">
              <rect
                x="0"
                y="0"
                width="98"
                height="50"
                rx="6"
                fill="url(#coachCream)"
                stroke="#8d8577"
                strokeWidth="1.2"
              />
              <path d="M0 6 Q0 0 6 0 L92 0 Q98 0 98 6 L98 11 L0 11 Z" fill="#1d63ed" />
              <rect x="0" y="34" width="98" height="10" fill="#1b61c6" />
              <rect x="0" y="44" width="98" height="2.2" fill="#d97706" />
              <g fill="#2b3a4f" opacity="0.88">
                <rect x="10" y="17" width="14" height="11" rx="2" />
                <rect x="30" y="17" width="14" height="11" rx="2" />
                <rect x="50" y="17" width="14" height="11" rx="2" />
                <rect x="70" y="17" width="14" height="11" rx="2" />
              </g>
              <g fill="#fde68a" opacity="0.35">
                <rect x="11" y="18" width="5" height="9" rx="1" />
                <rect x="31" y="18" width="5" height="9" rx="1" />
                <rect x="51" y="18" width="5" height="9" rx="1" />
                <rect x="71" y="18" width="5" height="9" rx="1" />
              </g>
              <circle cx="20" cy="53" r="4.5" fill="#2c2822" />
              <circle cx="32" cy="53" r="4.5" fill="#2c2822" />
              <circle cx="66" cy="53" r="4.5" fill="#2c2822" />
              <circle cx="78" cy="53" r="4.5" fill="#2c2822" />
            </g>

            {/* Gangway coupler 2 */}
            <rect x="226" y="170" width="8" height="32" rx="1" fill="#5c5549" />

            {/* Express Locomotive */}
            <g transform="translate(234, 156)">
              {/* Main streamlined shell */}
              <path
                d="M0 8 Q0 2 6 2 L60 2 Q70 2 76 11 L89 30 Q93 36 93 43 L93 52 Q93 55 88 55 L0 55 Z"
                fill="url(#locoBlue)"
                stroke="#144996"
                strokeWidth="1.3"
              />
              {/* Cream aero stripe along waist */}
              <path
                d="M0 32 L77 32 L89 38 L89 44 L0 44 Z"
                fill="#f6f3ec"
              />
              {/* Signal amber safety nose stripe */}
              <path
                d="M0 44 L91 44 L92.5 48.5 L0 48.5 Z"
                fill="#d97706"
              />
              {/* Cab windshield */}
              <path
                d="M52 10 L66 10 Q71 10 74 15 L81 26 L52 26 Z"
                fill="#1e293b"
              />
              <path d="M56 12 L62 12 L58 24 L53 24 Z" fill="#93c5fd" opacity="0.32" />
              {/* Side louvres */}
              <g fill="#103b7a" opacity="0.65">
                <rect x="12" y="14" width="24" height="2.6" rx="1" />
                <rect x="12" y="19" width="24" height="2.6" rx="1" />
                <rect x="12" y="24" width="24" height="2.6" rx="1" />
              </g>
              {/* Glowing golden headlight lens */}
              <circle cx="87" cy="36" r="4.2" fill="#fef08a" stroke="#d97706" strokeWidth="1" />
              <circle cx="87" cy="36" r="7" fill="#fbbf24" opacity="0.35" />
              {/* Cowcatcher / rail guard */}
              <path d="M84 55 L95 55 L91 61 L83 61 Z" fill="#3a352c" />
              {/* Bogies / wheels */}
              <circle cx="18" cy="57" r="4.8" fill="#2c2822" />
              <circle cx="31" cy="57" r="4.8" fill="#2c2822" />
              <circle cx="62" cy="57" r="4.8" fill="#2c2822" />
              <circle cx="75" cy="57" r="4.8" fill="#2c2822" />
            </g>
          </g>

          {/* Trackside Indian Railways Colour-Light Signal Post */}
          <g transform="translate(402, 118)">
            {/* Base plinth */}
            <rect x="6" y="96" width="16" height="8" rx="1.5" fill="#9e9585" />
            {/* Steel post */}
            <rect x="11.5" y="42" width="5" height="54" fill="#5c5549" />
            {/* Hooded 3-aspect signal housing */}
            <rect
              x="3"
              y="0"
              width="22"
              height="52"
              rx="11"
              fill="#26231e"
              stroke="#5c5549"
              strokeWidth="1.2"
            />
            {/* Top aspect: Yellow (Double Yellow upper) */}
            <circle cx="14" cy="12" r="5" fill="#3f3a31" />
            <circle
              cx="14"
              cy="12"
              r="5"
              fill="#f59e0b"
              className="animate-signal-caution"
            />
            {/* Middle aspect: Green (Clear) */}
            <circle cx="14" cy="26" r="5" fill="#243a2e" />
            <circle
              cx="14"
              cy="26"
              r="5"
              fill="#10b981"
              className="animate-signal-clear"
            />
            {/* Bottom aspect: Yellow (Double Yellow lower) */}
            <circle cx="14" cy="40" r="5" fill="#3f3a31" />
            <circle
              cx="14"
              cy="40"
              r="5"
              fill="#f59e0b"
              className="animate-signal-caution"
            />
          </g>

          {/* Foreground drifting winter fog layers */}
          <g className="animate-hero-fog-front" opacity="0.76">
            <path
              d="M-30 236 Q45 216 120 232 T270 226 T420 234 T510 228 L510 286 L-30 286 Z"
              fill="#f7f4ed"
              opacity="0.62"
            />
            <ellipse cx="140" cy="248" rx="145" ry="18" fill="#ffffff" opacity="0.52" />
            <ellipse cx="360" cy="242" rx="125" ry="16" fill="#fcfaf5" opacity="0.5" />
          </g>
        </svg>

        {/* Minimal recessed caption strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#c5beb0] bg-[#ebe6dc] px-3.5 py-2 font-mono text-[10px] text-[#544d42]">
          <span className="inline-flex items-center gap-1.5 font-semibold tracking-wider">
            <span className="h-2 w-2 rounded-full bg-amber-600 animate-pulse" />
            LIVE FOG TELEMETRY · G&amp;SR SPEED CAP READY
          </span>
          <span className="rounded border border-amber-700/30 bg-amber-100/80 px-2 py-0.5 font-bold text-amber-900">
            30–60 km/h
          </span>
        </div>
      </div>
    </div>
  );
}
