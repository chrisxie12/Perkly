import type { Metadata } from "next";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { formatWhen } from "@/features/disputes/schemas";
import { listCampusChecks } from "@/features/onboarding/campus-queries";
import { DecideCampusCheck } from "@/features/onboarding/components/campus-admin-forms";

export const metadata: Metadata = { title: "Campus checks", robots: { index: false, follow: false } };

export default async function CampusChecksPage() {
  const rows = await listCampusChecks();
  return (
    <AreaShell area="admin">
      <PageTitle
        title="Campus checks"
        description="Students whose phone was inside their school's campus area. Approve to give them a school badge. No location is stored, only the result."
      />
      {rows === null ? (
        <p className="text-ink-700">Only Perqly reviewers and admins with two-step verification can see campus checks.</p>
      ) : rows.length === 0 ? (
        <p className="text-ink-700">Nothing to review right now.</p>
      ) : (
        <ul className="grid max-w-3xl gap-3">
          {rows.map((r) => (
            <li key={r.id} className="rounded-2xl bg-white p-4 ring-1 ring-ink-200">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold text-ink-900">
                  {r.display_name ?? "No name"} {r.username ? <span className="font-normal text-ink-600">@{r.username}</span> : null}
                </span>
                <span className="text-sm text-ink-600">{formatWhen(r.checked_at)}</span>
              </div>
              <p className="mt-1 text-sm text-ink-700">
                {r.school}
                {r.accuracy_m !== null ? ` · location accurate to about ${r.accuracy_m} m` : ""}
              </p>
              {(r.outside_attempts > 0 || r.past_rejections > 0) && (
                <p className="mt-2 rounded-lg bg-orange-50 px-3 py-2 text-sm font-medium text-orange-800">
                  {r.outside_attempts > 0
                    ? `${r.outside_attempts} check${r.outside_attempts === 1 ? "" : "s"} from outside campus this week. `
                    : ""}
                  {r.past_rejections > 0 ? `${r.past_rejections} earlier rejection${r.past_rejections === 1 ? "" : "s"}.` : ""}
                </p>
              )}
              <DecideCampusCheck id={r.id} />
            </li>
          ))}
        </ul>
      )}
    </AreaShell>
  );
}
