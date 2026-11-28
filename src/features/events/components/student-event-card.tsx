import Link from "next/link";
import { CalendarDays, MapPin, Monitor, Users } from "lucide-react";
import { formatCedis } from "@/features/campus/schemas";
import { STATUS_LABEL } from "../model";
import { spacesLabel, type EventCard } from "../student";
import { formatInZone } from "../time";
import { CountdownLabel } from "./event-countdown";

const MINE: Record<string, string> = {
  confirmed: "You're going",
  attended: "You attended",
  pending: "Waiting for approval",
  waitlisted: "On the waitlist",
  cancelled: "You cancelled",
  rejected: "Declined",
  no_show: "Missed",
};

/** One event in discovery or My Events. Times are the event's own; the countdown runs on the phone. */
export function StudentEventCard({ card }: { card: EventCard }) {
  const e = card.event;
  const place = e.format === "online" ? "Online" : (e.venue ?? "Venue to be confirmed") + (e.format === "hybrid" ? " and online" : "");
  const mine = e.my_registration?.status;
  const price = !e.ticketed || !e.student_price ? "Free" : formatCedis(e.student_price);
  const flag =
    e.lifecycle === "cancelled"
      ? { text: "Cancelled", tone: "bg-red-50 text-red-700" }
      : mine && MINE[mine]
        ? { text: MINE[mine], tone: mine === "confirmed" || mine === "attended" ? "bg-green-50 text-success" : "bg-blue-50 text-blue-700" }
        : e.status === "full" || e.status === "registration_closed"
          ? { text: STATUS_LABEL[e.status] ?? e.status, tone: "bg-orange-100 text-orange-800" }
          : null;
  return (
    <Link
      href={`/student/campus/events/${card.post_id}`}
      className="block rounded-2xl bg-white p-4 ring-1 ring-ink-200 transition-colors hover:bg-ink-50 focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <CountdownLabel event={{ startsAt: e.starts_at, endsAt: e.ends_at, timezone: e.timezone, lifecycle: e.lifecycle }} />
          <p className="mt-0.5 font-display text-lg leading-snug font-bold text-ink-900">{card.title}</p>
          <p className="text-sm text-ink-600">
            {card.organisation}
            {e.category ? ` · ${e.category.name}` : ""}
          </p>
        </div>
        {flag && (
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${flag.tone}`}>{flag.text}</span>
        )}
      </div>
      <div className="mt-2 flex flex-col gap-1 text-sm text-ink-700">
        <span className="inline-flex items-start gap-1.5">
          <CalendarDays className="mt-0.5 size-4 shrink-0 text-ink-500" aria-hidden /> {formatInZone(e.starts_at, e.timezone)}
        </span>
        <span className="inline-flex items-start gap-1.5">
          {e.format === "online" ? (
            <Monitor className="mt-0.5 size-4 shrink-0 text-ink-500" aria-hidden />
          ) : (
            <MapPin className="mt-0.5 size-4 shrink-0 text-ink-500" aria-hidden />
          )}
          {place}
        </span>
        <span className="inline-flex items-start gap-1.5">
          <Users className="mt-0.5 size-4 shrink-0 text-ink-500" aria-hidden /> {price} · {spacesLabel(e)}
        </span>
      </div>
    </Link>
  );
}
