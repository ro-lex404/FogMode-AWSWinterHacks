/** Client-side IRCTC booking SMS parser (zero network calls). */

export interface ParsedSmsResult {
  leg1Train?: string;
  leg2Train?: string;
  junctionCode?: string;
  destinationCode?: string;
  leg1ArrivalTime?: string; // "HH:MM" IST
  leg2DepartureTime?: string; // "HH:MM" IST
  summary: string;
}

export const SAMPLE_IRCTC_SMS =
  "IRCTC: PNR 4521890342, Trn: 26652 (ERS-SBC), DOJ: 17-12-26, Arr: 23:00. Onward Trn: 16022 (SBC-MAS), Dep: 23:50.";

export function parseIrctcSms(raw: string): ParsedSmsResult {
  const text = raw.trim();
  const trains = Array.from(text.matchAll(/\b(\d{5})\b/g)).map((m) => m[1]);
  const leg1Train = trains[0];
  const leg2Train = trains[1];

  // Match station pairs like ERS-SBC, SBC-MAS, NDLS to CNB
  const pairMatches = Array.from(
    text.matchAll(/\b([A-Z]{2,5})\s*(?:-|to|→)\s*([A-Z]{2,5})\b/gi)
  ).filter((m) => !/^(PNR|DOJ|TRN|DEP|ARR|IST|SMS)$/i.test(m[1]));

  let junctionCode: string | undefined;
  let destinationCode: string | undefined;
  if (pairMatches.length >= 2) {
    junctionCode = pairMatches[0][2].toUpperCase();
    destinationCode = pairMatches[1][2].toUpperCase();
  } else if (pairMatches.length === 1) {
    junctionCode = pairMatches[0][1].toUpperCase();
    destinationCode = pairMatches[0][2].toUpperCase();
  }

  const arrMatch = text.match(/\b(?:Arr|Arrival)[:\s-]*(\d{2}:\d{2})\b/i);
  const depMatch = text.match(/\b(?:Dep|Departure)[:\s-]*(\d{2}:\d{2})\b/i);
  const allTimes = Array.from(text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)).map(
    (m) => `${m[1].padStart(2, "0")}:${m[2]}`
  );

  const leg1ArrivalTime = arrMatch?.[1] ?? allTimes[0];
  const leg2DepartureTime = depMatch?.[1] ?? (allTimes.length > 1 ? allTimes[1] : undefined);

  const found: string[] = [];
  if (leg1Train) found.push(`Train 1: ${leg1Train}`);
  if (leg2Train) found.push(`Train 2: ${leg2Train}`);
  if (junctionCode) found.push(`Junction: ${junctionCode}`);
  if (destinationCode) found.push(`Dest: ${destinationCode}`);
  if (leg1ArrivalTime) found.push(`Arr: ${leg1ArrivalTime}`);
  if (leg2DepartureTime) found.push(`Dep: ${leg2DepartureTime}`);

  return {
    leg1Train,
    leg2Train,
    junctionCode,
    destinationCode,
    leg1ArrivalTime,
    leg2DepartureTime,
    summary:
      found.length > 0
        ? `Extracted ${found.join(" · ")}`
        : "No train numbers or station codes detected — enter them below.",
  };
}
