import Link from "next/link";
import { connection } from "next/server";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/shared/states";
import { buttonVariants } from "@/components/ui/button";
import { Input, Label, NativeSelect } from "@/components/ui/input";
import { STATUS_LABEL, type EventCategory, type ManageCard } from "../model";
import { ManageRow } from "./bits";

export type ListParams = { q?: string; institution_id?: string; category?: string; status?: string; when?: string; sort?: string };

/** Search, filters (a plain GET form, works without JavaScript) and the list. */
export function EventListPage({
  base,
  events,
  params,
  categories,
  schools,
  newHref,
}: {
  base: string;
  events: ManageCard[];
  params: ListParams;
  categories: EventCategory[];
  schools?: { id: string; short_name: string }[];
  newHref: string;
}) {
  return (
    <div className="space-y-5">
      <form method="get" action={base} className="grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink-200 sm:grid-cols-2 lg:grid-cols-6">
        <div className="sm:col-span-2">
          <Label htmlFor="q">Search</Label>
          <Input id="q" name="q" defaultValue={params.q} placeholder="Event title" />
        </div>
        {schools && (
          <div>
            <Label htmlFor="institution_id">School</Label>
            <NativeSelect id="institution_id" name="institution_id" defaultValue={params.institution_id ?? ""}>
              <option value="">All</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.short_name}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        <div>
          <Label htmlFor="category">Category</Label>
          <NativeSelect id="category" name="category" defaultValue={params.category ?? ""}>
            <option value="">All</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <Label htmlFor="status">Status</Label>
          <NativeSelect id="status" name="status" defaultValue={params.status ?? ""}>
            <option value="">All</option>
            {Object.entries(STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <Label htmlFor="when">When</Label>
          <NativeSelect id="when" name="when" defaultValue={params.when ?? ""}>
            <option value="">Any time</option>
            <option value="upcoming">Upcoming</option>
            <option value="week">Next 7 days</option>
            <option value="past">Past</option>
          </NativeSelect>
        </div>
        <div>
          <Label htmlFor="sort">Sort</Label>
          <NativeSelect id="sort" name="sort" defaultValue={params.sort ?? "starts_at"}>
            <option value="starts_at">Date</option>
            <option value="created">Newest</option>
            <option value="registrations">Most registrations</option>
          </NativeSelect>
        </div>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-6">
          <button type="submit" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            Apply
          </button>
          <Link href={base} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Clear
          </Link>
          <Link href={newHref} className={buttonVariants({ size: "sm", className: "ml-auto" })}>
            <Plus aria-hidden /> New event
          </Link>
        </div>
      </form>
      {events.length === 0 ? (
        <EmptyState title="No events here" description="Create an event, or change the filters." />
      ) : (
        <ul className="space-y-3">
          {events.map((e) => (
            <li key={e.post_id}>
              <ManageRow e={e} href={`${base}/${e.post_id}`} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Turn the page's search params into the database's list filters. Reads the clock for the
 * "upcoming / next 7 days / past" filters, so it waits for the request first (never at build).
 */
export async function listFilters(sp: Record<string, string | string[] | undefined>) {
  await connection();
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).slice(0, 80) : undefined);
  const params: ListParams = {
    q: one("q"),
    institution_id: one("institution_id"),
    category: one("category"),
    status: one("status"),
    when: one("when"),
    sort: one("sort"),
  };
  const now = new Date();
  const week = new Date(now.getTime() + 7 * 86400000);
  const filters = {
    q: params.q || undefined,
    institution_id: params.institution_id && /^[0-9a-f-]{36}$/.test(params.institution_id) ? params.institution_id : undefined,
    category: params.category && /^[a-z0-9-]{2,40}$/.test(params.category) ? params.category : undefined,
    status: params.status && params.status in STATUS_LABEL ? params.status : undefined,
    from: params.when === "upcoming" || params.when === "week" ? now.toISOString() : undefined,
    to: params.when === "week" ? week.toISOString() : params.when === "past" ? now.toISOString() : undefined,
    sort: (["starts_at", "created", "registrations"] as const).find((s) => s === params.sort),
  };
  return { params, filters };
}
