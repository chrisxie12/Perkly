import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { getCampusEnabled, getOrganisationForEditor } from "@/features/campus/queries";
import { CampusClosed, NotManaging } from "@/features/campus/components/campus-closed";
import { getEventCategories, getManagedEvents } from "@/features/events/queries";
import { EventListPage, listFilters } from "@/features/events/components/event-list-page";

export const metadata: Metadata = { title: "Events", robots: { index: false } };

export default async function OrganisationEventsPage({ params, searchParams }: PageProps<"/organise/[org]/events">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed area="organise" />;
  const { org: id } = await params;
  const org = await getOrganisationForEditor(id);
  if (!org) return <NotManaging />;
  const { params: p, filters } = await listFilters(await searchParams);
  const [all, categories] = await Promise.all([getManagedEvents(filters), getEventCategories()]);
  const base = `/organise/${org.id}/events`;
  return (
    <AreaShell area="organise">
      <Link href={`/organise/${org.id}`} className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> {org.name}
      </Link>
      <PageTitle title="Events" description="Your organisation's events: registrations, the door and announcements." />
      <EventListPage
        base={base}
        events={all.filter((e) => e.organisation_id === org.id)}
        params={p}
        categories={categories}
        newHref={`${base}/new`}
      />
    </AreaShell>
  );
}
