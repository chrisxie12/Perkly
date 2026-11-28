import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, Ticket } from "lucide-react";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { EmptyState } from "@/components/shared/states";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getCampusEnabled } from "@/features/campus/queries";
import { CampusClosed } from "@/features/campus/components/campus-closed";
import { getMyRegistrations } from "@/features/events/queries";
import { MY_EVENT_TABS, isMyEventTab } from "@/features/events/student";
import { EventCard } from "@/features/events/components/event-card";

export const metadata: Metadata = { title: "My events", robots: { index: false } };

/** The student's own registrations, by state. Tickets open from each event. */
export default async function MyEventsPage({ searchParams }: PageProps<"/student/campus/my-events">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed />;
  const raw = (await searchParams).tab;
  const tab = isMyEventTab(raw) ? raw : "upcoming";
  const current = MY_EVENT_TABS.find((t) => t.value === tab)!;
  const events = await getMyRegistrations(tab);
  return (
    <AreaShell area="student">
      <Link href="/student/campus/events" className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> Events
      </Link>
      <PageTitle title="My events" description="Your registrations and tickets." />
      <nav aria-label="My events" className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
        {MY_EVENT_TABS.map((t) => (
          <Link
            key={t.value}
            href={t.value === "upcoming" ? "/student/campus/my-events" : `/student/campus/my-events?tab=${t.value}`}
            aria-current={t.value === tab ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-inset",
              t.value === tab ? "bg-ink-900 text-white ring-ink-900" : "bg-white text-ink-800 ring-ink-200 hover:bg-ink-50",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {events.length === 0 ? (
        <EmptyState
          icon={<Ticket aria-hidden />}
          title={`No events under ${current.label.toLowerCase()}`}
          description={current.empty}
          action={
            tab === "upcoming" ? (
              <Link href="/student/campus/events" className={buttonVariants()}>
                Find events
              </Link>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
          {events.map((card) => (
            <li key={card.post_id}>
              <EventCard card={card} />
            </li>
          ))}
        </ul>
      )}
    </AreaShell>
  );
}
