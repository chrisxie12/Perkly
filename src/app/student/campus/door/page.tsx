import type { Metadata } from "next";
import Link from "next/link";
import { ScanLine } from "lucide-react";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { EmptyState } from "@/components/shared/states";
import { getCampusEnabled } from "@/features/campus/queries";
import { CampusClosed } from "@/features/campus/components/campus-closed";
import { getScannableEvents } from "@/features/events/queries";
import { formatInZone } from "@/features/events/time";

export const metadata: Metadata = { title: "Door check-in", robots: { index: false } };

/** For door helpers (and organisers): the events they can scan right now. */
export default async function DoorHubPage() {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed />;
  const events = await getScannableEvents();
  return (
    <AreaShell area="student">
      <PageTitle title="Door check-in" description="Events you're helping with. Check-in opens 24 hours before each one." />
      {events.length === 0 ? (
        <EmptyState
          icon={<ScanLine />}
          title="Nothing to scan right now"
          description="When an organiser adds you as a door helper, the event shows here from 24 hours before it starts."
        />
      ) : (
        <ul className="space-y-3">
          {events.map((e) => (
            <li key={e.post_id}>
              <Link
                href={`/student/campus/door/${e.post_id}`}
                className="block rounded-2xl bg-white p-4 ring-1 ring-ink-200 hover:bg-ink-50"
              >
                <p className="font-semibold">{e.title}</p>
                <p className="text-sm text-ink-600">
                  {formatInZone(e.starts_at, "Africa/Accra")}
                  {e.venue ? ` · ${e.venue}` : ""}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AreaShell>
  );
}
