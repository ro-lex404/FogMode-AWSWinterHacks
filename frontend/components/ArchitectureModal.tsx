"use client";

import { ArrowRight, Cpu, Layers, ShieldCheck, X } from "lucide-react";

interface ArchitectureModalProps {
  open: boolean;
  onClose: () => void;
}

const FLOW_NODES = [
  "AWS Amplify (Next.js)",
  "API Gateway (HTTP API)",
  "Lambda (Python 3.12)",
  "DynamoDB / EventBridge 5m / SNS",
];

export function ArchitectureModal({ open, onClose }: ArchitectureModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AWS Serverless Architecture"
      onClick={onClose}
    >
      <div
        className="tactile-panel w-full max-w-xl overflow-hidden rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#1b61c6]" />
            <h3 className="text-sm font-semibold text-[#23201b]">
              Fog Mode · AWS Serverless Architecture
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tactile-btn inline-flex h-7 w-7 items-center justify-center rounded-md"
            aria-label="Close architecture modal"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs text-[#3c372f]">
          {/* Serverless Flow */}
          <div>
            <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#645d50]">
              Serverless Request &amp; Event Flow (100% Free Tier)
            </div>
            <div className="tactile-recessed flex flex-wrap items-center gap-1.5 rounded-lg p-3 font-mono text-[11px] font-semibold text-[#1f1d1a]">
              {FLOW_NODES.map((node, idx) => (
                <span key={node} className="inline-flex items-center gap-1.5">
                  <span className="rounded border border-[#c4bdb0] bg-[#ece7dd] px-2 py-1">
                    {node}
                  </span>
                  {idx < FLOW_NODES.length - 1 && (
                    <ArrowRight className="h-3.5 w-3.5 text-[#1b61c6]" />
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* Core Engineering Guardrails */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="tactile-subframe space-y-1 rounded-lg p-3">
              <div className="flex items-center gap-1.5 font-semibold text-[#1f1d1a]">
                <Cpu className="h-3.5 w-3.5 text-[#1b61c6]" />
                Staleness Penalty
              </div>
              <p className="leading-relaxed text-[#544d42]">
                Ping age <code className="font-mono">&gt;15m</code> adds{" "}
                <code className="font-mono">(age − 15) × 0.75</code>, capped at{" "}
                <code className="font-mono">45m</code>, to protect against blind fog ETAs.
              </p>
            </div>

            <div className="tactile-subframe space-y-1 rounded-lg p-3">
              <div className="flex items-center gap-1.5 font-semibold text-[#1f1d1a]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#157347]" />
                5-Min Hysteresis
              </div>
              <p className="leading-relaxed text-[#544d42]">
                Amazon SNS fires on worsening transitions or recovery once spare time
                clears <code className="font-mono">≥ +25m</code>—preventing alert spam.
              </p>
            </div>

            <div className="tactile-subframe space-y-1 rounded-lg p-3">
              <div className="flex items-center gap-1.5 font-semibold text-[#1f1d1a]">
                <Layers className="h-3.5 w-3.5 text-[#b45309]" />
                Quota Protection
              </div>
              <p className="leading-relaxed text-[#544d42]">
                RailRadar live station departures use a{" "}
                <code className="font-mono">15m</code> in-memory TTL cache per warm
                container, on-demand only—never called in EventBridge 5m polls or Replay.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
