import Link from "next/link";
import { Clock, MapPin, Monitor } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatCedis } from "@/features/campus/schemas";
import { cn } from "@/lib/utils";
import { typeLabel } from "../model";
import { MY_STATUS, availabilityLabel, dateStamp, timeRange } from "../discovery";
import type { EventCard as EventCardData } from "../student";
import { CountdownLabel } from "./event-countdown";
import { EventPoster } from "./event-poster";
import { EventStatusBadge } from "./event-status-badge";

export function placeLabel(e: EventCardData["event"]): string {
  if (e.format === "online") return "Online";
  const venue = e.venue ?? "Venue to be confirmed";
  return e.format === "hybrid" ? `${venue} + online` : venue;
}

export function priceLabel(e: EventCardData["event"]): string {
  return !e.ticketed || !e.student_price ? "Free" : formatCedis(e.student_price);
}

/**
 * One event in the list and in My events. The whole card is one link. On phones it's a row with
 * a small portrait poster; from 640px up it stands as a card with the poster on top.
 */
export function EventCard({ card, posterUrl }: { card: EventCardData; posterUrl?: string | null }) {
  const e = card.event;
  const mine = e.my_registration?.status;
  const d = dateStamp(e.starts_at, e.timezone);
  const available = availabilityLabel(e);
  const myLabel = mine ? MY_STATUS[mine] : null;
  const statusChip =
    e.lifecycle === "cancelled" ? (
      <EventStatusBadge status="cancelled" />
    ) : myLabel ? (
      <Badge variant={mine === "confirmed" || mine === "attended" ? "success" : mine === "rejected" ? "danger" : "blue"}>{myLabel}</Badge>
    ) : e.status === "full" || e.status === "registration_closed" ? (
      <EventStatusBadge status={e.status} />
    ) : null;

  return (
    <Link
      href={`/student/campus/events/${card.post_id}`}
      className={cn(
        "group grid h-full grid-cols-[6.5rem_minmax(0,1fr)] gap-3 rounded-3xl bg-white p-2.5 ring-1 ring-ink-200 transition-[box-shadow,transform] duration-200",
        "hover:shadow-lift focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:grid-cols-1 sm:gap-0 sm:overflow-hidden sm:p-0",
        "motion-safe:hover:-translate-y-0.5",
      )}
    >
      <EventPoster
        url={posterUrl}
        title={card.title}
        label={e.category?.name ?? typeLabel(e.event_type)}
        categorySlug={e.category?.slug}
        startsAt={e.starts_at}
        timezone={e.timezone}
        size="list"
        className="self-start sm:self-auto"
      />
      <div className="flex min-w-0 flex-col py-0.5 sm:p-4">
        <p className="flex flex-wrap items-center gap-x-2 text-[0.8125rem] font-semibold text-blue-700">
          {e.category && <span>{e.category.name}</span>}
          {/* Cancelled events say so in the chip below, not twice. */}
          {e.lifecycle !== "cancelled" && (
            <>
              {e.category && (
                <span aria-hidden className="text-ink-400">
                  ·
                </span>
              )}
              <CountdownLabel
                event={{ startsAt: e.starts_at, endsAt: e.ends_at, timezone: e.timezone, lifecycle: e.lifecycle }}
                className="text-[0.8125rem]"
              />
            </>
          )}
        </p>
        <h3 className="mt-0.5 line-clamp-2 font-display text-[1.0625rem] leading-snug font-bold text-ink-900 sm:text-lg">{card.title}</h3>
        <p className="truncate text-sm text-ink-600">{card.organisation}</p>
        <ul className="mt-2 space-y-1 text-sm text-ink-700">
          <li className="flex items-center gap-1.5">
            <Clock className="size-4 shrink-0 text-ink-500" aria-hidden />
            <span className="truncate">
              {d.weekday} {d.day} {d.month}, {timeRange(e.starts_at, e.ends_at, e.timezone)}
            </span>
          </li>
          <li className="flex items-center gap-1.5">
            {e.format === "online" ? (
              <Monitor className="size-4 shrink-0 text-ink-500" aria-hidden />
            ) : (
              <MapPin className="size-4 shrink-0 text-ink-500" aria-hidden />
            )}
            <span className="truncate">{placeLabel(e)}</span>
          </li>
        </ul>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <span className="font-display font-extrabold text-ink-900">{priceLabel(e)}</span>
          {statusChip ?? (available && <span className="text-sm font-medium text-ink-600">{available}</span>)}
        </div>
      </div>
    </Link>
  );
}
