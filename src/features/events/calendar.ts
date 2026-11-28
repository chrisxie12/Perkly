/**
 * "Add to calendar": an .ics file (Apple, Outlook, most phones) and a Google Calendar link.
 * Times are UTC, so every calendar shows them in the reader's own zone. The online meeting link
 * is never put in: it's only for confirmed attendees, close to the start, on the event page.
 */

export type CalendarEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  description: string | null;
  url: string;
  cancelled?: boolean;
};

const THREE_HOURS = 3 * 60 * 60 * 1000;

/** 2026-12-08T18:00:00Z → 20261208T180000Z */
export function icsTime(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

function span(e: CalendarEvent): [number, number] | null {
  const start = Date.parse(e.startsAt);
  if (!Number.isFinite(start)) return null;
  const end = e.endsAt ? Date.parse(e.endsAt) : NaN;
  return [start, Number.isFinite(end) && end > start ? end : start + THREE_HOURS];
}

/** RFC 5545 text: escape backslash, semicolon, comma and newlines. */
export function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold a content line at 75 octets (UTF-8), continuation lines start with a space. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (size + n > limit) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function buildIcs(e: CalendarEvent, stampMs: number): string | null {
  const s = span(e);
  if (!s) return null;
  const description = [e.description?.trim(), e.url].filter(Boolean).join("\n\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Perqly//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}@perqly`,
    `DTSTAMP:${icsTime(stampMs)}`,
    `DTSTART:${icsTime(s[0])}`,
    `DTEND:${icsTime(s[1])}`,
    `SUMMARY:${icsText(e.title)}`,
    ...(e.location ? [`LOCATION:${icsText(e.location)}`] : []),
    `DESCRIPTION:${icsText(description)}`,
    `URL:${e.url}`,
    `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

export function googleCalendarUrl(e: CalendarEvent): string | null {
  const s = span(e);
  if (!s) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${icsTime(s[0])}/${icsTime(s[1])}`,
    details: [e.description?.trim(), e.url].filter(Boolean).join("\n\n").slice(0, 1500),
  });
  if (e.location) params.set("location", e.location);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** A safe file name: "TEST: Staging events check" → "test-staging-events-check.ics". */
export function icsFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "event"}.ics`;
}
