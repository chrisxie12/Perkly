import type { Metadata } from "next";
import Link from "next/link";
import { RotateCw, X } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { ScreenHeader } from "@/components/student/screen-header";
import { CATEGORIES, FILTERS, deckOrder, isCategory, isFilter, resourcesHref } from "@/features/resources/model";
import { listResources } from "@/features/resources/queries";
import { ResourceDeck } from "@/features/resources/components/resource-deck";
import { ResourceHeader, type FilterLink } from "@/features/resources/components/resource-header";
import { ResourcePage } from "@/features/resources/components/resource-page";

export const metadata: Metadata = { title: "Student resources", robots: { index: false } };

const pill =
  "inline-flex h-11 items-center gap-2 rounded-full bg-[#1a1523] px-5 text-sm font-semibold text-white transition-colors hover:bg-black focus-visible:ring-4 focus-visible:ring-[#6d28d9]/40 focus-visible:outline-none dark:bg-white dark:text-[#1a1523]";

export default async function ResourcesPage({ searchParams }: PageProps<"/student/resources">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const category = isCategory(sp.category) ? sp.category : undefined;
  const filter = isFilter(sp.filter) ? sp.filter : undefined;
  const browsing = !q && !category && !filter;
  const result = await listResources({ q: q || undefined, category, filter });
  const list = result.ok ? deckOrder(result.data, browsing) : [];

  const categories: FilterLink[] = [
    { label: "All", href: resourcesHref({ q, filter }), active: !category },
    ...CATEGORIES.map((c) => ({ label: c.short, href: resourcesHref({ q, filter, category: c.value }), active: category === c.value })),
  ];
  const checks: FilterLink[] = FILTERS.map((f) => ({
    label: f.label,
    href: resourcesHref({ q, category, filter: filter === f.value ? undefined : f.value }),
    active: filter === f.value,
  }));
  // What's narrowing the list, each with a way to take it off.
  const active = [
    q && { label: `“${q}”`, href: resourcesHref({ category, filter }) },
    category && { label: CATEGORIES.find((c) => c.value === category)!.short, href: resourcesHref({ q, filter }) },
    filter && { label: FILTERS.find((f) => f.value === filter)!.label, href: resourcesHref({ q, category }) },
  ].filter(Boolean) as { label: string; href: string }[];

  return (
    <AreaShell area="student">
      <ScreenHeader back="/student/me?tab=settings" title="Resources" />
      <ResourcePage>
        <div className="grid gap-7 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-12">
          <ResourceHeader
            q={q}
            keep={{ ...(category ? { category } : {}), ...(filter ? { filter } : {}) }}
            categories={categories}
            checks={checks}
            activeCount={(category ? 1 : 0) + (filter ? 1 : 0)}
          />

          <section aria-labelledby="resources-h" className="min-w-0">
            <h2 id="resources-h" className={browsing ? "sr-only" : "mb-3 text-sm font-semibold text-[#4a4555] dark:text-white/70"}>
              {browsing ? "All resources" : `${list.length} ${list.length === 1 ? "result" : "results"}`}
            </h2>
            {active.length > 0 && (
              <ul className="mb-4 flex flex-wrap gap-2" aria-label="Active filters">
                {active.map((a) => (
                  <li key={a.label}>
                    <Link
                      href={a.href}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#6d28d9] pr-2.5 pl-3.5 text-sm font-semibold text-white focus-visible:ring-4 focus-visible:ring-[#6d28d9]/40 focus-visible:outline-none"
                    >
                      {a.label} <X className="size-4" aria-hidden />
                      <span className="sr-only">(remove)</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {!result.ok ? (
              <div className="rounded-[2rem] bg-white p-6 text-[#1a1523] dark:text-white">
                <p className="font-display text-xl font-bold">Resources didn&apos;t load</p>
                <p className="mt-1 text-[0.9375rem] text-[#4a4555] dark:text-white/70">Check your connection and try again.</p>
                <Link href={resourcesHref({ q, category, filter })} className={`${pill} mt-4`}>
                  <RotateCw className="size-4" aria-hidden /> Try again
                </Link>
              </div>
            ) : list.length === 0 ? (
              <div className="rounded-[2rem] bg-[#c8dc8a] p-6 text-[#1a1523]">
                <p className="font-display text-xl font-bold">{browsing ? "Resources are on their way" : "Nothing matches"}</p>
                <p className="mt-1 text-[0.9375rem]">
                  {browsing ? "Check back soon." : "Try another word or category, or clear the filters."}
                </p>
                {!browsing && (
                  <Link href="/student/resources" className={`${pill} mt-4`}>
                    Clear filters
                  </Link>
                )}
              </div>
            ) : (
              <ResourceDeck resources={list} />
            )}

            <p className="mt-8 text-[0.8125rem] leading-relaxed text-[#4a4555] dark:text-white/65">
              Perqly isn&apos;t affiliated with these providers. Offers and eligibility can change at any time, so check the provider&apos;s
              own site before you sign up. &ldquo;Needs verification&rdquo; means Perqly hasn&apos;t confirmed it works for students in
              Ghana.
            </p>
          </section>
        </div>
      </ResourcePage>
    </AreaShell>
  );
}
