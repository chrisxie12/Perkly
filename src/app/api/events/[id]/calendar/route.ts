import { z } from "zod";
import { getStudentEventPage } from "@/features/events/queries";
import { buildIcs, icsFileName } from "@/features/events/calendar";

/**
 * "Add to calendar" for one event, as an .ics file. Only for someone who may see the event (the
 * database checks); it holds the title, time, place, summary and a link back, never the online
 * meeting link.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const page = await getStudentEventPage(id);
  if (!page || page.event.lifecycle === "draft") return new Response("Not found", { status: 404 });
  const e = page.event;
  const place = e.format === "online" ? "Online" : [e.venue, e.venue_address, e.campus, e.city].filter(Boolean).join(", ") || null;
  const ics = buildIcs(
    {
      id,
      title: page.post.title,
      startsAt: e.starts_at,
      endsAt: e.ends_at,
      location: place,
      description: e.summary,
      url: new URL(`/student/campus/events/${id}`, req.url).toString(),
      cancelled: e.lifecycle === "cancelled",
    },
    Date.now(),
  );
  if (!ics) return new Response("Not found", { status: 404 });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${icsFileName(page.post.title)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
