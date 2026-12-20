"use client";

import { FormEvent, useEffect, useState } from "react";
import { Bot, MessageSquare, Send, X } from "lucide-react";
import { assistAgent } from "@/lib/api";
import type { AgentBrief, EvaluationResult, TripRecord } from "@/lib/types";
import { formatSynthesizerLabel } from "./RescueAgentCard";

interface SupportAgentDrawerProps {
  activeTrip: TripRecord | null;
  activeEvaluation: EvaluationResult | null;
}

interface ChatItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  synthesizer?: string;
}

const NO_TRIP_CHIPS = [
  "How does Fog Mode work?",
  "How is my transfer buffer calculated?",
  "Why does signal staleness add minutes?",
  "How do I paste an IRCTC SMS?",
  "How accurate are the fare estimates?",
];

const ACTIVE_TRIP_CHIPS = [
  "What's my cheapest next train?",
  "Where's the nearest alternate station?",
  "Explain my current spare time",
  "Why did signal staleness add minutes?",
  "How accurate are these fares?",
];

export function SupportAgentDrawer({
  activeTrip,
  activeEvaluation,
}: SupportAgentDrawerProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatItem[]>([]);

  const activeTripId = activeTrip?.trip_id ?? null;

  // Clear stale chat answers whenever the user switches to a different trip
  useEffect(() => {
    setMessages([]);
  }, [activeTripId]);

  const starterChips = activeTrip ? ACTIVE_TRIP_CHIPS : NO_TRIP_CHIPS;
  const activeStatus =
    activeEvaluation?.risk_state ?? activeTrip?.current_state ?? "ACTIVE";

  const ask = async (question: string) => {
    const cleaned = question.trim();
    if (!cleaned || loading) return;

    const userItem: ChatItem = {
      id: `u-${Date.now()}`,
      role: "user",
      text: cleaned,
    };
    setMessages((prev) => [...prev, userItem]);
    setInput("");
    setLoading(true);

    try {
      const payload = activeTrip
        ? {
            trip_id: activeTrip.trip_id,
            junction_code: activeTrip.junction_code,
            destination_code: activeTrip.destination_code,
            earliest_iso: activeEvaluation?.earliest_reachable_departure,
            question: cleaned,
            include_live_lookup: false,
            telemetry_mode: activeTrip.telemetry_mode,
          }
        : {
            question: cleaned,
            include_live_lookup: false,
          };

      const resp: AgentBrief = await assistAgent(payload);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: resp.summary,
          synthesizer: resp.synthesizer,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: "Could not reach the support assistant right now. Please check your connection and try again.",
          synthesizer: "DETERMINISTIC_FALLBACK",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(input);
  };

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2">
      {open && (
        <div
          className="tactile-panel flex w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-xl"
          role="dialog"
          aria-label="Ask Fog Mode Support Drawer"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#b9b1a2] bg-gradient-to-b from-[#f4f1ea] to-[#e5e0d6] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-[#1b61c6]" />
              <span className="text-sm font-semibold text-[#23201b]">
                Ask Fog Mode
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="tactile-btn inline-flex h-6 w-6 items-center justify-center rounded"
              aria-label="Close support drawer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Slim Context Indicator Bar */}
          <div className="border-b border-[#d4cec2] bg-[#eae5db] px-4 py-1.5 font-mono text-[10px] font-semibold text-[#4b453b]">
            {activeTrip ? (
              <span>
                Active Trip: {activeTrip.junction_code} →{" "}
                {activeTrip.destination_code} · {activeStatus}
              </span>
            ) : (
              <span>General Help · No trip selected</span>
            )}
          </div>

          {/* Messages / Starters */}
          <div className="max-h-80 space-y-3 overflow-y-auto bg-[#f6f3ec] p-3.5">
            {messages.length === 0 ? (
              <div className="space-y-2">
                <p className="text-xs text-[#5c5549]">
                  {activeTrip
                    ? "Ask about your active connection, backups, or how Fog Mode works:"
                    : "Ask how Fog Mode works, or start a trip to check live backup options:"}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {starterChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => void ask(chip)}
                      className="tactile-btn rounded-md px-2.5 py-1.5 text-left text-[11px] font-medium"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-lg border border-[#144996] bg-[#1b61c6] px-3 py-2 text-xs text-white">
                        {msg.text}
                      </div>
                    </div>
                  );
                }
                const badge = formatSynthesizerLabel(
                  msg.synthesizer ?? "DETERMINISTIC_FALLBACK"
                );
                return (
                  <div key={msg.id} className="space-y-1">
                    <div className="tactile-recessed rounded-lg px-3 py-2 text-xs leading-relaxed text-[#25221d]">
                      {msg.text}
                    </div>
                    <span
                      className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${badge.className}`}
                    >
                      {badge.label.replace(/^AI Brief · |^Smart Brief · /, "")}
                    </span>
                  </div>
                );
              })
            )}
            {loading && (
              <p className="font-mono text-[11px] text-[#6b6356]">
                Checking grounded tools...
              </p>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-[#c5beb0] bg-[#ece8df] p-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                activeTrip
                  ? "Ask about delays, fares, buffers..."
                  : "Ask how Fog Mode works..."
              }
              className="tactile-recessed flex-1 rounded-md px-2.5 py-1.5 text-xs text-[#1f1d1a] placeholder:text-[#968e80] focus:border-[#1b61c6] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="tactile-btn-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md disabled:opacity-50"
              aria-label="Send question"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="tactile-btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold shadow-lg"
      >
        <MessageSquare className="h-4 w-4" />
        Ask Fog Mode
      </button>
    </div>
  );
}
