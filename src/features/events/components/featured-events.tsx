import Link from "next/link";
import { ArrowUpRight, CalendarDays, MapPin, Monitor, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { typeLabel } from "../model";
import { formatInZone } from "../time";
import type { EventCard as EventCardData } from "../student";
import { placeLabel, priceLabel } from "./event-card";
import { CountdownLabel } from "./event-countdown";
import { EventPoster } from "./event-poster";

/** One featured event: the poster beside the details, on a dark stage made from the poster itself. */
function FeaturedCard({
  card,
  posterUrl,
  first,
  single,
}: {
  card: EventCardData;
  posterUrl?: string | null;
  first: boolean;
  single: boolean;
}) {
  const e = card.event;
  return (
    <Link
      href={`/student/campus/events/${card.post_id}`}
      className={cn(
        "theme-fixed group relative isolate grid shrink-0 snap-start overflow-hidden rounded-[2rem] bg-[#1c0b3d] text-white",
        "focus-visible:ring-4 focus-visible:ring-orange-500 focus-visible:outline-none md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] md:gap-8 md:p-5",
        single ? "w-full" : "w-[88%] sm:w-[80%] lg:w-[44rem]",
      )}
    >
      {/* The stage: the poster blurred, or the brand glow when there isn't one. */}
      {posterUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
        <img src={posterUrl} alt="" aria-hidden className="absolute inset-0 -z-10 size-full scale-125 object-cover opacity-60 blur-3xl" />
      ) : (
        <span
          aria-hidden
          className="absolute inset-0 -z-10"
          style={{ background: "radial-gradient(80% 90% at 90% 10%, rgb(255 107 53 / 0.3), transparent 60%)" }}
        />
      )}
      <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-[#12062b] via-[#12062b]/70 to-transparent" />

      <EventPoster
        url={posterUrl}
        title={card.title}
        label={e.category?.name ?? typeLabel(e.event_type)}
        categorySlug={e.category?.slug}
        startsAt={e.starts_at}
        timezone={e.timezone}
        size="featured"
        eager={first}
        className="rounded-b-none md:rounded-3xl"
      />
      <div className="flex min-w-0 flex-col p-5 md:px-0 md:py-2">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#ff6b35] px-2.5 py-0.5 text-[#1f2937]">
            <Sparkles className="size-3.5" aria-hidden /> Featured
          </span>
          {e.category && <span className="text-white/80">{e.category.name}</span>}
        </p>
        <h3 className="mt-3 line-clamp-3 font-display text-2xl leading-tight font-extrabold tracking-tight text-balance sm:text-3xl lg:text-4xl">
          {card.title}
        </h3>
        {e.summary && <p className="mt-2 line-clamp-2 text-white/80">{e.summary}</p>}
        <ul className="mt-4 space-y-1.5 text-[0.9375rem] text-white/90">
          <li className="flex items-start gap-2">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-white/60" aria-hidden /> {formatInZone(e.starts_at, e.timezone)}
          </li>
          <li className="flex items-start gap-2">
            {e.format === "online" ? (
              <Monitor className="mt-0.5 size-4 shrink-0 text-white/60" aria-hidden />
            ) : (
              <MapPin className="mt-0.5 size-4 shrink-0 text-white/60" aria-hidden />
            )}
            {placeLabel(e)}
          </li>
        </ul>
        <p className="mt-1.5 text-sm text-white/70">
          By {card.organisation} · {priceLabel(e)}
        </p>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
          <CountdownLabel
            event={{ startsAt: e.starts_at, endsAt: e.ends_at, timezone: e.timezone, lifecycle: e.lifecycle }}
            className="rounded-full bg-white/10 px-3 py-1 text-sm text-white ring-1 ring-white/20"
          />
          <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-[#5b21b6] transition-colors group-hover:bg-[#f3edff]">
            View event <ArrowUpRight className="size-4" aria-hidden />
          </span>
        </div>
      </div>
    </Link>
  );
}

/** The featured row: one big card, or a row you swipe when there are several. Nothing when none. */
export function FeaturedEvents({ cards, posters }: { cards: EventCardData[]; posters?: Map<string, string> }) {
  if (cards.length === 0) return null;
  const single = cards.length === 1;
  return (
    <section aria-labelledby="featured" className="mb-8">
      <h2 id="featured" className="mb-3 font-display text-xl font-bold">
        Featured
      </h2>
      <div
        className={cn(
          "flex gap-4",
          !single &&
            "-mx-4 snap-x snap-mandatory scroll-px-4 [scrollbar-width:thin] overflow-x-auto px-4 pb-2 sm:-mx-5 sm:scroll-px-5 sm:px-5",
        )}
      >
        {cards.map((c, i) => (
          <FeaturedCard
            key={c.post_id}
            card={c}
            posterUrl={c.event.poster_path ? posters?.get(c.event.poster_path) : null}
            first={i === 0}
            single={single}
          />
        ))}
      </div>
    </section>
  );
}
