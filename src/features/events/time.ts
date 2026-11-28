/**
 * Event times: the form takes a local date and time in the event's timezone ("2026-12-10T18:00"
 * in Africa/Accra), the database stores UTC. No library: Intl gives each zone's offset.
 */

/** Timezones offered in the event form. Ghana first; the database accepts any real zone. */
export const TIMEZONES = [
  { value: "Africa/Accra", label: "Ghana (GMT)" },
  { value: "Africa/Lagos", label: "Nigeria (WAT, GMT+1)" },
  { value: "Africa/Abidjan", label: "Côte d'Ivoire (GMT)" },
  { value: "Africa/Nairobi", label: "Kenya (EAT, GMT+3)" },
  { value: "Africa/Johannesburg", label: "South Africa (SAST, GMT+2)" },
  { value: "Europe/London", label: "United Kingdom" },
  { value: "Europe/Berlin", label: "Germany" },
  { value: "America/New_York", label: "US Eastern" },
  { value: "UTC", label: "UTC" },
] as const;

export function isTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Minutes the zone is ahead of UTC at a given instant (Accra 0, Lagos 60, New York −300/−240). */
export function offsetMinutes(utcMs: number, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(utcMs);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** "2026-12-10T18:00" in a timezone → ISO UTC string. Null when empty or invalid. */
export function zonedToUtc(local: string | null | undefined, timezone: string): string | null {
  const m = (local ?? "").trim().match(LOCAL);
  if (!m || !isTimezone(timezone)) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  if (Number.isNaN(guess)) return null;
  // Two passes handle a zone whose offset differs either side of the moment (daylight saving).
  let utc = guess - offsetMinutes(guess, timezone) * 60000;
  utc = guess - offsetMinutes(utc, timezone) * 60000;
  return new Date(utc).toISOString();
}

/** ISO UTC → "2026-12-10T18:00" in a timezone, for a datetime-local input. Empty when missing. */
export function utcToZonedInput(iso: string | null | undefined, timezone: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const local = new Date(ms + offsetMinutes(ms, isTimezone(timezone) ? timezone : "UTC") * 60000);
  return local.toISOString().slice(0, 16);
}

/** "Wed 10 Dec 2026, 18:00" in the event's timezone, with the zone named when it isn't Ghana's. */
export function formatInZone(iso: string | null | undefined, timezone: string, withYear = false): string {
  if (!iso) return "";
  const tz = isTimezone(timezone) ? timezone : "Africa/Accra";
  const text = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(Date.parse(iso));
  return tz === "Africa/Accra" ? text : `${text} (${tz.replace(/_/g, " ")})`;
}
