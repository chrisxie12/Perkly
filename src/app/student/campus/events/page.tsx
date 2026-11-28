import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CalendarDays, ChevronLeft, RotateCw, ScanLine, SearchX, Ticket } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getMyStudentStatus } from "@/features/students/queries";
import { verificationView } from "@/features/students/status";
import { getCampusEnabled } from "@/features/campus/queries";
import { CampusClosed } from "@/features/campus/components/campus-closed";
import { discoverEvents, getEventCategories, getScannableEvents, type DiscoverCursor } from "@/features/events/queries";
import { readDiscoverFilters } from "@/features/events/student";
import { selectFeatured, withoutFeatured } from "@/features/events/discovery";
import { EventCard } from "@/features/events/components/event-card";
import { FeaturedEvents } from "@/features/events/components/featured-events";
import { DiscoverFiltersBar, filterHref } from "@/features/events/components/discover-filters";

export const metadata: Metadata = { title: "Campus events", robots: { index: false } };

const CURSOR = /^(\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2}))_([0-9a-f-]{36})$/;

function readCursor(v: string | string[] | undefined): DiscoverCursor | null {
  const m = (Array.isArray(v) ? v[0] : v)?.match(CURSOR);
  return m && Number.isFinite(Date.parse(m[1])) ? { at: m[1], id: m[2] } : null;
}

const back = (
  <Link href="/student/campus" className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
    <ChevronLeft className="size-5" aria-hidden /> Campus
  </Link>
);

function Header({ scannable }: { scannable: number }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div className="max-w-xl">
        <h1 className="font-display text-display-md font-extrabold">Events</h1>
        <p className="mt-2 text-base text-ink-600 sm:text-lg">Talks, parties, games and workshops you can go to, soonest first.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/student/campus/my-events" className={buttonVariants({ variant: "secondary" })}>
          <Ticket aria-hidden /> My events
        </Link>
        {scannable > 0 && (
          <Link href="/student/campus/door" className={buttonVariants({ variant: "secondary" })}>
            <ScanLine aria-hidden /> Door check-in ({scannable})
          </Link>
        )}
      </div>
    </header>
  );
}

export default async function CampusEventsPage({ searchParams }: PageProps<"/student/campus/events">) {
  const [enabled, status] = await Promise.all([getCampusEnabled(), getMyStudentStatus()]);
  if (!enabled.posts) return <CampusClosed />;
  if (verificationView(status) !== "verified") {
    return (
      <AreaShell area="student">
        {back}
        <Header scannable={0} />
        <EmptyState
          icon={<CalendarDays aria-hidden />}
          title="Verify to see your school's events"
          description="Events are for verified students of each school."
          action={
            <Link href="/student/verify" className={buttonVariants()}>
              Verify your student status
            </Link>
          }
        />
      </AreaShell>
    );
  }

  const sp = await searchParams;
  const filters = readDiscoverFilters(sp);
  const filtering = Object.keys(filters).length > 0;
  const cursor = readCursor(sp.after);
  await connection();
  const [list, featuredRes, categories, scannable] = await Promise.all([
    discoverEvents(filters, cursor),
    // Featured events show above the list when nothing is filtered, and are left out of the list
    // on every page so they're never shown twice.
    filtering ? Promise.resolve({ ok: true as const, data: [] }) : discoverEvents({}, null, { featured: true }),
    getEventCategories(),
    cursor ? Promise.resolve([]) : getScannableEvents(),
  ]);
  const featured = featuredRes.ok ? selectFeatured(featuredRes.data) : [];
  const events = list.ok ? withoutFeatured(list.data, featured) : [];
  // Paging follows what the database returned, before featured events were taken out.
  const last = list.ok && list.data.length === 30 ? list.data[list.data.length - 1] : null;
  const here = filterHref(filters, {}) + (cursor ? `${filtering ? "&" : "?"}after=${encodeURIComponent(`${cursor.at}_${cursor.id}`)}` : "");

  return (
    <AreaShell area="student">
      {back}
      <Header scannable={scannable.length} />
      {!cursor && <FeaturedEvents cards={featured} />}
      <DiscoverFiltersBar filters={filters} categories={categories} />

      <section aria-labelledby="upcoming">
        <h2
          id="upcoming"
          className={!filtering && !cursor && list.ok && events.length > 0 ? "mb-3 font-display text-xl font-bold" : "sr-only"}
        >
          {filtering ? "Matching events" : "Coming up"}
        </h2>
        {!list.ok ? (
          <ErrorState
            title="Events didn't load"
            description="Check your connection and try again."
            action={
              <Link href={here} className={buttonVariants()}>
                <RotateCw aria-hidden /> Try again
              </Link>
            }
          />
        ) : events.length === 0 ? (
          filtering ? (
            <EmptyState
              icon={<SearchX aria-hidden />}
              title="No events match those filters"
              description="Try another date or category, or clear the filters."
              action={
                <Link href="/student/campus/events" className={buttonVariants({ variant: "secondary" })}>
                  Clear filters
                </Link>
              }
            />
          ) : featured.length === 0 ? (
            <EmptyState
              icon={<CalendarDays aria-hidden />}
              title="No events yet"
              description="When your school's organisations publish events, they show up here."
            />
          ) : (
            <p className="text-ink-600">That&apos;s everything coming up for now.</p>
          )
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
            {events.map((card) => (
              <li key={card.post_id}>
                <EventCard card={card} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {last && (
        <Link
          href={filterHref(filters, {}) + `${filtering ? "&" : "?"}after=${encodeURIComponent(`${last.event.starts_at}_${last.post_id}`)}`}
          className={cn(buttonVariants({ variant: "secondary" }), "mt-8")}
        >
          Later events
        </Link>
      )}
    </AreaShell>
  );
}
