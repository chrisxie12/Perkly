import type { EventCard, StudentEvent } from "./student";
import { utcToZonedInput, zonedToUtc } from "./time";

// The events list: date chips, the featured row and what each card says about places.
// Pure functions so they can be tested with any clock.

export const WHEN_OPTIONS = [
  { value: undefined, label: "Any time" },
  { value: "today", label: "Today" },
  { value: "weekend", label: "This weekend" },
  { value: "week", label: "Next 7 days" },
  { value: "month", label: "Next 31 days" },
] as const;
export type When = Exclude<(typeof WHEN_OPTIONS)[number]["value"], undefined>;
export const isWhen = (v: unknown): v is When => WHEN_OPTIONS.some((o) => o.value !== undefined && o.value === v);

export const WHERE_OPTIONS = [
  { value: undefined, label: "Anywhere" },
  { value: "physical", label: "In person" },
  { value: "online", label: "Online" },
  { value: "hybrid", label: "Hybrid" },
] as const;

export const PRICE_OPTIONS = [
  { value: undefined, label: "Any price" },
  { value: "free", label: "Free" },
  { value: "paid", label: "Pay at the door" },
] as const;

const DAY = 86_400_000;
/** The listing's dates are in Ghana time, the schools' own zone. */
export const LIST_TIMEZONE = "Africa/Accra";

/** The calendar date ("2026-12-08") of a moment in a timezone. */
function localDate(ms: number, tz: string): string {
  return utcToZonedInput(new Date(ms).toISOString(), tz).slice(0, 10);
}

/** A calendar date moved by whole days ("2026-12-31" + 1 → "2027-01-01"). */
function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** Midnight at the start of a calendar date in a timezone, as ISO UTC. */
const midnight = (date: string, tz: string) => zonedToUtc(`${date}T00:00`, tz)!;

/**
 * The start and end a date chip asks the database for. Events that have already ended are never
 * listed (the database checks), so "today" can start at midnight and still only show what's left.
 */
export function dateRange(when: When | undefined, now: number, tz = LIST_TIMEZONE): { from?: string; to?: string } {
  if (!when) return {};
  if (when === "week") return { to: new Date(now + 7 * DAY).toISOString() };
  if (when === "month") return { to: new Date(now + 31 * DAY).toISOString() };
  const today = localDate(now, tz);
  if (when === "today") return { from: midnight(today, tz), to: midnight(addDays(today, 1), tz) };
  // Weekend: Saturday 00:00 to Monday 00:00. On a Saturday or Sunday, the weekend under way.
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday
  const saturday = addDays(today, weekday === 0 ? -1 : 6 - weekday);
  return { from: midnight(saturday, tz), to: midnight(addDays(saturday, 2), tz) };
}

/**
 * Featured events for the row at the top: ones the database returned with the featured flag,
 * minus cancelled and finished ones, soonest first, at most `max`.
 */
export function selectFeatured(cards: EventCard[], max = 5): EventCard[] {
  return cards
    .filter((c) => c.event.featured && c.event.lifecycle === "published" && !c.event.over && c.event.phase !== "ended")
    .slice(0, max);
}

/** The ordinary list without the events already shown as featured. */
export function withoutFeatured(cards: EventCard[], featured: EventCard[]): EventCard[] {
  if (featured.length === 0) return cards;
  const shown = new Set(featured.map((f) => f.post_id));
  return cards.filter((c) => !shown.has(c.post_id));
}

/** Places on a card, kept short: "Full", "3 places left", "40 going". Null when there's nothing useful to say. */
export function availabilityLabel(e: StudentEvent): string | null {
  if (e.lifecycle === "cancelled" || e.over) return null;
  if (e.capacity !== null && e.spaces_left !== null) {
    if (e.spaces_left <= 0) return e.waitlist_enabled ? "Full · waitlist open" : "Full";
    if (e.spaces_left <= 10) return `${e.spaces_left} place${e.spaces_left === 1 ? "" : "s"} left`;
  }
  return e.going > 0 ? `${e.going} going` : null;
}

/** What the student's own registration says, for the card's chip. */
export const MY_STATUS: Record<string, string> = {
  confirmed: "You're going",
  attended: "You went",
  pending: "Awaiting approval",
  waitlisted: "On the waitlist",
  cancelled: "You cancelled",
  rejected: "Declined",
  no_show: "Missed",
};

/** "8" and "Dec" for the date stamp, in the event's own timezone. */
export function dateStamp(iso: string, timezone: string): { day: string; month: string; weekday: string } {
  const ms = Date.parse(iso);
  const tz = (() => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
      return timezone;
    } catch {
      return LIST_TIMEZONE;
    }
  })();
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...o }).format(ms);
  return { day: part({ day: "numeric" }), month: part({ month: "short" }), weekday: part({ weekday: "short" }) };
}

/** "18:00" or "18:00–20:00" in the event's zone. */
export function timeRange(startsAt: string, endsAt: string | null, timezone: string): string {
  const f = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(iso));
  if (!endsAt) return f(startsAt);
  const sameDay = dateStamp(startsAt, timezone).day === dateStamp(endsAt, timezone).day && Date.parse(endsAt) - Date.parse(startsAt) < DAY;
  return sameDay ? `${f(startsAt)}–${f(endsAt)}` : f(startsAt);
}
