"use client";

import { useMemo, useState } from "react";
import { MapPin } from "lucide-react";
import stationsData from "@/data/stations.json";

interface StationEntry {
  code: string;
  name: string;
  state: string;
  aliases: string[];
}

const STATIONS = stationsData as StationEntry[];

interface StationComboboxProps {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (code: string) => void;
}

export function StationCombobox({
  label,
  value,
  placeholder = "Code or city (e.g. SBC, Bangalore)",
  onChange,
}: StationComboboxProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const selectedStation = useMemo(
    () => STATIONS.find((s) => s.code === value.toUpperCase()),
    [value]
  );

  const matches = useMemo(() => {
    const q = (open ? query : value).trim().toLowerCase();
    if (!q) return STATIONS.slice(0, 8);
    return STATIONS.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.state.toLowerCase().includes(q) ||
        s.aliases.some((a) => a.toLowerCase().includes(q))
    ).slice(0, 8);
  }, [open, query, value]);

  return (
    <div className="relative text-xs font-medium text-[#464037]">
      <label className="block">
        {label}
        <input
          required
          value={open ? query : value}
          placeholder={placeholder}
          onFocus={() => {
            setQuery(value);
            setOpen(true);
          }}
          onBlur={() => {
            setTimeout(() => setOpen(false), 140);
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setQuery(raw);
            // Allow direct custom 2-5 letter station code entry immediately
            const clean = raw.trim().toUpperCase();
            if (/^[A-Z]{2,5}$/.test(clean)) {
              onChange(clean);
            }
          }}
          className="tactile-recessed mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs uppercase text-[#1f1d1a] placeholder:font-sans placeholder:normal-case placeholder:text-[#968e80] focus:border-[#1b61c6] focus:outline-none"
        />
      </label>
      {selectedStation && !open && (
        <div className="mt-0.5 truncate text-[10px] font-normal text-[#6b6356]">
          {selectedStation.name}
        </div>
      )}

      {open && matches.length > 0 && (
        <ul className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-lg border border-[#9d9687] bg-[#fbf9f4] py-1 shadow-lg">
          {matches.map((station) => (
            <li key={station.code}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(station.code);
                  setQuery(station.code);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-[#eae4d8]"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <MapPin className="h-3 w-3 shrink-0 text-[#1b61c6]" />
                  <span className="truncate font-sans text-xs text-[#23201b]">
                    {station.name}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[11px] font-bold text-[#1b61c6]">
                  {station.code}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
