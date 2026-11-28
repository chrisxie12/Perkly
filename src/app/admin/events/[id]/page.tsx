import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { EventManager } from "@/features/events/components/event-manager";

export const metadata: Metadata = { title: "Event", robots: { index: false, follow: false } };

export default async function AdminEventPage({ params, searchParams }: PageProps<"/admin/events/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sp = await searchParams;
  return (
    <AreaShell area="admin">
      <Link href="/admin/events" className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> Events
      </Link>
      <EventManager postId={id} base="/admin/events" tab={typeof sp.tab === "string" ? sp.tab : undefined} saved={sp.saved === "1"} />
    </AreaShell>
  );
}
