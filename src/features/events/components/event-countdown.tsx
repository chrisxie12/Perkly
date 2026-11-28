"use client";

import { countdown, type CountdownInput } from "@/lib/events/countdown";
import { useNow } from "@/lib/events/use-now";
import { cn } from "@/lib/utils";

const UNIT_LABEL = { days: "days", hours: "hours", minutes: "minutes", seconds: "seconds" } as const;

/**
 * The big countdown on the event page. Worked out on the phone from the event's real start; until
 * the clock is known (server render, hydration) it shows nothing extra, so there's no flash of a
 * wrong number. Screen readers get the short label, not every tick.
 */
export function EventCountdown({ event, className }: { event: CountdownInput; className?: string }) {
  const now = useNow();
  if (now === null) return null;
  const c = countdown(event, now);
  if (c.state === "invalid") return null;
  if (c.state !== "upcoming" || !c.parts) {
    const tone =
      c.state === "live" ? "bg-green-50 text-success" : c.state === "cancelled" ? "bg-red-50 text-red-700" : "bg-ink-100 text-ink-700";
    return (
      <p className={cn("inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold", tone, className)} role="status">
        {c.state === "live" && <span className="size-2 animate-pulse rounded-full bg-success motion-reduce:animate-none" aria-hidden />}
        {c.label}
      </p>
    );
  }
  return (
    <div className={className}>
      <p className="sr-only" role="status">
        {c.label}
      </p>
      <ol className="flex gap-2" aria-hidden>
        {c.units.map((u) => (
          <li key={u} className="min-w-[4.25rem] rounded-2xl bg-white/90 px-3 py-2 text-center ring-1 ring-ink-200">
            <span className="block font-display text-3xl leading-none font-extrabold text-ink-900 tabular-nums">
              {String(c.parts![u]).padStart(u === "days" ? 1 : 2, "0")}
            </span>
            <span className="mt-1 block text-xs font-semibold text-ink-600">{UNIT_LABEL[u]}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** "Starts in 7 days", "Happening now"… for cards. Blank until the clock is known. */
export function CountdownLabel({ event, className }: { event: CountdownInput; className?: string }) {
  const now = useNow();
  if (now === null) return null;
  const c = countdown(event, now);
  if (!c.label) return null;
  return <span className={cn("text-sm font-semibold", c.state === "live" ? "text-success" : "text-blue-700", className)}>{c.label}</span>;
}
