import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { getCampusEnabled, getOrganisationForEditor } from "@/features/campus/queries";
import { CampusClosed, NotManaging } from "@/features/campus/components/campus-closed";
import { getEventPage } from "@/features/events/queries";
import { EventManager } from "@/features/events/components/event-manager";

export const metadata: Metadata = { title: "Event", robots: { index: false } };

export default async function OrganisationEventPage({ params, searchParams }: PageProps<"/organise/[org]/events/[id]">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed area="organise" />;
  const { org: orgId, id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [org, page] = await Promise.all([getOrganisationForEditor(orgId), getEventPage(id)]);
  if (!org || !page || page.post.organisation.id !== org.id) return <NotManaging />;
  const sp = await searchParams;
  return (
    <AreaShell area="organise">
      <Link href={`/organise/${org.id}/events`} className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> Events
      </Link>
      <EventManager
        postId={id}
        base={`/organise/${org.id}/events`}
        tab={typeof sp.tab === "string" ? sp.tab : undefined}
        saved={sp.saved === "1"}
      />
    </AreaShell>
  );
}
