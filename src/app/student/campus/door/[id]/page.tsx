import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { getCampusEnabled } from "@/features/campus/queries";
import { CampusClosed } from "@/features/campus/components/campus-closed";
import { DoorPanel } from "@/features/events/components/door-panel";

export const metadata: Metadata = { title: "Door check-in", robots: { index: false } };

export default async function DoorHelperPage({ params }: PageProps<"/student/campus/door/[id]">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  return (
    <AreaShell area="student">
      <Link href="/student/campus/door" className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> Door check-in
      </Link>
      <DoorPanel postId={id} />
    </AreaShell>
  );
}
