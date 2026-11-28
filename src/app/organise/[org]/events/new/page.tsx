import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { getCampusEnabled, getOrganisationForEditor } from "@/features/campus/queries";
import { CampusClosed, NotManaging } from "@/features/campus/components/campus-closed";
import { getCampuses, getEventCategories } from "@/features/events/queries";
import { EventForm } from "@/features/events/components/event-form";

export const metadata: Metadata = { title: "New event", robots: { index: false } };

export default async function NewOrganisationEventPage({ params }: PageProps<"/organise/[org]/events/new">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed area="organise" />;
  const { org: id } = await params;
  const org = await getOrganisationForEditor(id);
  if (!org) return <NotManaging />;
  const [categories, campuses] = await Promise.all([getEventCategories(), getCampuses(org.institution_id)]);
  return (
    <AreaShell area="organise">
      <Link href={`/organise/${org.id}/events`} className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> Events
      </Link>
      <PageTitle title="New event" description="It stays a draft until you publish it." />
      <EventForm
        base={`/organise/${org.id}/events`}
        organisationId={org.id}
        categories={categories}
        campuses={campuses}
        canFeature={false}
      />
    </AreaShell>
  );
}
