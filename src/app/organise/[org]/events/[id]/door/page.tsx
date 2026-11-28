import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { getCampusEnabled } from "@/features/campus/queries";
import { CampusClosed } from "@/features/campus/components/campus-closed";
import { DoorPanel } from "@/features/events/components/door-panel";

export const metadata: Metadata = { title: "Door check-in", robots: { index: false } };

export default async function OrganisationDoorPage({ params }: PageProps<"/organise/[org]/events/[id]/door">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed area="organise" />;
  const { org, id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f-]{36}$/.test(org)) notFound();
  return (
    <AreaShell area="organise">
      <Link href={`/organise/${org}/events/${id}`} className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> Event
      </Link>
      <DoorPanel postId={id} />
    </AreaShell>
  );
}
