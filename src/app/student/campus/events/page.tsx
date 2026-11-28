import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CalendarDays, ChevronLeft, ScanLine, Ticket } from "lucide-react";
import { AreaShell, PageTitle } from "@/components/layout/area-shell";
import { EmptyState } from "@/components/shared/states";
import { buttonVariants } from "@/components/ui/button";
import { Input, Label, NativeSelect } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { getMyStudentStatus } from "@/features/students/queries";
import { verificationView } from "@/features/students/status";
import { getCampusEnabled } from "@/features/campus/queries";
import { CampusClosed } from "@/features/campus/components/campus-closed";
import { discoverEvents, getEventCategories, getScannableEvents, type DiscoverCursor } from "@/features/events/queries";
import { readDiscoverFilters, type DiscoverFilters } from "@/features/events/student";
import { StudentEventCard } from "@/features/events/components/student-event-card";

export const metadata: Metadata = { title: "Campus events", robots: { index: false } };

const CURSOR = /^(\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2}))_([0-9a-f-]{36})$/;

function readCursor(v: string | string[] | undefined): DiscoverCursor | null {
  const m = (Array.isArray(v) ? v[0] : v)?.match(CURSOR);
  return m && Number.isFinite(Date.parse(m[1])) ? { at: m[1], id: m[2] } : null;
}

function query(filters: DiscoverFilters, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ ...(filters as Record<string, string>), ...extra });
  const s = p.toString();
  return s ? `?${s}` : "";
}

export default async function CampusEventsPage({ searchParams }: PageProps<"/student/campus/events">) {
  const [enabled, status] = await Promise.all([getCampusEnabled(), getMyStudentStatus()]);
  if (!enabled.posts) return <CampusClosed />;
  const back = (
    <Link href="/student/campus" className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
      <ChevronLeft className="size-5" aria-hidden /> Campus
    </Link>
  );
  if (verificationView(status) !== "verified") {
    return (
      <AreaShell area="student">
        {back}
        <PageTitle title="Events" />
        <EmptyState
          icon={<CalendarDays aria-hidden />}
          title="Verify to see your school's events"
          description="Events are for verified students of each school."
          action={
            <Link href="/student/verify" className={buttonVariants()}>
              Verify your student status
            </Link>
          }
        />
      </AreaShell>
    );
  }
  const sp = await searchParams;
  const filters = readDiscoverFilters(sp);
  const cursor = readCursor(sp.after);
  await connection();
  const [events, categories, scannable] = await Promise.all([
    discoverEvents(filters, cursor),
    getEventCategories(),
    cursor ? Promise.resolve([]) : getScannableEvents(),
  ]);
  const last = events.length === 30 ? events[events.length - 1] : null;
  const filtering = Object.keys(filters).length > 0;

  return (
    <AreaShell area="student">
      {back}
      <PageTitle title="Events" description="What's coming up for you, soonest first." />
      <div className="mb-6 flex flex-wrap gap-3">
        <Link href="/student/campus/my-events" className={buttonVariants({ variant: "secondary" })}>
          <Ticket aria-hidden /> My events
        </Link>
        {scannable.length > 0 && (
          <Link href="/student/campus/door" className={buttonVariants({ variant: "secondary" })}>
            <ScanLine aria-hidden /> Door check-in ({scannable.length})
          </Link>
        )}
      </div>

      <form
        method="get"
        className="mb-6 grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink-200 sm:grid-cols-2 lg:grid-cols-5"
        role="search"
      >
        <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
          <Label htmlFor="q">Search</Label>
          <Input id="q" name="q" type="search" defaultValue={filters.q ?? ""} maxLength={60} placeholder="Event name" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="category">Category</Label>
          <NativeSelect id="category" name="category" defaultValue={filters.category ?? ""}>
            <option value="">All</option>
            {categories
              .filter((c) => c.active)
              .map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="when">When</Label>
          <NativeSelect id="when" name="when" defaultValue={filters.when ?? ""}>
            <option value="">Any time</option>
            <option value="week">Next 7 days</option>
            <option value="month">Next 31 days</option>
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="format">Where</Label>
          <NativeSelect id="format" name="format" defaultValue={filters.format ?? ""}>
            <option value="">Anywhere</option>
            <option value="physical">In person</option>
            <option value="online">Online</option>
            <option value="hybrid">In person and online</option>
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="price">Price</Label>
          <NativeSelect id="price" name="price" defaultValue={filters.price ?? ""}>
            <option value="">Any</option>
            <option value="free">Free</option>
            <option value="paid">Pay at the door</option>
          </NativeSelect>
        </div>
        <div className="flex gap-3 sm:col-span-2 lg:col-span-5">
          <button type="submit" className={buttonVariants({ size: "sm" })}>
            Show events
          </button>
          {filtering && (
            <Link href="/student/campus/events" className={buttonVariants({ size: "sm", variant: "ghost" })}>
              Clear
            </Link>
          )}
        </div>
      </form>

      {events.length === 0 ? (
        <EmptyState
          icon={<CalendarDays aria-hidden />}
          title={filtering ? "No events match" : "No events coming up"}
          description={filtering ? "Try fewer filters." : "When your school's organisations publish events, they show up here."}
        />
      ) : (
        <ul className="space-y-3">
          {events.map((card) => (
            <li key={card.post_id}>
              <StudentEventCard card={card} />
            </li>
          ))}
        </ul>
      )}
      {last && (
        <Link
          href={`/student/campus/events${query(filters, { after: `${last.event.starts_at}_${last.post_id}` })}`}
          className={cn(buttonVariants({ variant: "secondary" }), "mt-6")}
        >
          Later events
        </Link>
      )}
    </AreaShell>
  );
}
