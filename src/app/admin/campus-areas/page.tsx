import type { Metadata } from "next";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { listCampusAreas } from "@/features/onboarding/campus-queries";
import { CampusAreaForm } from "@/features/onboarding/components/campus-admin-forms";

export const metadata: Metadata = { title: "Campus areas", robots: { index: false, follow: false } };

export default async function CampusAreasPage() {
  const rows = await listCampusAreas();
  return (
    <AreaShell area="admin">
      <PageTitle
        title="Campus areas"
        description="Where each school is. A student's campus check counts only inside this circle. Set the centre of campus and a radius that covers it, from 100 to 5,000 metres."
      />
      {rows === null ? (
        <p className="text-ink-700">Only Perqly admins with two-step verification can set campus areas.</p>
      ) : rows.length === 0 ? (
        <p className="text-ink-700">No pilot or active schools yet.</p>
      ) : (
        <ul className="grid max-w-3xl gap-3">
          {rows.map((r) => (
            <li key={r.institution_id} className="rounded-2xl bg-white p-4 ring-1 ring-ink-200">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold text-ink-900">{r.name}</span>
                <span className={r.radius_m ? "text-sm font-semibold text-ink-700" : "text-sm font-semibold text-orange-800"}>
                  {r.radius_m ? `Set · ${r.radius_m} m` : "Not set: students can't check in yet"}
                </span>
              </div>
              <CampusAreaForm institutionId={r.institution_id} lat={r.center_lat} lng={r.center_lng} radius={r.radius_m} />
            </li>
          ))}
        </ul>
      )}
    </AreaShell>
  );
}
