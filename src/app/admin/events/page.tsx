import type { Metadata } from "next";
import Link from "next/link";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { Card } from "@/components/ui/card";
import { getListedInstitutions } from "@/features/campus/queries";
import { getEventCategories, getEventsOverview, getManagedEvents } from "@/features/events/queries";
import { OverviewCards, StatusBadge } from "@/features/events/components/bits";
import { EventListPage, listFilters } from "@/features/events/components/event-list-page";
import { formatInZone } from "@/features/events/time";

export const metadata: Metadata = { title: "Events", robots: { index: false, follow: false } };

export default async function AdminEventsPage({ searchParams }: PageProps<"/admin/events">) {
  const { params, filters } = await listFilters(await searchParams);
  const overview = await getEventsOverview();
  if (!overview) {
    return (
      <AreaShell area="admin">
        <PageTitle title="Not available" description="Only Perqly admins with two-factor sign-in manage events." />
      </AreaShell>
    );
  }
  const [events, categories, schools] = await Promise.all([getManagedEvents(filters), getEventCategories(), getListedInstitutions()]);
  return (
    <AreaShell area="admin">
      <PageTitle title="Events" description="Every school's events and conferences. Changes are written to the audit log." />
      <OverviewCards o={overview} />
      {overview.next_7_days.length > 0 && (
        <Card className="mb-6">
          <h2 className="font-display text-lg font-bold">In the next 7 days</h2>
          <ul className="mt-2 divide-y divide-ink-200">
            {overview.next_7_days.map((e) => (
              <li key={e.post_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/admin/events/${e.post_id}`} className="font-semibold hover:underline">
                  {e.title}
                </Link>
                <span className="flex items-center gap-2 text-sm text-ink-700">
                  {formatInZone(e.starts_at, "Africa/Accra")} · {e.taken}
                  {e.capacity ? ` of ${e.capacity}` : ""} going <StatusBadge status={e.status} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <EventListPage
        base="/admin/events"
        events={events}
        params={params}
        categories={categories}
        schools={schools}
        newHref="/admin/events/new"
      />
    </AreaShell>
  );
}
