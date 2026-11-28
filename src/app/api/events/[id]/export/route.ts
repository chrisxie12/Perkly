import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { attendeeCsv, csvFileName, type ExportQuestion, type ExportRow } from "@/features/events/csv";

/**
 * The attendee list as CSV. The database decides who may export (the organisation's owners and
 * admins, and Perqly admins), limits it to 20 an hour, and records each export in the audit log.
 * Names, school, status, times, ticket code and the event's own answers; no contact details.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success || !hasSupabaseEnv()) return new Response("Not found", { status: 404 });
  const supabase = await createClient();
  const [{ data, error }, page] = await Promise.all([
    supabase.rpc("event_attendee_export", { p_post_id: id }),
    supabase.rpc("event_page", { p_post_id: id }),
  ]);
  if (error || !data) {
    const limited = error?.message?.includes("rate_limited");
    return new Response(limited ? "Too many exports. Try again in an hour." : "Not found", { status: limited ? 429 : 404 });
  }
  const parsed = z
    .object({
      questions: z.array(z.object({ id: z.string(), prompt: z.string() })),
      rows: z.array(
        z.object({
          name: z.string(),
          institution: z.string().nullable(),
          status: z.string(),
          registered_at: z.string(),
          checked_in_at: z.string().nullable(),
          ticket_code: z.string().nullable(),
          answers: z.record(z.string(), z.unknown()),
        }),
      ),
    })
    .safeParse(data);
  if (!parsed.success) return new Response("Something went wrong", { status: 500 });
  const title = z.object({ post: z.object({ title: z.string() }) }).safeParse(page.data);
  const csv = attendeeCsv(parsed.data.questions as ExportQuestion[], parsed.data.rows as ExportRow[]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFileName(title.success ? title.data.post.title : "event")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
