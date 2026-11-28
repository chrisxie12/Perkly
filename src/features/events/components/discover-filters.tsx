import Link from "next/link";
import { Search, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PRICE_OPTIONS, WHEN_OPTIONS, WHERE_OPTIONS } from "../discovery";
import type { DiscoverFilters } from "../student";
import type { EventCategory } from "../model";
import { CategoryIcon } from "./event-poster";

const BASE = "/student/campus/events";

/** The list's address with some filters changed. Changing a filter always starts from the first page. */
export function filterHref(filters: DiscoverFilters, patch: Partial<Record<keyof DiscoverFilters, string | undefined>>): string {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...filters, ...patch })) if (v) next[k] = String(v);
  const q = new URLSearchParams(next).toString();
  return q ? `${BASE}?${q}` : BASE;
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold whitespace-nowrap ring-1 transition-colors ring-inset",
        "focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none [&_svg]:size-4",
        active ? "bg-blue-500 text-white ring-blue-500" : "bg-white text-ink-800 ring-ink-200 hover:bg-ink-50",
      )}
    >
      {children}
    </Link>
  );
}

/** A row of chips that scrolls sideways on small screens, with a soft fade where it's cut off. */
function ChipRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1 sm:-mx-5 sm:px-5 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {children}
    </div>
  );
}

/**
 * Search, categories, dates, place and price. Every control is a link or a GET form, so the
 * filters live in the address: shareable, and the back button undoes them.
 */
export function DiscoverFiltersBar({ filters, categories }: { filters: DiscoverFilters; categories: EventCategory[] }) {
  const active = Object.keys(filters).length > 0;
  return (
    <div className="mb-6 space-y-3">
      <form method="get" action={BASE} role="search" className="flex gap-2">
        {/* Keep the other filters when searching. */}
        {Object.entries(filters).map(([k, v]) => (k === "q" || !v ? null : <input key={k} type="hidden" name={k} value={String(v)} />))}
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search events</span>
          <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-500" aria-hidden />
          <input
            type="search"
            name="q"
            defaultValue={filters.q ?? ""}
            maxLength={60}
            placeholder="Search events"
            className="h-12 w-full rounded-full bg-white pr-4 pl-11 text-base text-ink-900 ring-1 ring-ink-200 ring-inset placeholder:text-ink-500 focus:ring-2 focus:ring-blue-500 focus:outline-none"
          />
        </label>
        <button type="submit" className={buttonVariants({ size: "md" })}>
          Search
        </button>
      </form>

      <ChipRow label="Category">
        <Chip href={filterHref(filters, { category: undefined })} active={!filters.category}>
          All
        </Chip>
        {categories
          .filter((c) => c.active)
          .map((c) => (
            <Chip key={c.id} href={filterHref(filters, { category: c.slug })} active={filters.category === c.slug}>
              <CategoryIcon slug={c.slug} aria-hidden /> {c.name}
            </Chip>
          ))}
      </ChipRow>

      <ChipRow label="Date, place and price">
        {WHEN_OPTIONS.map((o) => (
          <Chip key={o.label} href={filterHref(filters, { when: o.value })} active={filters.when === o.value}>
            {o.label}
          </Chip>
        ))}
        <span aria-hidden className="mx-1 w-px shrink-0 self-stretch bg-ink-200" />
        {WHERE_OPTIONS.map((o) => (
          <Chip key={o.label} href={filterHref(filters, { format: o.value })} active={filters.format === o.value}>
            {o.label}
          </Chip>
        ))}
        <span aria-hidden className="mx-1 w-px shrink-0 self-stretch bg-ink-200" />
        {PRICE_OPTIONS.map((o) => (
          <Chip key={o.label} href={filterHref(filters, { price: o.value })} active={filters.price === o.value}>
            {o.label}
          </Chip>
        ))}
      </ChipRow>

      {active && (
        <Link href={BASE} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")}>
          <X aria-hidden /> Clear filters
        </Link>
      )}
    </div>
  );
}
