import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { getCampusEnabled, getOrganisationForEditor, getPostDetail } from "@/features/campus/queries";
import { CampusClosed, NotManaging } from "@/features/campus/components/campus-closed";
import { DoorPanel } from "@/features/events/components/door-panel";

export const metadata: Metadata = { title: "Door check-in", robots: { index: false } };

/** Organisers check ticket holders in at the door. Opens 24 hours before the event. */
export default async function DoorPage({ params }: PageProps<"/organise/[org]/posts/[id]/door">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed area="organise" />;
  const { org: orgId, id } = await params;
  const [org, post] = await Promise.all([getOrganisationForEditor(orgId), /^[0-9a-f-]{36}$/.test(id) ? getPostDetail(id) : null]);
  if (!org || !post || post.organisation.id !== org.id || !post.can_edit) return <NotManaging />;
  return (
    <AreaShell area="organise">
      <Link href={`/organise/${org.id}/posts/${post.id}`} className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> {post.title}
      </Link>
      <DoorPanel postId={post.id} />
    </AreaShell>
  );
}
