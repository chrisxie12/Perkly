import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { Card } from "@/components/ui/card";
import { getAdminOrganisations, getListedInstitutions } from "@/features/campus/queries";
import { getCampuses, getEventCategories, getEventsOverview } from "@/features/events/queries";
import { EventForm } from "@/features/events/components/event-form";
import { PerqlyStart } from "@/features/events/components/perqly-start";

export const metadata: Metadata = { title: "New event", robots: { index: false, follow: false } };

/** Step 1: who organises it (Perqly at a school, or a verified organisation). Step 2: the form. */
export default async function NewAdminEventPage({ searchParams }: PageProps<"/admin/events/new">) {
  const sp = await searchParams;
  const orgId = typeof sp.org === "string" && /^[0-9a-f-]{36}$/.test(sp.org) ? sp.org : null;
  if (!(await getEventsOverview())) {
    return (
      <AreaShell area="admin">
        <PageTitle title="Not available" description="Only Perqly admins with two-factor sign-in manage events." />
      </AreaShell>
    );
  }
  const orgs = (await getAdminOrganisations()).filter((o) => o.status === "verified");
  const org = orgId ? orgs.find((o) => o.id === orgId) : null;
  const back = (
    <Link href="/admin/events" className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
      <ChevronLeft className="size-5" aria-hidden /> Events
    </Link>
  );
  if (!org) {
    const schools = await getListedInstitutions();
    return (
      <AreaShell area="admin">
        {back}
        <PageTitle title="New event" description="First, who is organising it?" />
        <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
          <Card className="space-y-3">
            <h2 className="font-display text-lg font-bold">Perqly</h2>
            <p className="text-sm text-ink-600">
              An event run by the Perqly team. It shows as Perqly&apos;s, never as the university&apos;s.
            </p>
            <PerqlyStart schools={schools} />
          </Card>
          <Card className="space-y-3">
            <h2 className="font-display text-lg font-bold">An organisation</h2>
            <p className="text-sm text-ink-600">On behalf of a verified club, society or department.</p>
            {orgs.filter((o) => o.kind !== "perqly").length === 0 ? (
              <p className="text-sm text-ink-600">No verified organisations yet.</p>
            ) : (
              <ul className="max-h-80 divide-y divide-ink-200 overflow-y-auto">
                {orgs
                  .filter((o) => o.kind !== "perqly")
                  .map((o) => (
                    <li key={o.id}>
                      <Link href={`/admin/events/new?org=${o.id}`} className="block py-2 font-medium hover:underline">
                        {o.name} <span className="text-ink-600">· {o.school}</span>
                      </Link>
                    </li>
                  ))}
              </ul>
            )}
          </Card>
        </div>
      </AreaShell>
    );
  }
  const [categories, campuses] = await Promise.all([getEventCategories(), getCampuses(org.institution_id)]);
  return (
    <AreaShell area="admin">
      {back}
      <PageTitle title="New event" description={`Organised by ${org.name}, ${org.school}. It stays a draft until you publish it.`} />
      <EventForm base="/admin/events" organisationId={org.id} categories={categories} campuses={campuses} canFeature />
    </AreaShell>
  );
}
