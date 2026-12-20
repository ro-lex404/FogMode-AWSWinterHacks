"use client";

import { ArrowRight, Bot, Cpu, Layers, ShieldCheck, X } from "lucide-react";

interface ArchitectureModalProps {
  open: boolean;
  onClose: () => void;
}

const FLOW_NODES = [
  "AWS Amplify (Static Export)",
  "API Gateway (HTTP API)",
  "Lambda (Python 3.13)",
  "DynamoDB + FogModeCache (TTL)",
  "EventBridge (disabled) / SNS",
  "Open-Meteo (keyless live junction visibility, fail-silent)",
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
        className="tactile-panel w-full max-w-2xl overflow-hidden rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-5 py-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#1b61c6]" />
            <h3 className="text-sm font-semibold text-[#23201b]">
              Fog Mode · AWS Serverless Architecture &amp; Rescue Agent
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
              Serverless Request &amp; Event Flow (Free Tier)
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

          {/* Hybrid Rescue Agent Chain */}
          <div className="tactile-subframe space-y-1.5 rounded-lg p-3.5">
            <div className="flex items-center gap-1.5 font-semibold text-[#1f1d1a]">
              <Bot className="h-4 w-4 text-[#1b61c6]" />
              Hybrid Rescue Agent (Grounded Tools + Synthesizer Chain)
            </div>
            <p className="leading-relaxed text-[#544d42]">
              Runs 4 deterministic Python tools first (connections, distance-based indicative
              fares, Haversine boarding hubs, FAQ retrieval), strips PII, then synthesizes via:{" "}
              <strong>Bedrock Nova Micro</strong>{" "}
              <span className="text-[#756d5f]">(gated behind account verification)</span> →{" "}
              <strong>Gemini 3.5 Flash-Lite</strong>{" "}
              <span className="text-[#756d5f]">(external API)</span> →{" "}
              <strong>Deterministic Fallback</strong>.
            </p>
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
                <code className="font-mono">45m</code>, to guard against blind fog ETAs.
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
                Quota Protections
              </div>
              <p className="leading-relaxed text-[#544d42]">
                <code className="font-mono">24h</code> <code className="font-mono">/between</code>{" "}
                cache, <code className="font-mono">15m</code> <code className="font-mono">/stations/live</code>{" "}
                cache, zero <code className="font-mono">/fare</code> calls, and{" "}
                <code className="font-mono">LIVE_POLLING_ENABLED=false</code> guard.
              </p>
            </div>
          </div>

          <p className="border-t border-[#d4cec2] pt-2.5 text-center font-mono text-[10px] text-[#756d5f]">
            India map outline: DataMeet (CC BY 4.0, Survey of India boundaries)
          </p>
        </div>
      </div>
    </div>
  );
}
