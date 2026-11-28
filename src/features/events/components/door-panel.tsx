import { getEventDetail, getTicketStats } from "@/features/campus/queries";
import { formatCedis } from "@/features/campus/schemas";
import { DoorCheck } from "@/features/campus/components/door-check";
import { formatInZone } from "../time";
import { getEventPage } from "../queries";
import { DoorSearch } from "./door-search";

/**
 * The door for one event: scan a ticket (or type its code), or find someone by name. Every event
 * has tickets now (free ones too); the database checks the scanner may scan this event.
 */
export async function DoorPanel({ postId }: { postId: string }) {
  const [page, event, stats] = await Promise.all([getEventPage(postId), getEventDetail(postId), getTicketStats(postId)]);
  if (!event || !stats) return <p className="rounded-2xl bg-ink-50 p-4 text-ink-700">You can&apos;t check people in for this event.</p>;
  const tz = page?.event.timezone ?? "Africa/Accra";
  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        {page && <h1 className="font-display text-2xl font-extrabold">{page.post.title}</h1>}
        <p className="text-ink-700">
          {formatInZone(event.starts_at, tz)} · {event.venue}
          {event.ticketed && event.student_price !== null && event.normal_price !== null
            ? `. Students pay ${formatCedis(event.student_price)} (normally ${formatCedis(event.normal_price)}).`
            : ". Free."}
        </p>
      </div>
      <p className="text-ink-700">
        <span className="font-semibold text-ink-900">{stats.checked_in}</span> checked in ·{" "}
        <span className="font-semibold text-ink-900">{stats.active}</span> still to come
      </p>
      {stats.door_open === false ? (
        <p className="rounded-2xl bg-blue-50 p-4 text-ink-900">
          {event.over ? "This event has ended, so check-in is closed." : "Check-in opens 24 hours before the event starts."}
        </p>
      ) : (
        <>
          <DoorCheck postId={postId} />
          <DoorSearch postId={postId} />
        </>
      )}
    </div>
  );
}
