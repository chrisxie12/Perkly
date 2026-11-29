"use client";

import { useState } from "react";
import Link from "next/link";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type FilterLink = { label: string; href: string; active: boolean };

type Props = {
  q: string;
  /** Hidden fields so a search keeps the category and filter. */
  keep: Record<string, string>;
  categories: FilterLink[];
  checks: FilterLink[];
  activeCount: number;
};

const roundButton =
  "grid size-12 shrink-0 place-items-center rounded-full bg-white text-[#1a1523] dark:text-white shadow-[0_6px_18px_-10px_rgb(20_14_35/0.5)] ring-1 ring-black/5 transition-colors hover:bg-[#f7f5f0] focus-visible:ring-4 focus-visible:ring-[#6d28d9]/40 focus-visible:outline-none";

function Chip({ link }: { link: FilterLink }) {
  return (
    <Link
      href={link.href}
      scroll={false}
      aria-current={link.active ? "true" : undefined}
      className={cn(
        "inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors",
        "focus-visible:ring-4 focus-visible:ring-[#6d28d9]/40 focus-visible:outline-none",
        link.active
          ? "bg-[#1a1523] text-white dark:bg-white dark:text-[#1a1523]"
          : "bg-white text-[#1a1523] ring-1 ring-black/8 hover:bg-[#f7f5f0] dark:text-white dark:ring-white/10 dark:hover:bg-white/10",
      )}
    >
      {link.label}
    </Link>
  );
}

/**
 * "EXPLORE RESOURCES" with a round search button and a Filters pill. Search opens a field under
 * the heading; Filters opens the categories and checks. On wide screens both stay open beside
 * the list. Everything is a link or a GET form, so filters live in the address.
 */
export function ResourceHeader({ q, keep, categories, checks, activeCount }: Props) {
  const [searching, setSearching] = useState(Boolean(q));
  const [filtering, setFiltering] = useState(false);
  return (
    <div className="lg:sticky lg:top-[calc(var(--frame-top,5rem)+1rem)]">
      <div className="flex items-start justify-between gap-4">
        <h1 className="font-display text-[2.625rem] leading-[0.92] font-extrabold tracking-[-0.035em] text-[#1a1523] uppercase sm:text-[3.25rem] dark:text-white">
          Explore
          <br />
          resources
        </h1>
        <div className="flex flex-col items-end gap-2.5">
          <button
            type="button"
            className={cn(roundButton, "lg:hidden")}
            aria-expanded={searching}
            aria-controls="resource-search"
            aria-label={searching ? "Close search" : "Search resources"}
            onClick={() => setSearching((s) => !s)}
          >
            {searching ? <X className="size-5" aria-hidden /> : <Search className="size-5" aria-hidden />}
          </button>
          <button
            type="button"
            aria-expanded={filtering}
            aria-controls="resource-filters"
            onClick={() => setFiltering((f) => !f)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-semibold text-[#1a1523] ring-1 ring-black/10 transition-colors hover:bg-[#f7f5f0] focus-visible:ring-4 focus-visible:ring-[#6d28d9]/40 focus-visible:outline-none lg:hidden dark:text-white dark:ring-white/10"
          >
            <SlidersHorizontal className="size-4" aria-hidden /> Filters
            {activeCount > 0 && (
              <span className="grid size-5 place-items-center rounded-full bg-[#6d28d9] text-[0.6875rem] font-bold text-white">
                {activeCount}
              </span>
            )}
          </button>
        </div>
      </div>
      <p className="mt-3 max-w-md text-[0.9375rem] leading-relaxed text-[#4a4555] dark:text-white/70">
        Free tools, student plans, courses and opportunities you can use from Ghana. No Perqly verification needed.
      </p>

      <form
        id="resource-search"
        action="/student/resources"
        role="search"
        className={cn("relative mt-4", searching ? "block" : "hidden lg:block")}
      >
        <label htmlFor="resource-q" className="sr-only">
          Search resources
        </label>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-[#6b6577]" aria-hidden />
        <input
          id="resource-q"
          name="q"
          type="search"
          defaultValue={q}
          autoFocus={searching && !q}
          maxLength={80}
          placeholder="Tools, courses, providers"
          className="h-13 w-full rounded-full bg-white pr-4 pl-12 text-base text-[#1a1523] ring-1 ring-black/10 placeholder:text-[#6b6577] focus-visible:ring-4 focus-visible:ring-[#6d28d9]/40 focus-visible:outline-none dark:text-white dark:ring-white/10"
        />
        {Object.entries(keep).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
      </form>

      <div id="resource-filters" className={cn("mt-4 space-y-4", filtering ? "block" : "hidden lg:block")}>
        <div role="group" aria-label="Category">
          <p className="mb-2 text-sm font-semibold text-[#4a4555] dark:text-white/70">Category</p>
          <div className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1 sm:-mx-5 sm:px-5 lg:mx-0 lg:flex-wrap lg:px-0 [&::-webkit-scrollbar]:hidden">
            {categories.map((c) => (
              <Chip key={c.label} link={c} />
            ))}
          </div>
        </div>
        <div role="group" aria-label="Eligibility">
          <p className="mb-2 text-sm font-semibold text-[#4a4555] dark:text-white/70">Eligibility</p>
          <div className="flex flex-wrap gap-2">
            {checks.map((c) => (
              <Chip key={c.label} link={c} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
