import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { getCampusEnabled, getOrganisationForEditor } from "@/features/campus/queries";
import { CampusClosed, NotManaging } from "@/features/campus/components/campus-closed";
import { getCampuses, getEventCategories, getEventForEditor, getEventPage } from "@/features/events/queries";
import { EventForm } from "@/features/events/components/event-form";

export const metadata: Metadata = { title: "Edit event", robots: { index: false } };

export default async function OrganisationEditEventPage({ params }: PageProps<"/organise/[org]/events/[id]/edit">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed area="organise" />;
  const { org: orgId, id } = await params;
  const [org, page] = await Promise.all([getOrganisationForEditor(orgId), getEventPage(id)]);
  if (!org || !page || !page.can_manage || page.post.organisation.id !== org.id) return <NotManaging />;
  const [extras, categories, campuses] = await Promise.all([getEventForEditor(id), getEventCategories(), getCampuses(org.institution_id)]);
  return (
    <AreaShell area="organise">
      <Link href={`/organise/${org.id}/events/${id}`} className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> {page.post.title}
      </Link>
      <PageTitle title="Edit event" />
      <EventForm
        base={`/organise/${org.id}/events`}
        page={page}
        extras={extras}
        categories={categories}
        campuses={campuses}
        canFeature={false}
      />
    </AreaShell>
  );
}
