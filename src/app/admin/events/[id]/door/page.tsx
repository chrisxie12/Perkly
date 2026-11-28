import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { DoorPanel } from "@/features/events/components/door-panel";

export const metadata: Metadata = { title: "Door check-in", robots: { index: false, follow: false } };

export default async function AdminDoorPage({ params }: PageProps<"/admin/events/[id]/door">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  return (
    <AreaShell area="admin">
      <Link href={`/admin/events/${id}`} className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> Event
      </Link>
      <DoorPanel postId={id} />
    </AreaShell>
  );
}
