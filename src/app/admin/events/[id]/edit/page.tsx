import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { getCampuses, getEventCategories, getEventForEditor, getEventPage } from "@/features/events/queries";
import { EventForm } from "@/features/events/components/event-form";

export const metadata: Metadata = { title: "Edit event", robots: { index: false, follow: false } };

export default async function AdminEditEventPage({ params }: PageProps<"/admin/events/[id]/edit">) {
  const { id } = await params;
  const page = await getEventPage(id);
  if (!page || !page.can_manage) notFound();
  const [extras, categories, campuses] = await Promise.all([
    getEventForEditor(id),
    getEventCategories(),
    getCampuses(page.post.institution.id),
  ]);
  return (
    <AreaShell area="admin">
      <Link href={`/admin/events/${id}`} className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> {page.post.title}
      </Link>
      <PageTitle title="Edit event" />
      <EventForm base="/admin/events" page={page} extras={extras} categories={categories} campuses={campuses} canFeature />
    </AreaShell>
  );
}
