import type { Metadata } from "next";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { ReportButtons } from "@/features/feed/components/report-buttons";

export const metadata: Metadata = { title: "Post reports", robots: { index: false } };

type Report = {
  id: string;
  reason: string;
  details: string | null;
  created_at: string;
  post_body: string;
  post_removed: boolean;
  comment_body: string | null;
  author_name: string | null;
  reporter_name: string | null;
};

const when = new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Accra" });

export default async function PostReportsPage() {
  let reports: Report[] = [];
  if (hasSupabaseEnv()) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("admin_social_post_reports");
    reports = (data as Report[] | null) ?? [];
  }
  return (
    <AreaShell area="admin">
      <PageTitle title="Post reports" description="Posts and comments students reported, oldest first." />
      {reports.length === 0 ? (
        <p className="text-ink-600">No open reports.</p>
      ) : (
        <ul className="grid max-w-3xl gap-3">
          {reports.map((r) => (
            <li key={r.id} className="rounded-2xl bg-white p-4 ring-1 ring-ink-200">
              <p className="text-sm text-ink-600">
                {r.reason.replace("_", " ")} · by {r.reporter_name ?? "someone"} · {when.format(new Date(r.created_at))}
              </p>
              <p className="mt-2 font-semibold">
                {r.comment_body ? "Comment" : "Post"} by {r.author_name ?? "unknown"}
              </p>
              <p className="mt-1 whitespace-pre-line text-ink-900">{r.comment_body ?? r.post_body}</p>
              {r.details && <p className="mt-2 text-sm text-ink-700">Note: {r.details}</p>}
              <div className="mt-3">
                <ReportButtons id={r.id} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </AreaShell>
  );
}
